import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { toast } from 'sonner'
import {
  bridgeApi,
  connectToNode,
  initFreenet,
  readSnapshot,
  retryDiscover as retryDiscoverApi,
  type BridgeArchivedState,
  type BridgeDmThread,
  type BridgeIdentity,
  type BridgeIdentityPreview,
  type BridgeJoinState,
  type BridgeSnapshot,
  type BridgeViewedRoom,
} from '@better-river/client'
import { clampMessageTimes } from './message-time'
import { NAME_TAKEN_ON_JOIN, nameTakenByAnother } from './name-collision'
import { installCopySelectionHandler } from './copy-selection'
import { clearDraftsForRoom, updateDraft } from './drafts'
import { applyOptimisticReaction, reconcileMessagesByRoom } from './reactions'
import { applyPinnedRooms } from './room-pinning'
import { SPONSOR_CAP_MS, type SponsoringsByRoom, type SponsorPending } from './sponsor'
import { translationManager } from './translation'
import {
  installNotificationBridge,
  loadNotificationSettings,
  loadRoomNotificationPrefs,
  saveRoomNotificationPrefs,
  showDesktopNotification,
} from './notifications'
import type {
  AdmissionPolicy,
  AppUiState,
  CreateRoomInput,
  DiscoverRoom,
  DmThread,
  DraftReply,
  Identity,
  Invitation,
  Member,
  MentionNotification,
  Message,
  MobileView,
  PrivacyMode,
  Room,
  RoomNotificationPrefs,
  SyncStatus,
  ThemeMode,
} from './types'

const EMPTY_UI: AppUiState = {
  createRoomOpen: false,
  joinWithCodeOpen: false,
  editRoomId: null,
  notificationRoomId: null,
  leaveRoomId: null,
  memberInfoId: null,
  inviteMemberOpen: false,
  switchIdentityOpen: false,
  receiveInvitation: null,
  actionsMenuRoomId: null,
  inviteViaDmMemberId: null,
}

const FALLBACK_IDENTITY: Identity = {
  id: 'you',
  displayName: 'You',
  shortHandle: 'you',
  avatarHue: 210,
}
const FALLBACK_EMPTY: Identity = {
  id: 'unknown',
  displayName: 'Not signed in',
  shortHandle: 'unknown',
  avatarHue: 210,
}

function emptyUi(): AppUiState {
  return { ...EMPTY_UI }
}

function keepStable<T>(prev: T, next: T): T {
  if (prev === next) return prev
  try {
    return JSON.stringify(prev) === JSON.stringify(next) ? prev : next
  } catch {
    return next
  }
}

export function draftKey(roomId: string, identityId: string): string {
  return `${roomId}:${identityId}`
}

function hueFor(id: string): number {
  let hash = 2166136261
  for (let i = 0; i < id.length; i += 1) {
    hash ^= id.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0) % 360
}

function profileNameForNewRoom(identity: Identity): string {
  const name = identity.displayName.trim()
  // 'Member' was the old hardcoded fallback for joins with no profile name.
  return !name || ['You', 'Not signed in', 'unknown', 'Member'].includes(name)
    ? ''
    : name
}

function identityForRoom(room: Room | null | undefined): Identity {
  if (!room) return FALLBACK_IDENTITY
  if (!room.selfMemberId) return FALLBACK_EMPTY
  const current = room.identities?.find((item) => item.id === room.selfMemberId)
  return {
    id: room.selfMemberId,
    displayName: current?.displayName ?? room.selfName ?? 'Member',
    shortHandle: room.selfMemberId,
    avatarHue: current?.avatarHue ?? hueFor(room.selfMemberId),
    isOwner: room.isOwner ?? current?.isOwner,
    isMember: current?.isMember ?? true,
  }
}

type DiscoverStatus = 'loading' | 'ready' | 'empty' | 'hidden' | 'error'

function applySnapshotToState(
  snapshot: BridgeSnapshot,
  activeRoomId?: string | null,
): {
  rooms: Room[]
  messagesByRoom: Record<string, Message[]>
  membersByRoom: Record<string, Member[]>
  dmThreads: DmThread[]
  discoverRooms: DiscoverRoom[]
  discoverStatus: DiscoverStatus
  join: BridgeJoinState | null
  identitiesByRoom: Record<string, BridgeIdentity[]>
  mentions: MentionNotification[]
  identity: Identity
  viewedRoom: BridgeViewedRoom | null
  archivedRooms: BridgeArchivedState
} {
  const rooms: Room[] = []
  const messagesByRoom: Record<string, Message[]> = {}
  const membersByRoom: Record<string, Member[]> = {}
  const identitiesByRoom: Record<string, BridgeIdentity[]> = {}
  for (const bridgeRoom of snapshot.rooms) {
    const {
      messages,
      members,
      identities,
      contractId: _contractId,
      ...room
    } = bridgeRoom
    rooms.push(room as Room)
    messagesByRoom[room.id] = clampMessageTimes(room.id, messages)
    membersByRoom[room.id] = members
    identitiesByRoom[room.id] = identities ?? []
  }

  const byMember = new Map<string, BridgeDmThread>()
  for (const thread of snapshot.dmThreads ?? []) {
    const existing = byMember.get(thread.memberId)
    if (!existing) {
      byMember.set(thread.memberId, thread)
      continue
    }
    const threadPreferred = Boolean(activeRoomId) && thread.roomId === activeRoomId
    const existingPreferred =
      Boolean(activeRoomId) && existing.roomId === activeRoomId
    if (threadPreferred && !existingPreferred) {
      byMember.set(thread.memberId, thread)
    } else if (
      !existingPreferred &&
      thread.lastActivityAt > existing.lastActivityAt
    ) {
      byMember.set(thread.memberId, thread)
    }
  }
  const dmThreads: DmThread[] = Array.from(byMember.values()).map((thread) => ({
    roomId: thread.roomId,
    roomName: thread.roomName ?? null,
    memberId: thread.memberId,
    messages: clampMessageTimes(
      `dm:${thread.roomId}`,
      thread.messages.map((message) => ({
        id: message.id,
        senderId: message.senderId,
        body: message.body,
        timestamp: message.timestamp,
        state: 'sent' as const,
        kind: message.kind,
        invite: message.invite,
      })),
    ),
    unreadCount: thread.unreadCount ?? 0,
    lastActivityAt: thread.lastActivityAt,
    archived: thread.archived ?? false,
  }))

  const discover = snapshot.discover ?? { state: 'loading', rooms: [] }
  const discoverStatus: DiscoverStatus = discover.state
  const discoverRooms: DiscoverRoom[] = discover.rooms.map((room) => ({
    id: room.id,
    name: room.name,
    description: room.description,
    category: room.featured ? 'Featured' : 'Public',
    memberCount: 0,
    privacy: 'public',
    admission: 'open',
    joined: room.joined,
    tags: room.tags,
    lastActivityAt: room.addedAt > 0 ? room.addedAt * 1000 : 0,
    avatarHue: room.avatarHue,
    featured: room.featured,
    availability: room.availability,
  }))

  const activeRoom =
    rooms.find((room) => Boolean(activeRoomId) && room.id === activeRoomId) ??
    rooms.find((room) => room.id === snapshot.currentRoomId) ??
    rooms[0] ??
    null
  const identity = identityForRoom(activeRoom)
  const viewedRoom = snapshot.viewedRoom
    ? {
        ...snapshot.viewedRoom,
        room: snapshot.viewedRoom.room
          ? {
              ...snapshot.viewedRoom.room,
              messages: clampMessageTimes(
                `viewed:${snapshot.viewedRoom.room.id}`,
                snapshot.viewedRoom.room.messages,
              ),
            }
          : snapshot.viewedRoom.room,
      }
    : null

  return {
    rooms,
    messagesByRoom,
    membersByRoom,
    dmThreads,
    discoverRooms,
    discoverStatus,
    join: snapshot.join ?? null,
    identitiesByRoom,
    mentions: (snapshot.mentions ?? []).map((mention) => ({
      id: mention.id,
      roomId: mention.roomId,
      roomName: mention.roomName,
      authorName: mention.authorName,
      authorHue: mention.authorHue,
      preview: mention.preview,
      messageId: mention.messageId,
      timestamp: mention.timestamp,
      read: mention.read,
    })),
    identity,
    viewedRoom,
    archivedRooms: snapshot.archivedRooms ?? { status: 'idle', error: null, offers: [] },
  }
}

