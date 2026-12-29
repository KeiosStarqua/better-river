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
  type BridgeDmThread,
  type BridgeIdentity,
  type BridgeIdentityPreview,
  type BridgeJoinState,
  type BridgeSnapshot,
} from '@better-river/client'
import { translationManager } from './translation'
import type {
  AdmissionPolicy,
  AppUiState,
  CreateRoomInput,
  DiscoverRoom,
  DmThread,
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
  memberInfoId: null,
  inviteMemberOpen: false,
  switchIdentityOpen: false,
  receiveInvitation: null,
  actionsMenuRoomId: null,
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

function hueFor(id: string): number {
  let hash = 2166136261
  for (let i = 0; i < id.length; i += 1) {
    hash ^= id.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0) % 360
}

function identityFromBridge(snapshot: BridgeSnapshot): Identity {
  const room =
    snapshot.rooms.find((r) => r.id === snapshot.currentRoomId) ??
    snapshot.rooms[0] ??
    null
  if (room && room.selfMemberId) {
    const selfMember = room.members.find((m) => m.id === room.selfMemberId)
    return {
      id: room.selfMemberId,
      displayName: room.selfName ?? selfMember?.displayName ?? 'Member',
      shortHandle: room.selfMemberId,
      avatarHue: selfMember?.avatarHue ?? hueFor(room.selfMemberId),
      isOwner: room.isOwner,
    }
  }
  if (snapshot.rooms.length > 0) {
    return FALLBACK_EMPTY
  }
  return FALLBACK_IDENTITY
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
      selfMemberId: _selfMemberId,
      selfName: _selfName,
      isOwner: _isOwner,
      ...room
    } = bridgeRoom
    rooms.push(room as Room)
    messagesByRoom[room.id] = messages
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
    memberId: thread.memberId,
    messages: thread.messages.map((message) => ({
      id: message.id,
      senderId: message.senderId,
      body: message.body,
      timestamp: message.timestamp,
      state: 'sent' as const,
    })),
    unreadCount: 0,
    lastActivityAt: thread.lastActivityAt,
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
    identity: identityFromBridge(snapshot),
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
  identities: BridgeIdentity[]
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
  setConnectionStatus: (status: SyncStatus) => void
  setTheme: (theme: ThemeMode) => void
  updateUi: (patch: Partial<AppUiState>) => void

  sendMessage: (roomId: string, body: string, replyToId?: string) => void
  retryMessage: (roomId: string, messageId: string) => void
  toggleReaction: (roomId: string, messageId: string, emoji: string) => void
  editMessage: (roomId: string, messageId: string, text: string) => Promise<boolean>
  deleteMessage: (roomId: string, messageId: string) => Promise<boolean>
  sendDm: (memberId: string, body: string) => void
  createRoom: (input: CreateRoomInput) => Promise<string | null>
  updateRoom: (roomId: string, patch: Partial<Room>) => Promise<boolean>
  joinRoom: (discoverId: string) => Promise<string | null>
  retryDiscover: () => void
  acceptInvitation: (invitationId: string) => Promise<string | null>
  acceptInvitationCode: (code: string) => Promise<string | null>
  declineInvitation: (invitationId: string) => void
  receiveInvitationCode: (code: string) => void
  reorderRoom: (roomId: string, direction: 'up' | 'down') => void
  setNotificationPref: (roomId: string, level: RoomNotificationPrefs['level']) => void
  markRoomRead: (roomId: string) => void
  markMentionRead: (mentionId: string) => void
  markAllMentionsRead: () => void
  banMember: (memberId: string) => Promise<boolean>
  setDeputy: (memberId: string, add: boolean) => Promise<boolean>
  sponsorNewcomer: (memberId: string) => Promise<boolean>
  switchIdentity: (identityId: string) => Promise<boolean>
  createIdentity: (displayName?: string) => Promise<string | null>
  renameIdentity: (displayName: string) => Promise<boolean>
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
  const [identitiesByRoom, setIdentitiesByRoom] = useState<
    Record<string, BridgeIdentity[]>
  >({})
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
  >({})
  const [ui, setUi] = useState<AppUiState>(emptyUi)
  const activeRoomRef = useRef<string | null>(null)
  const invitationCodeRef = useRef<Record<string, string>>({})

  const refresh = useCallback(() => {
    const snapshot = readSnapshot()
    if (!snapshot) return
    const next = applySnapshotToState(snapshot, activeRoomRef.current)
    setRooms(next.rooms)
    setMessagesByRoom(next.messagesByRoom)
    setMembersByRoom(next.membersByRoom)
    setDmThreads(next.dmThreads)
    setDiscoverRooms(next.discoverRooms)
    setDiscoverStatus(next.discoverStatus)
    setJoin(next.join)
    setIdentity(next.identity)
    setIdentitiesByRoom(next.identitiesByRoom)
    setMentions(next.mentions)
    setConnectionStatus(snapshot.status)
    setConnectionError(snapshot.error)
    setLoaded(snapshot.loaded)
    if (!activeRoomRef.current && snapshot.currentRoomId) {
      activeRoomRef.current = snapshot.currentRoomId
      setActiveRoomId(snapshot.currentRoomId)
    }
  }, [])

  useEffect(() => {
    translationManager.hydrate()
    let cancelled = false
    initFreenet((snapshot) => {
      if (cancelled) return
      const next = applySnapshotToState(snapshot, activeRoomRef.current)
      setRooms(next.rooms)
      setMessagesByRoom(next.messagesByRoom)
      setMembersByRoom(next.membersByRoom)
      setDmThreads(next.dmThreads)
      setDiscoverRooms(next.discoverRooms)
      setDiscoverStatus(next.discoverStatus)
      setJoin(next.join)
      setIdentity(next.identity)
      setIdentitiesByRoom(next.identitiesByRoom)
      setMentions(next.mentions)
      setConnectionStatus(snapshot.status)
      setConnectionError(snapshot.error)
      setLoaded(snapshot.loaded)
      if (!activeRoomRef.current && snapshot.currentRoomId) {
        activeRoomRef.current = snapshot.currentRoomId
        setActiveRoomId(snapshot.currentRoomId)
      }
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
  }, [])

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
    const unread = rooms.reduce((sum, room) => sum + (room.unreadCount ?? 0), 0)
    document.title = unread > 0 ? `(${unread}) Better River` : 'Better River'
  }, [rooms])

  const updateUi = useCallback((patch: Partial<AppUiState>) => {
    setUi((prev) => ({ ...prev, ...patch }))
  }, [])

  const selectRoom = useCallback((roomId: string | null) => {
    activeRoomRef.current = roomId
    setActiveRoomId(roomId)
    setActiveDmMemberId(null)
    setMembersPanelOpen(null)
  }, [])

  const selectDm = useCallback((memberId: string | null) => {
    setActiveDmMemberId(memberId)
  }, [])

  const toggleMembersPanel = useCallback(() => {
    setMembersPanelOpen((prev) => {
      if (prev === null) return window.innerWidth < 1024
      return !prev
    })
  }, [])

  const sendMessage = useCallback((roomId: string, body: string, replyToId?: string) => {
    const trimmed = body.trim()
    if (!roomId || !trimmed) return
    bridgeApi
      .sendMessage(roomId, trimmed, replyToId)
      .then(() => refresh())
      .catch((err) => {
        toast.error(`Could not send message: ${errorMessage(err)}`)
        refresh()
      })
  }, [refresh])

  const retryMessage = useCallback(() => {
    refresh()
  }, [refresh])

  const toggleReaction = useCallback((roomId: string, messageId: string, emoji: string) => {
    bridgeApi
      .toggleReaction(roomId, messageId, emoji)
      .then(() => refresh())
      .catch((err) => {
        toast.error(`Could not update reaction: ${errorMessage(err)}`)
        refresh()
      })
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

  const createRoom = useCallback(async (input: CreateRoomInput): Promise<string | null> => {
    try {
      const nickname =
        identity.displayName === 'You' ||
        identity.displayName === 'Not signed in' ||
        identity.displayName === 'unknown'
          ? 'Member'
          : identity.displayName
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
    bridgeApi
      .markRoomRead(roomId)
      .then(() => refresh())
      .catch(() => {
        // Reading is best-effort; a disconnected node leaves the badge.
      })
  }, [refresh])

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
    refresh()
    // Local-only fields: pinned, unread counters, topic.
    if (!synced || patch.topic !== undefined) {
      setRooms((prev) => prev.map((room) => (room.id === roomId ? { ...room, ...patch } : room)))
    }
    return true
  }, [rooms, refresh])

  const joinRoom = useCallback(async (discoverId: string): Promise<string | null> => {
    try {
      const nickname =
        identity.displayName === 'You' ||
        identity.displayName === 'Not signed in' ||
        identity.displayName === 'unknown'
          ? 'Member'
          : identity.displayName
      const roomId = await bridgeApi.joinPublicRoom(
        discoverId,
        nickname,
        'Joined the room',
      )
      refresh()
      activeRoomRef.current = roomId
      setActiveRoomId(roomId)
      return roomId
    } catch (err) {
      toast.error(`Could not join room: ${errorMessage(err)}`)
      refresh()
      return null
    }
  }, [identity.displayName, refresh])

  const retryDiscover = useCallback(() => {
    retryDiscoverApi().catch((err) => {
      toast.error(`Could not load public rooms: ${errorMessage(err)}`)
    })
  }, [])

  const acceptInvitationCode = useCallback(async (code: string): Promise<string | null> => {
    try {
      const nickname = identity.displayName === 'Not signed in' || identity.displayName === 'You'
        ? 'Member'
        : identity.displayName
      const roomId = await bridgeApi.acceptInvitation(code, nickname)
      refresh()
      activeRoomRef.current = roomId
      setActiveRoomId(roomId)
      return roomId
    } catch (err) {
      toast.error(`Could not accept invitation: ${errorMessage(err)}`)
      refresh()
      return null
    }
  }, [identity.displayName, refresh])

  const acceptInvitation = useCallback(async (invitationId: string): Promise<string | null> => {
    const code = invitationCodeRef.current[invitationId]
    if (!code) {
      setInvitations((prev) =>
        prev.map((item) => (item.id === invitationId ? { ...item, status: 'declined' } : item)),
      )
      return null
    }
    const roomId = await acceptInvitationCode(code)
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

  const reorderRoom = useCallback((roomId: string, direction: 'up' | 'down') => {
    setRooms((prev) => {
      const index = prev.findIndex((room) => room.id === roomId)
      if (index < 0) return prev
      const target = direction === 'up' ? index - 1 : index + 1
      if (target < 0 || target >= prev.length) return prev
      const next = [...prev]
      const [item] = next.splice(index, 1)
      next.splice(target, 0, item)
      return next
    })
  }, [])

  const setNotificationPref = useCallback(
    (roomId: string, level: RoomNotificationPrefs['level']) => {
      setNotificationPrefs((prev) => ({ ...prev, [roomId]: { level } }))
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

  const sponsorNewcomer = useCallback(async (memberId: string): Promise<boolean> => {
    const roomId = activeRoomRef.current
    if (!roomId) return false
    try {
      await bridgeApi.sponsorNewcomer(roomId, memberId)
      refresh()
      return true
    } catch (err) {
      toast.error(`Could not sponsor newcomer: ${errorMessage(err)}`)
      refresh()
      return false
    }
  }, [refresh])

  const renameIdentity = useCallback(async (displayName: string): Promise<boolean> => {
    const trimmed = displayName.trim()
    if (!trimmed) return false
    const roomId = activeRoomRef.current
    if (!roomId) {
      toast.error('Create or join a room before setting a nickname.')
      return false
    }
    try {
      await bridgeApi.renameIdentity(roomId, trimmed)
      refresh()
      return true
    } catch (err) {
      toast.error(`Could not change nickname: ${errorMessage(err)}`)
      refresh()
      return false
    }
  }, [refresh])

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
      identities,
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
      setConnectionStatus,
      setTheme,
      updateUi,
      sendMessage,
      retryMessage,
      toggleReaction,
      editMessage,
      deleteMessage,
      sendDm,
      createRoom,
      updateRoom,
      joinRoom,
      retryDiscover,
      acceptInvitation,
      acceptInvitationCode,
      declineInvitation,
      receiveInvitationCode,
      reorderRoom,
      setNotificationPref,
      markRoomRead,
      markMentionRead,
      markAllMentionsRead,
      banMember,
      setDeputy,
      sponsorNewcomer,
      switchIdentity,
      createIdentity,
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
      identities,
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
      sendMessage,
      retryMessage,
      toggleReaction,
      editMessage,
      deleteMessage,
      sendDm,
      createRoom,
      updateRoom,
      joinRoom,
      retryDiscover,
      acceptInvitation,
      acceptInvitationCode,
      declineInvitation,
      receiveInvitationCode,
      reorderRoom,
      setNotificationPref,
      markRoomRead,
      markMentionRead,
      markAllMentionsRead,
      banMember,
      setDeputy,
      sponsorNewcomer,
      switchIdentity,
      createIdentity,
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