export interface AppStore {
  rooms: Room[]
  messagesByRoom: Record<string, Message[]>
  membersByRoom: Record<string, Member[]>
  dmThreads: DmThread[]
  discoverRooms: DiscoverRoom[]
  discoverStatus: DiscoverStatus
  join: BridgeJoinState | null
  invitations: Invitation[]
  mentions: MentionNotification[]
  identity: Identity
  viewedRoom: BridgeViewedRoom | null
  archivedRooms: BridgeArchivedState
  identities: BridgeIdentity[]
  identitiesByRoom: Record<string, BridgeIdentity[]>
  sponsorings: SponsoringsByRoom
  activeRoomId: string | null
  activeDmMemberId: string | null
  membersPanelOpen: boolean | null
  mobileView: MobileView
  connectionStatus: SyncStatus
  connectionError: string | null
  loaded: boolean
  theme: ThemeMode
  notificationPrefs: Record<string, RoomNotificationPrefs>
  ui: AppUiState

  selectRoom: (roomId: string | null) => void
  selectDm: (memberId: string | null) => void
  setMobileView: (view: MobileView) => void
  setMembersPanelOpen: (open: boolean | null) => void
  toggleMembersPanel: () => void
  setTheme: (theme: ThemeMode) => void
  updateUi: (patch: Partial<AppUiState>) => void
  setDraftText: (roomId: string, text: string) => void
  setDraftReply: (roomId: string, reply: DraftReply | null) => void
  clearDraft: (roomId: string, ifText?: string) => void

  sendMessage: (roomId: string, body: string, replyToId?: string) => Promise<string | null>
  retryMessage: (roomId: string, messageId: string) => Promise<boolean>
  discardFailedMessage: (roomId: string, messageId: string) => Promise<boolean>
  returnFailedToDraft: (roomId: string, messageId: string) => Promise<boolean>
  resolveRoomInput: (raw: string) => Promise<string | null>
  toggleReaction: (roomId: string, messageId: string, emoji: string) => void
  editMessage: (roomId: string, messageId: string, text: string) => Promise<boolean>
  deleteMessage: (roomId: string, messageId: string) => Promise<boolean>
  sendDm: (memberId: string, body: string) => void
  sendDmInvite: (memberId: string, targetRoomId: string, personalMessage?: string) => void
  markDmRead: (roomId: string, memberId: string) => void
  archiveDmThread: (roomId: string, memberId: string) => void
  unarchiveDmThread: (roomId: string, memberId: string) => void
  openPublicRoom: (raw: string) => Promise<{ joined: boolean; roomId?: string }>
  closePublicRoom: () => void
  retryPublicRoom: () => Promise<{ joined: boolean; roomId?: string }>
  shortLinkForRoom: (roomId: string) => Promise<string | null>
  publicRoomLink: (roomId: string) => Promise<string | null>
  lookOlderRooms: () => void
  dismissOlderOffer: (roomId: string, identityId: string) => void
  createRoom: (input: CreateRoomInput) => Promise<string | null>
  updateRoom: (roomId: string, patch: Partial<Room>) => Promise<boolean>
  leaveRoom: (roomId: string) => Promise<boolean>
  joinRoom: (discoverId: string, nickname?: string) => Promise<string | null>
  retryDiscover: () => void
  acceptInvitation: (invitationId: string, nickname?: string) => Promise<string | null>
  acceptInvitationCode: (code: string, nickname?: string) => Promise<string | null>
  declineInvitation: (invitationId: string) => void
  receiveInvitationCode: (code: string) => void
  reorderRoom: (roomId: string, direction: 'up' | 'down') => void
  moveRoom: (roomId: string, toIndex: number) => void
  setNotificationPref: (roomId: string, level: RoomNotificationPrefs['level']) => void
  markRoomRead: (roomId: string) => void
  markMentionRead: (mentionId: string) => void
  markAllMentionsRead: () => void
  banMember: (memberId: string) => Promise<boolean>
  setDeputy: (memberId: string, add: boolean) => Promise<boolean>
  sponsorNewcomer: (memberId: string) => Promise<boolean>
  switchIdentity: (identityId: string) => Promise<boolean>
  switchIdentityForRoom: (roomId: string, identityId: string) => Promise<boolean>
  createIdentity: (displayName?: string) => Promise<string | null>
  inviteIdentity: (identityId: string) => Promise<boolean>
  renameIdentity: (displayName: string) => Promise<string | null>
  exportIdentity: () => Promise<string | null>
  previewIdentityToken: (token: string) => Promise<BridgeIdentityPreview>
  importIdentity: (token: string) => Promise<string | null>
}

const StoreContext = createContext<AppStore | null>(null)

function errorMessage(err: unknown): string {
  if (typeof err === 'string') return err
  if (err instanceof Error) return err.message
  return String(err)
}

export function AppStoreProvider({ children }: { children: ReactNode }) {
  const [rooms, setRooms] = useState<Room[]>([])
  const [messagesByRoom, setMessagesByRoom] = useState<Record<string, Message[]>>({})
  const [membersByRoom, setMembersByRoom] = useState<Record<string, Member[]>>({})
  const [dmThreads, setDmThreads] = useState<DmThread[]>([])
  const [discoverRooms, setDiscoverRooms] = useState<DiscoverRoom[]>([])
  const [discoverStatus, setDiscoverStatus] = useState<DiscoverStatus>('loading')
  const [join, setJoin] = useState<BridgeJoinState | null>(null)
  const [invitations, setInvitations] = useState<Invitation[]>([])
  const [mentions, setMentions] = useState<MentionNotification[]>([])
  const [identity, setIdentity] = useState<Identity>(FALLBACK_IDENTITY)
  const [viewedRoom, setViewedRoom] = useState<BridgeViewedRoom | null>(null)
  const [archivedRooms, setArchivedRooms] = useState<BridgeArchivedState>({
    status: 'idle',
    error: null,
    offers: [],
  })
  const [identitiesByRoom, setIdentitiesByRoom] = useState<
    Record<string, BridgeIdentity[]>
  >({})
  const [sponsorings, setSponsorings] = useState<SponsoringsByRoom>({})
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null)
  const [activeDmMemberId, setActiveDmMemberId] = useState<string | null>(null)
  const [membersPanelOpen, setMembersPanelOpen] = useState<boolean | null>(null)
  const [mobileView, setMobileView] = useState<MobileView>('chat')
  const [connectionStatus, setConnectionStatus] = useState<SyncStatus>('connecting')
  const [connectionError, setConnectionError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [theme, setTheme] = useState<ThemeMode>('auto')
  const [notificationPrefs, setNotificationPrefs] = useState<
    Record<string, RoomNotificationPrefs>
  >(() => loadRoomNotificationPrefs())
  const [ui, setUi] = useState<AppUiState>(emptyUi)
  const activeRoomRef = useRef<string | null>(null)
  const roomsRef = useRef<Room[]>([])
  const messagesByRoomRef = useRef(messagesByRoom)
  const membersByRoomRef = useRef(membersByRoom)
  const sponsoringsRef = useRef<SponsoringsByRoom>(sponsorings)
  const sponsorInFlightRef = useRef<Set<string>>(new Set())
  const sponsorTokensRef = useRef<Map<string, number>>(new Map())
  const sponsorTokenCounterRef = useRef(0)
  const runSponsorRef = useRef<
    (roomId: string, memberId: string) => Promise<boolean>
  >(async () => false)
  const activeDmMemberRef = useRef<string | null>(null)
  const notificationPrefsRef = useRef(notificationPrefs)
  const notificationSeededRef = useRef(false)
  const seenRoomMessagesRef = useRef<Set<string>>(new Set())
  const seenDmMessagesRef = useRef<Set<string>>(new Set())
  const seenMentionIdsRef = useRef<Set<string>>(new Set())
  const invitationCodeRef = useRef<Record<string, string>>({})
  roomsRef.current = rooms
  messagesByRoomRef.current = messagesByRoom
  membersByRoomRef.current = membersByRoom

  useEffect(() => {
    notificationPrefsRef.current = notificationPrefs
  }, [notificationPrefs])

  useEffect(() => installNotificationBridge(), [])
  useEffect(() => installCopySelectionHandler(), [])

  const processSnapshotNotifications = useCallback(
    (snapshot: BridgeSnapshot, next: ReturnType<typeof applySnapshotToState>) => {
      if (!snapshot.loaded) return
      const seenRoom = seenRoomMessagesRef.current
      const seenDm = seenDmMessagesRef.current
      const seenMentions = seenMentionIdsRef.current
      if (!notificationSeededRef.current) {
        for (const room of next.rooms) {
          for (const message of next.messagesByRoom[room.id] ?? []) {
            seenRoom.add(`${room.id}:${message.id}`)
          }
        }
        for (const thread of next.dmThreads) {
          for (const message of thread.messages) {
            seenDm.add(`${thread.roomId}:${message.id}`)
          }
        }
        for (const mention of next.mentions) seenMentions.add(mention.id)
        notificationSeededRef.current = true
        return
      }

      const settings = loadNotificationSettings()
      const visible = document.visibilityState === 'visible'
      const selfId = next.identity.id
      const selfName = next.identity.displayName
      const pending: Array<{ title: string; body: string; tag: string }> = []

      for (const room of next.rooms) {
        for (const message of next.messagesByRoom[room.id] ?? []) {
          const key = `${room.id}:${message.id}`
          if (seenRoom.has(key)) continue
          seenRoom.add(key)
          if (message.kind !== 'message' || message.authorId === selfId) continue
          if (visible && activeRoomRef.current === room.id) continue
          const pref = notificationPrefsRef.current[room.id]?.level ?? 'all'
          if (pref === 'none') continue
          if (pref === 'mentions') {
            const mentioned = message.mentions?.some((id) => id === selfId)
            if (
              !mentioned &&
              !message.body.toLowerCase().includes(`@${selfName.toLowerCase()}`)
            ) {
              continue
            }
          }
          pending.push({
            title: room.name,
            body: `${message.authorName}: ${message.body}`.slice(0, 240),
            tag: `room:${room.id}`,
          })
        }
      }

      if (settings.mentions) {
        for (const mention of next.mentions) {
          if (seenMentions.has(mention.id)) continue
          seenMentions.add(mention.id)
          if (mention.read) continue
          const pref = notificationPrefsRef.current[mention.roomId]?.level ?? 'all'
          if (pref === 'none') continue
          if (visible && activeRoomRef.current === mention.roomId) continue
          pending.push({
            title: `Mention in ${mention.roomName}`,
            body: `${mention.authorName}: ${mention.preview}`.slice(0, 240),
            tag: `room:${mention.roomId}`,
          })
        }
      }

      if (settings.directMessages) {
        for (const thread of next.dmThreads) {
          for (const message of thread.messages) {
            const key = `${thread.roomId}:${message.id}`
            if (seenDm.has(key)) continue
            seenDm.add(key)
            if (message.senderId === selfId) continue
            if (visible && activeDmMemberRef.current === thread.memberId) continue
            const member = next.membersByRoom[thread.roomId]?.find(
              (item) => item.id === thread.memberId,
            )
            pending.push({
              title: member?.displayName ?? 'Direct message',
              body: message.body.slice(0, 240),
              tag: `dm:${thread.memberId}`,
            })
          }
        }
      }

      if (!settings.desktop) return
      for (const item of pending) showDesktopNotification(item)
    },
    [],
  )

  const applyBridgeSnapshot = useCallback((snapshot: BridgeSnapshot) => {
    const next = applySnapshotToState(snapshot, activeRoomRef.current)
    processSnapshotNotifications(snapshot, next)
    setRooms((prev) => keepStable(prev, applyPinnedRooms(next.rooms)))
    setMessagesByRoom((prev) => reconcileMessagesByRoom(prev, next.messagesByRoom))
    setMembersByRoom((prev) => keepStable(prev, next.membersByRoom))
    setDmThreads((prev) => keepStable(prev, next.dmThreads))
    setDiscoverRooms((prev) => keepStable(prev, next.discoverRooms))
    setDiscoverStatus((prev) => (prev === next.discoverStatus ? prev : next.discoverStatus))
    setJoin((prev) => keepStable(prev, next.join))
    setIdentity((prev) => keepStable(prev, next.identity))
    setIdentitiesByRoom((prev) => keepStable(prev, next.identitiesByRoom))
    setMentions((prev) => keepStable(prev, next.mentions))
    setViewedRoom((prev) => keepStable(prev, next.viewedRoom))
    setArchivedRooms((prev) => keepStable(prev, next.archivedRooms))
    setConnectionStatus((prev) => (prev === snapshot.status ? prev : snapshot.status))
    setConnectionError((prev) => (prev === snapshot.error ? prev : snapshot.error))
    setLoaded((prev) => (prev === snapshot.loaded ? prev : snapshot.loaded))
    if (!activeRoomRef.current && snapshot.currentRoomId) {
      activeRoomRef.current = snapshot.currentRoomId
      setActiveRoomId(snapshot.currentRoomId)
    }
  }, [processSnapshotNotifications])

  const refresh = useCallback(() => {
    const snapshot = readSnapshot()
    if (snapshot) applyBridgeSnapshot(snapshot)
  }, [applyBridgeSnapshot])

  useEffect(() => {
    translationManager.hydrate()
    let cancelled = false
    initFreenet((snapshot) => {
      if (cancelled) return
      applyBridgeSnapshot(snapshot)
    })
      .then(() => connectToNode())
      .catch((err) => {
        if (cancelled) return
        setConnectionStatus('error')
        setConnectionError(errorMessage(err))
      })
    return () => {
      cancelled = true
    }
  }, [applyBridgeSnapshot])

  useEffect(() => {
    const root = document.documentElement
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const resolved = theme === 'auto' ? (media.matches ? 'dark' : 'light') : theme
      root.classList.remove('light', 'dark')
      root.classList.add(resolved)
      root.setAttribute('data-theme', resolved)
      root.setAttribute('data-accent', 'blue')
      root.style.colorScheme = resolved
    }
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [theme])

  useEffect(() => {
    const unread =
      rooms.reduce((sum, room) => sum + (room.unreadCount ?? 0), 0) +
      dmThreads.reduce((sum, thread) => sum + (thread.unreadCount ?? 0), 0)
    document.title = unread > 0 ? `(${unread}) Better River` : 'Better River'
  }, [rooms, dmThreads])

  const updateUi = useCallback((patch: Partial<AppUiState>) => {
    setUi((prev) => ({ ...prev, ...patch }))
  }, [])

  const setDraftText = useCallback((roomId: string, text: string) => {
    updateDraft(draftKey(roomId, identity.id), (current) => ({ ...current, text }))
  }, [identity.id])

  const setDraftReply = useCallback((roomId: string, reply: DraftReply | null) => {
    updateDraft(draftKey(roomId, identity.id), (current) => ({ ...current, replyTo: reply }))
  }, [identity.id])

  const clearDraft = useCallback((roomId: string, ifText?: string) => {
    updateDraft(draftKey(roomId, identity.id), (current) => {
      if (ifText !== undefined && current.text !== ifText) return current
      return null
    })
  }, [identity.id])

  const updateSponsorEntry = useCallback(
    (roomId: string, memberId: string, entry: SponsorPending | null) => {
      const prev = sponsoringsRef.current
      const room = { ...(prev[roomId] ?? {}) }
      if (entry) room[memberId] = entry
      else delete room[memberId]
      const next = { ...prev }
      if (Object.keys(room).length === 0) delete next[roomId]
      else next[roomId] = room
      sponsoringsRef.current = next
      setSponsorings(next)
    },
    [],
  )

  const clearRoomSponsorings = useCallback((roomId: string) => {
    const prefix = `${roomId}:`
    for (const key of Array.from(sponsorInFlightRef.current)) {
      if (key.startsWith(prefix)) sponsorInFlightRef.current.delete(key)
    }
    for (const key of Array.from(sponsorTokensRef.current.keys())) {
      if (key.startsWith(prefix)) sponsorTokensRef.current.delete(key)
    }
    const prev = sponsoringsRef.current
    if (!prev[roomId]) return
    const next = { ...prev }
    delete next[roomId]
    sponsoringsRef.current = next
    setSponsorings(next)
  }, [])

  const selectRoom = useCallback((roomId: string | null) => {
    const changed = activeRoomRef.current !== roomId
    if (changed && activeRoomRef.current) {
      clearRoomSponsorings(activeRoomRef.current)
    }
    activeRoomRef.current = roomId
    if (changed) {
      setActiveRoomId(roomId)
      const room = roomsRef.current.find((item) => item.id === roomId) ?? null
      if (room) {
        setIdentity(identityForRoom(room))
      }
    }
    if (activeDmMemberRef.current !== null) {
      activeDmMemberRef.current = null
      setActiveDmMemberId(null)
    }
    setMembersPanelOpen((prev) => (prev === null ? prev : null))
  }, [clearRoomSponsorings])

  const selectDm = useCallback((memberId: string | null) => {
    activeDmMemberRef.current = memberId
    setActiveDmMemberId(memberId)
  }, [])

  const toggleMembersPanel = useCallback(() => {
    setMembersPanelOpen((prev) => {
      if (prev === null) return window.innerWidth < 1024
      return !prev
    })
  }, [])

  const sendMessage = useCallback(async (
    roomId: string,
    body: string,
    replyToId?: string,
  ): Promise<string | null> => {
    const trimmed = body.trim()
    if (!roomId || !trimmed) return null
    try {
      const id = await bridgeApi.sendMessage(roomId, trimmed, replyToId)
      refresh()
      return id
    } catch (err) {
      toast.error(`Could not send message: ${errorMessage(err)}`)
      refresh()
      return null
    }
  }, [refresh])

  const retryMessage = useCallback(async (roomId: string, messageId: string) => {
    try {
      await bridgeApi.retryMessage(roomId, messageId)
      refresh()
      return true
    } catch (err) {
      toast.error(`Could not retry message: ${errorMessage(err)}`)
      refresh()
      return false
    }
  }, [refresh])

  const discardFailedMessage = useCallback(async (roomId: string, messageId: string) => {
    try {
      await bridgeApi.discardOutboxMessage(roomId, messageId)
      refresh()
      return true
    } catch (err) {
      toast.error(`Could not discard message: ${errorMessage(err)}`)
      refresh()
      return false
    }
  }, [refresh])

  const returnFailedToDraft = useCallback(async (roomId: string, messageId: string) => {
    const message = (messagesByRoomRef.current[roomId] ?? []).find(
      (item) => item.id === messageId,
    )
    try {
      await bridgeApi.discardOutboxMessage(roomId, messageId)
    } catch (err) {
      toast.error(`Could not return message to draft: ${errorMessage(err)}`)
      refresh()
      return false
    }
    if (message) {
      const key = draftKey(roomId, identity.id)
      updateDraft(key, (current) => {
        const failed = message.body
        const text =
          !current.text.trim() || current.text === failed
            ? failed
            : `${failed}\n\n${current.text}`
        const replyTo: DraftReply | null = message.replyTo
          ? {
              id: message.replyTo.messageId ?? '',
              authorName: message.replyTo.authorName,
              preview: message.replyTo.preview,
            }
          : current.replyTo
        return { text, replyTo }
      })
    }
    refresh()
    return true
  }, [identity.id, refresh])

  const resolveRoomInput = useCallback(async (raw: string): Promise<string | null> => {
    try {
      return await bridgeApi.resolveRoomInput(raw)
    } catch (err) {
      toast.error(`Could not open room: ${errorMessage(err)}`)
      return null
    }
  }, [])

  const toggleReaction = useCallback((roomId: string, messageId: string, emoji: string) => {
    setMessagesByRoom((prev) =>
      applyOptimisticReaction(prev, roomId, messageId, emoji),
    )
    const send = () => {
      bridgeApi.toggleReaction(roomId, messageId, emoji).catch((err) => {
        toast.error(`Could not update reaction: ${errorMessage(err)}`)
        refresh()
      })
    }
    // Paint the optimistic chip before the bridge snapshot refresh runs.
    window.requestAnimationFrame(() => window.setTimeout(send, 0))
  }, [refresh])

  const editMessage = useCallback(async (roomId: string, messageId: string, text: string) => {
    try {
      await bridgeApi.editMessage(roomId, messageId, text)
      refresh()
      return true
    } catch (err) {
      toast.error(`Could not edit message: ${errorMessage(err)}`)
      refresh()
      return false
    }
  }, [refresh])

  const deleteMessage = useCallback(async (roomId: string, messageId: string) => {
    try {
      await bridgeApi.deleteMessage(roomId, messageId)
      refresh()
      return true
    } catch (err) {
      toast.error(`Could not delete message: ${errorMessage(err)}`)
      refresh()
      return false
    }
  }, [refresh])

  const sendDm = useCallback((memberId: string, body: string) => {
    const trimmed = body.trim()
    if (!trimmed) return
    const contains = (roomId: string) =>
      (membersByRoom[roomId] ?? []).some((member) => member.id === memberId)
    const active = activeRoomRef.current
    const roomId =
      (active && contains(active) ? active : null) ??
      rooms.find((room) => contains(room.id))?.id ??
      active
    if (!roomId) {
      toast.error('Direct messages are sent inside a shared room. Open a room with this member first.')
      return
    }
    bridgeApi
      .sendDm(roomId, memberId, trimmed)
      .then(() => refresh())
      .catch((err) => {
        toast.error(`Could not send direct message: ${errorMessage(err)}`)
        refresh()
      })
  }, [membersByRoom, rooms, refresh])

  const findDmChannelRoom = useCallback(
    (memberId: string) => {
      const active = activeRoomRef.current
      if (active && (membersByRoom[active] ?? []).some((member) => member.id === memberId)) {
        return active
      }
      return (
        rooms.find((room) =>
          (membersByRoom[room.id] ?? []).some((member) => member.id === memberId),
        )?.id ?? active
      )
    },
    [membersByRoom, rooms],
  )

  const sendDmInvite = useCallback(
    (memberId: string, targetRoomId: string, personalMessage?: string) => {
      const roomId = findDmChannelRoom(memberId)
      if (!roomId) {
        toast.error('Open a room with this member to share an invite.')
        return
      }
      bridgeApi
        .sendDmInvite(roomId, memberId, targetRoomId, personalMessage)
        .then(() => refresh())
        .catch((err) => {
          toast.error(`Could not send invite: ${errorMessage(err)}`)
          refresh()
        })
    },
    [findDmChannelRoom, refresh],
  )

  const markDmRead = useCallback((roomId: string, memberId: string) => {
    // The bridge notifies changes after persisting, which refreshes the snapshot once.
    bridgeApi.markDmRead(roomId, memberId).catch(() => {})
  }, [])

  const archiveDmThread = useCallback((roomId: string, memberId: string) => {
    bridgeApi
      .archiveDmThread(roomId, memberId)
      .then(() => refresh())
      .catch((err) => {
        toast.error(`Could not archive conversation: ${errorMessage(err)}`)
        refresh()
      })
  }, [refresh])

  const unarchiveDmThread = useCallback((roomId: string, memberId: string) => {
    bridgeApi
      .unarchiveDmThread(roomId, memberId)
      .then(() => refresh())
      .catch((err) => {
        toast.error(`Could not restore conversation: ${errorMessage(err)}`)
        refresh()
      })
  }, [refresh])

  const openPublicRoom = useCallback(async (raw: string) => {
    try {
      const result = await bridgeApi.openPublicRoom(raw)
      refresh()
      return result
    } catch (err) {
      toast.error(`Could not open room link: ${errorMessage(err)}`)
      refresh()
      return { joined: false }
    }
  }, [refresh])

  const closePublicRoom = useCallback(() => {
    bridgeApi
      .closePublicRoom()
      .then(() => refresh())
      .catch(() => {})
  }, [refresh])

  const retryPublicRoom = useCallback(async () => {
    try {
      const result = await bridgeApi.retryPublicRoom()
      refresh()
      return result
    } catch (err) {
      toast.error(`Could not retry room link: ${errorMessage(err)}`)
      refresh()
      return { joined: false }
    }
  }, [refresh])

  const shortLinkForRoom = useCallback(async (roomId: string): Promise<string | null> => {
    try {
      return await bridgeApi.shortLinkForRoom(roomId)
    } catch (err) {
      toast.error(errorMessage(err))
      return null
    }
  }, [])

  const publicRoomLink = useCallback(async (roomId: string): Promise<string | null> => {
    try {
      return await bridgeApi.publicRoomLink(roomId)
    } catch (err) {
      toast.error(errorMessage(err))
      return null
    }
  }, [])

  const lookOlderRooms = useCallback(() => {
    bridgeApi
      .lookOlderRooms()
      .then(() => refresh())
      .catch((err) => {
        toast.error(`Could not look for older rooms: ${errorMessage(err)}`)
      })
  }, [refresh])

  const dismissOlderOffer = useCallback((roomId: string, identityId: string) => {
    bridgeApi
      .dismissOlderIdentity(roomId, identityId)
      .then(() => refresh())
      .catch(() => {})
  }, [refresh])

  const createRoom = useCallback(async (input: CreateRoomInput): Promise<string | null> => {
    try {
      const nickname = profileNameForNewRoom(identity)
      const roomId = await bridgeApi.createRoom({
        name: input.name,
        description: input.description,
        privacy: input.privacy,
        admission: input.admission,
        maxMembers: input.maxMembers,
        nickname,
        listed: input.listed,
      })
      refresh()
      return roomId
    } catch (err) {
      toast.error(`Could not create room: ${errorMessage(err)}`)
      refresh()
      return null
    }
  }, [identity.displayName, refresh])

  const markRoomRead = useCallback((roomId: string) => {
    const persist = () => {
      if (activeRoomRef.current !== roomId) return
      const room = roomsRef.current.find((item) => item.id === roomId)
      if (room && (room.unreadCount ?? 0) === 0 && (room.mentionCount ?? 0) === 0) {
        return
      }
      // The bridge notifies changes after persisting, which refreshes the snapshot once.
      bridgeApi.markRoomRead(roomId).catch(() => {
        // Reading is best-effort; a disconnected node leaves the badge.
      })
    }
    // Persisting the marker encodes the room record in WASM; let the room
    // switch paint and settle first so the click never waits on it.
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(persist, { timeout: 800 })
    } else {
      window.setTimeout(persist, 0)
    }
  }, [])

  const updateRoom = useCallback(async (roomId: string, patch: Partial<Room>): Promise<boolean> => {
    if (patch.unreadCount === 0 && patch.mentionCount === 0) {
      try {
        await bridgeApi.markRoomRead(roomId)
      } catch {
        // local optimistic clear below
      }
    }
    const synced =
      patch.name !== undefined ||
      patch.description !== undefined ||
      patch.admission !== undefined ||
      patch.maxMembers !== undefined ||
      patch.privacy !== undefined ||
      patch.listed !== undefined
    if (synced) {
      const current = rooms.find((r) => r.id === roomId)
      const name = patch.name ?? current?.name ?? ''
      const description = patch.description ?? current?.description ?? ''
      try {
        await bridgeApi.updateRoomDisplay(
          roomId,
          name,
          description,
          patch.admission ?? current?.admission,
          patch.maxMembers ?? current?.maxMembers,
          patch.privacy ?? current?.privacy,
          patch.listed ?? current?.listed,
        )
      } catch (err) {
        toast.error(`Could not update room: ${errorMessage(err)}`)
        refresh()
        return false
      }
    }
    if (patch.topic !== undefined) {
      try {
        await bridgeApi.updateRoomTopic(roomId, patch.topic)
      } catch (err) {
        toast.error(`Could not update room topic: ${errorMessage(err)}`)
        refresh()
        return false
      }
    }
    if (patch.pinned !== undefined) {
      try {
        await bridgeApi.updateRoomPinned(roomId, patch.pinned)
      } catch (err) {
        toast.error(`Could not update room pin: ${errorMessage(err)}`)
        refresh()
        return false
      }
    }
    refresh()
    // Local-only fields: unread counters.
    if (!synced && patch.topic === undefined && patch.pinned === undefined) {
      setRooms((prev) =>
        applyPinnedRooms(
          prev.map((room) => (room.id === roomId ? { ...room, ...patch } : room)),
        ),
      )
    }
    return true
  }, [rooms, refresh])

  const leaveRoom = useCallback(async (roomId: string): Promise<boolean> => {
    const room = roomsRef.current.find((item) => item.id === roomId)
    try {
      await bridgeApi.leaveRoom(roomId)
    } catch (err) {
      toast.error(`Could not leave room: ${errorMessage(err)}`)
      refresh()
      return false
    }
    clearDraftsForRoom(roomId)
    clearRoomSponsorings(roomId)
    if (activeRoomRef.current === roomId) {
      activeRoomRef.current = null
      setActiveRoomId(null)
    }
    refresh()
    toast.success(`Left ${room?.name ?? 'room'}`)
    return true
  }, [clearRoomSponsorings, refresh])

  const announceTakenName = useCallback((roomId: string) => {
    const room = readSnapshot()?.rooms.find((item) => item.id === roomId)
    if (!room) return
    const selfMember =
      room.members.find((member) => member.isSelf) ??
      room.members.find((member) => member.id === room.selfMemberId)
    if (!selfMember) return
    if (nameTakenByAnother(selfMember.displayName, selfMember.id, room.members)) {
      toast(NAME_TAKEN_ON_JOIN)
    }
  }, [])

  const joinRoom = useCallback(async (
    discoverId: string,
    nicknameOverride?: string,
  ): Promise<string | null> => {
    try {
      const nickname =
        nicknameOverride !== undefined
          ? nicknameOverride.trim()
          : profileNameForNewRoom(identity)
      const roomId = await bridgeApi.joinPublicRoom(
        discoverId,
        nickname,
        'Joined the room',
      )
      refresh()
      announceTakenName(roomId)
      activeRoomRef.current = roomId
      setActiveRoomId(roomId)
      return roomId
    } catch (err) {
      toast.error(`Could not join room: ${errorMessage(err)}`)
      refresh()
      return null
    }
  }, [announceTakenName, identity.displayName, refresh])

  const retryDiscover = useCallback(() => {
    retryDiscoverApi().catch((err) => {
      toast.error(`Could not load public rooms: ${errorMessage(err)}`)
    })
  }, [])

  const acceptInvitationCode = useCallback(async (
    code: string,
    nicknameOverride?: string,
  ): Promise<string | null> => {
    try {
      const nickname =
        nicknameOverride !== undefined
          ? nicknameOverride.trim()
          : profileNameForNewRoom(identity)
      const roomId = await bridgeApi.acceptInvitation(code, nickname)
      refresh()
      announceTakenName(roomId)
      activeRoomRef.current = roomId
      setActiveRoomId(roomId)
      return roomId
    } catch (err) {
      toast.error(`Could not accept invitation: ${errorMessage(err)}`)
      refresh()
      return null
    }
  }, [announceTakenName, identity.displayName, refresh])

  const acceptInvitation = useCallback(async (
    invitationId: string,
    nickname?: string,
  ): Promise<string | null> => {
    const code = invitationCodeRef.current[invitationId]
    if (!code) {
      setInvitations((prev) =>
        prev.map((item) => (item.id === invitationId ? { ...item, status: 'declined' } : item)),
      )
      return null
    }
    const roomId = await acceptInvitationCode(code, nickname)
    setInvitations((prev) =>
      prev.map((item) =>
        item.id === invitationId
          ? { ...item, status: roomId ? 'accepted' : 'declined' }
          : item,
      ),
    )
    if (roomId) {
      setUi((prev) => ({
        ...prev,
        receiveInvitation:
          prev.receiveInvitation?.id === invitationId ? null : prev.receiveInvitation,
      }))
    }
    return roomId
  }, [acceptInvitationCode])

  const declineInvitation = useCallback((invitationId: string) => {
    setInvitations((prev) =>
      prev.map((item) => (item.id === invitationId ? { ...item, status: 'declined' } : item)),
    )
    setUi((prev) => ({
      ...prev,
      receiveInvitation:
        prev.receiveInvitation?.id === invitationId ? null : prev.receiveInvitation,
    }))
  }, [])

  const receiveInvitationCode = useCallback((code: string) => {
    void acceptInvitationCode(code)
  }, [acceptInvitationCode])

  const persistRoomOrder = useCallback((next: Room[]) => {
    bridgeApi.updateRoomOrder(next.map((room) => room.id)).catch((err) => {
      toast.error(`Could not save room order: ${errorMessage(err)}`)
      refresh()
    })
  }, [refresh])

  const reorderRoom = useCallback((roomId: string, direction: 'up' | 'down') => {
    const prev = roomsRef.current
    const index = prev.findIndex((room) => room.id === roomId)
    if (index < 0) return
    const target = direction === 'up' ? index - 1 : index + 1
    if (target < 0 || target >= prev.length) return
    const list = [...prev]
    const [item] = list.splice(index, 1)
    list.splice(target, 0, item)
    const next = applyPinnedRooms(list)
    setRooms(next)
    persistRoomOrder(next)
  }, [persistRoomOrder])

  const moveRoom = useCallback((roomId: string, toIndex: number) => {
    const prev = roomsRef.current
    const index = prev.findIndex((room) => room.id === roomId)
    if (index < 0 || toIndex < 0 || toIndex >= prev.length || index === toIndex) {
      return
    }
    const list = [...prev]
    const [item] = list.splice(index, 1)
    list.splice(toIndex, 0, item)
    const next = applyPinnedRooms(list)
    setRooms(next)
    persistRoomOrder(next)
  }, [persistRoomOrder])

  const setNotificationPref = useCallback(
    (roomId: string, level: RoomNotificationPrefs['level']) => {
      setNotificationPrefs((prev) => {
        const next = { ...prev, [roomId]: { level } }
        saveRoomNotificationPrefs(next)
        notificationPrefsRef.current = next
        return next
      })
    },
    [],
  )

  const markMentionRead = useCallback((mentionId: string) => {
    setMentions((prev) =>
      prev.map((mention) => (mention.id === mentionId ? { ...mention, read: true } : mention)),
    )
    bridgeApi
      .markMentionRead(mentionId)
      .then(() => refresh())
      .catch(() => {})
  }, [refresh])

  const markAllMentionsRead = useCallback(() => {
    setMentions((prev) => prev.map((mention) => ({ ...mention, read: true })))
    bridgeApi
      .markAllMentionsRead()
      .then(() => refresh())
      .catch(() => {})
  }, [refresh])

  const banMember = useCallback(async (memberId: string): Promise<boolean> => {
    const roomId = activeRoomRef.current
    if (!roomId) return false
    try {
      await bridgeApi.banMember(roomId, memberId)
      refresh()
      return true
    } catch (err) {
      toast.error(`Could not ban member: ${errorMessage(err)}`)
      refresh()
      return false
    }
  }, [refresh])

  const setDeputy = useCallback(async (memberId: string, add: boolean): Promise<boolean> => {
    const roomId = activeRoomRef.current
    if (!roomId) return false
    try {
      await bridgeApi.setDeputy(roomId, memberId, add)
      refresh()
      return true
    } catch (err) {
      toast.error(`Could not update deputy: ${errorMessage(err)}`)
      refresh()
      return false
    }
  }, [refresh])

  const runSponsor = useCallback((roomId: string, memberId: string): Promise<boolean> => {
    const key = `${roomId}:${memberId}`
    if (sponsorInFlightRef.current.has(key)) return Promise.resolve(false)
    sponsorInFlightRef.current.add(key)
    const member = (membersByRoomRef.current[roomId] ?? []).find(
      (item) => item.id === memberId,
    )
    const name = member?.displayName ?? 'newcomer'
    const wasRetry = sponsoringsRef.current[roomId]?.[memberId]?.phase === 'retry'
    if (!wasRetry) toast(`Sponsoring ${name}…`)
    const token = ++sponsorTokenCounterRef.current
    sponsorTokensRef.current.set(key, token)
    updateSponsorEntry(roomId, memberId, { name, phase: 'sending' })
    return new Promise<boolean>((resolve) => {
      let settled = false
      let timer = 0
      const finish = (
        result: { ok: true } | { ok: false; why?: string; timeout?: boolean },
      ) => {
        if (settled) return
        settled = true
        window.clearTimeout(timer)
        if (sponsorTokensRef.current.get(key) !== token) {
          // Left the room: the sponsorship state was cleared there.
          resolve(false)
          return
        }
        sponsorTokensRef.current.delete(key)
        sponsorInFlightRef.current.delete(key)
        if (result.ok) {
          updateSponsorEntry(roomId, memberId, null)
          refresh()
          toast.success(`Sponsored ${name}.`)
          resolve(true)
          return
        }
        if (result.timeout) {
          updateSponsorEntry(roomId, memberId, { name, phase: 'retry' })
          refresh()
          toast(`Sponsored ${name} here, but the network has not confirmed it yet.`, {
            action: {
              label: 'Retry',
              onClick: () => {
                void runSponsorRef.current(roomId, memberId)
              },
            },
          })
          resolve(false)
          return
        }
        const snapshot = readSnapshot()
        const applied = Boolean(
          snapshot?.rooms.some(
            (room) =>
              room.id === roomId &&
              (room.members ?? []).some(
                (item) => item.id === memberId && !item.isNewcomer,
              ),
          ),
        )
        if (applied) {
          updateSponsorEntry(roomId, memberId, { name, phase: 'retry' })
          refresh()
          toast.error(
            `Freenet reported an error while sending the sponsorship of ${name}. Your copy of the room has them as a member; the network may not yet.`,
            {
              action: {
                label: 'Retry',
                onClick: () => {
                  void runSponsorRef.current(roomId, memberId)
                },
              },
            },
          )
        } else {
          updateSponsorEntry(roomId, memberId, null)
          refresh()
          toast.error(`Could not sponsor ${name}. ${result.why ?? 'The room did not accept it.'}`)
        }
        resolve(false)
      }
      timer = window.setTimeout(
        () => finish({ ok: false, timeout: true }),
        SPONSOR_CAP_MS,
      )
      bridgeApi
        .sponsorNewcomer(roomId, memberId)
        .then(() => finish({ ok: true }))
        .catch((err) => finish({ ok: false, why: errorMessage(err) }))
    })
  }, [refresh, updateSponsorEntry])
  runSponsorRef.current = runSponsor

  const sponsorNewcomer = useCallback((memberId: string): Promise<boolean> => {
    const roomId = activeRoomRef.current
    if (!roomId) return Promise.resolve(false)
    return runSponsor(roomId, memberId)
  }, [runSponsor])

  const renameIdentity = useCallback(async (displayName: string): Promise<string | null> => {
    const trimmed = displayName.trim()
    if (!trimmed) return 'Display name cannot be empty.'
    const roomId = activeRoomRef.current
    if (!roomId) {
      toast.error('Create or join a room before setting a nickname.')
      return 'Create or join a room before setting a nickname.'
    }
    try {
      await bridgeApi.renameIdentity(roomId, trimmed)
      refresh()
      return null
    } catch (err) {
      refresh()
      return errorMessage(err)
    }
  }, [refresh])

  const switchIdentityForRoom = useCallback(
    async (roomId: string, identityId: string): Promise<boolean> => {
      try {
        await bridgeApi.switchIdentity(roomId, identityId)
        refresh()
        return true
      } catch (err) {
        toast.error(`Could not switch identity: ${errorMessage(err)}`)
        refresh()
        return false
      }
    },
    [refresh],
  )

  const switchIdentity = useCallback(async (identityId: string): Promise<boolean> => {
    const roomId = activeRoomRef.current
    if (!roomId) {
      toast.error('Open a room before switching identity.')
      return false
    }
    try {
      await bridgeApi.switchIdentity(roomId, identityId)
      refresh()
      return true
    } catch (err) {
      toast.error(`Could not switch identity: ${errorMessage(err)}`)
      refresh()
      return false
    }
  }, [refresh])

  const createIdentity = useCallback(async (displayName?: string): Promise<string | null> => {
    const roomId = activeRoomRef.current
    if (!roomId) {
      toast.error('Open a room before creating a new identity.')
      return null
    }
    const trimmed = displayName?.trim()
    try {
      const created = await bridgeApi.createIdentity(roomId, trimmed || undefined)
      refresh()
      return created.name
    } catch (err) {
      toast.error(`Could not create identity: ${errorMessage(err)}`)
      refresh()
      return null
    }
  }, [refresh])

  const inviteIdentity = useCallback(async (identityId: string): Promise<boolean> => {
    const roomId = activeRoomRef.current
    if (!roomId) {
      toast.error('Open a room before inviting an identity.')
      return false
    }
    try {
      await bridgeApi.inviteIdentity(roomId, identityId)
      refresh()
      return true
    } catch (err) {
      toast.error(`Could not invite identity: ${errorMessage(err)}`)
      refresh()
      return false
    }
  }, [refresh])

  const exportIdentity = useCallback(async (): Promise<string | null> => {
    const roomId = activeRoomRef.current
    if (!roomId) {
      toast.error('Open a room before exporting an identity.')
      return null
    }
    try {
      return await bridgeApi.exportIdentity(roomId)
    } catch (err) {
      toast.error(errorMessage(err))
      return null
    }
  }, [])

  const previewIdentityToken = useCallback(async (token: string) => {
    return bridgeApi.previewIdentityToken(token)
  }, [])

  const importIdentity = useCallback(async (token: string): Promise<string | null> => {
    try {
      const roomId = await bridgeApi.importIdentity(token)
      refresh()
      activeRoomRef.current = roomId
      setActiveRoomId(roomId)
      return roomId
    } catch (err) {
      toast.error(`Could not import identity: ${errorMessage(err)}`)
      refresh()
      return null
    }
  }, [refresh])

  const chosenRoomId =
    activeRoomId ??
    rooms[0]?.id ??
    null
  const identities = useMemo<BridgeIdentity[]>(() => {
    const fromBridge = chosenRoomId ? identitiesByRoom[chosenRoomId] : undefined
    if (fromBridge && fromBridge.length > 0) return fromBridge
    return [
      {
        ...identity,
        isCurrent: true,
        isMember: true,
        isOwner: identity.isOwner ?? false,
      },
    ]
  }, [chosenRoomId, identitiesByRoom, identity])

  const value = useMemo<AppStore>(
    () => ({
      rooms,
      messagesByRoom,
      membersByRoom,
      dmThreads,
      discoverRooms,
      discoverStatus,
      join,
      invitations,
      mentions,
      identity,
      viewedRoom,
      archivedRooms,
      identities,
      identitiesByRoom,
      sponsorings,
      activeRoomId,
      activeDmMemberId,
      membersPanelOpen,
      mobileView,
      connectionStatus,
      connectionError,
      loaded,
      theme,
      notificationPrefs,
      ui,
      selectRoom,
      selectDm,
      setMobileView,
      setMembersPanelOpen,
      toggleMembersPanel,
      setTheme,
      updateUi,
      setDraftText,
      setDraftReply,
      clearDraft,
      sendMessage,
      retryMessage,
      discardFailedMessage,
      returnFailedToDraft,
      resolveRoomInput,
      toggleReaction,
      editMessage,
      deleteMessage,
      sendDm,
      sendDmInvite,
      markDmRead,
      archiveDmThread,
      unarchiveDmThread,
      openPublicRoom,
      closePublicRoom,
      retryPublicRoom,
      shortLinkForRoom,
      publicRoomLink,
      lookOlderRooms,
      dismissOlderOffer,
      createRoom,
      updateRoom,
      leaveRoom,
      joinRoom,
      retryDiscover,
      acceptInvitation,
      acceptInvitationCode,
      declineInvitation,
      receiveInvitationCode,
      reorderRoom,
      moveRoom,
      setNotificationPref,
      markRoomRead,
      markMentionRead,
      markAllMentionsRead,
      banMember,
      setDeputy,
      sponsorNewcomer,
      switchIdentity,
      switchIdentityForRoom,
      createIdentity,
      inviteIdentity,
      renameIdentity,
      exportIdentity,
      previewIdentityToken,
      importIdentity,
    }),
    [
      rooms,
      messagesByRoom,
      membersByRoom,
      dmThreads,
      discoverRooms,
      discoverStatus,
      join,
      invitations,
      mentions,
      identity,
      viewedRoom,
      archivedRooms,
      identities,
      identitiesByRoom,
      sponsorings,
      activeRoomId,
      activeDmMemberId,
      membersPanelOpen,
      mobileView,
      connectionStatus,
      connectionError,
      loaded,
      theme,
      notificationPrefs,
      ui,
      selectRoom,
      selectDm,
      toggleMembersPanel,
      updateUi,
      setDraftText,
      setDraftReply,
      clearDraft,
      sendMessage,
      retryMessage,
      discardFailedMessage,
      returnFailedToDraft,
      resolveRoomInput,
      toggleReaction,
      editMessage,
      deleteMessage,
      sendDm,
      sendDmInvite,
      markDmRead,
      archiveDmThread,
      unarchiveDmThread,
      openPublicRoom,
      closePublicRoom,
      retryPublicRoom,
      shortLinkForRoom,
      publicRoomLink,
      lookOlderRooms,
      dismissOlderOffer,
      createRoom,
      updateRoom,
      leaveRoom,
      joinRoom,
      retryDiscover,
      acceptInvitation,
      acceptInvitationCode,
      declineInvitation,
      receiveInvitationCode,
      reorderRoom,
      moveRoom,
      setNotificationPref,
      markRoomRead,
      markMentionRead,
      markAllMentionsRead,
      banMember,
      setDeputy,
      sponsorNewcomer,
      switchIdentity,
      switchIdentityForRoom,
      createIdentity,
      inviteIdentity,
      renameIdentity,
      exportIdentity,
      previewIdentityToken,
      importIdentity,
    ],
  )

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useAppStore(): AppStore {
  const store = useContext(StoreContext)
  if (!store) {
    throw new Error('useAppStore must be used within AppStoreProvider')
  }
  return store
}

export type { AdmissionPolicy, PrivacyMode }
