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
  type BridgeSnapshot,
} from '@better-river/client'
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

function applySnapshotToState(snapshot: BridgeSnapshot): {
  rooms: Room[]
  messagesByRoom: Record<string, Message[]>
  membersByRoom: Record<string, Member[]>
  identity: Identity
} {
  const rooms: Room[] = []
  const messagesByRoom: Record<string, Message[]> = {}
  const membersByRoom: Record<string, Member[]> = {}
  for (const bridgeRoom of snapshot.rooms) {
    const {
      messages,
      members,
      contractId: _contractId,
      selfMemberId: _selfMemberId,
      selfName: _selfName,
      isOwner: _isOwner,
      ...room
    } = bridgeRoom
    rooms.push(room as Room)
    messagesByRoom[room.id] = messages
    membersByRoom[room.id] = members
  }
  return {
    rooms,
    messagesByRoom,
    membersByRoom,
    identity: identityFromBridge(snapshot),
  }
}

export interface AppStore {
  rooms: Room[]
  messagesByRoom: Record<string, Message[]>
  membersByRoom: Record<string, Member[]>
  dmThreads: DmThread[]
  discoverRooms: DiscoverRoom[]
  invitations: Invitation[]
  mentions: MentionNotification[]
  identity: Identity
  identities: Identity[]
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
  joinRoom: (discoverId: string) => string | null
  acceptInvitation: (invitationId: string) => Promise<string | null>
  acceptInvitationCode: (code: string) => Promise<string | null>
  declineInvitation: (invitationId: string) => void
  receiveInvitationCode: (code: string) => void
  reorderRoom: (roomId: string, direction: 'up' | 'down') => void
  setNotificationPref: (roomId: string, level: RoomNotificationPrefs['level']) => void
  markMentionRead: (mentionId: string) => void
  markAllMentionsRead: () => void
  switchIdentity: (identityId: string) => void
  createIdentity: (displayName: string) => void
  renameIdentity: (displayName: string) => void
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
  const [dmThreads] = useState<DmThread[]>([])
  const [discoverRooms] = useState<DiscoverRoom[]>([])
  const [invitations, setInvitations] = useState<Invitation[]>([])
  const [mentions, setMentions] = useState<MentionNotification[]>([])
  const [identity, setIdentity] = useState<Identity>(FALLBACK_IDENTITY)
  const [identities, setIdentities] = useState<Identity[]>([FALLBACK_IDENTITY])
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
    const next = applySnapshotToState(snapshot)
    setRooms(next.rooms)
    setMessagesByRoom(next.messagesByRoom)
    setMembersByRoom(next.membersByRoom)
    setIdentity(next.identity)
    setIdentities((prev) => {
      if (prev.length === 0) return [next.identity]
      return prev.map((item, idx) => (idx === 0 ? next.identity : item))
    })
    setConnectionStatus(snapshot.status)
    setConnectionError(snapshot.error)
    setLoaded(snapshot.loaded)
    if (!activeRoomRef.current && snapshot.currentRoomId) {
      activeRoomRef.current = snapshot.currentRoomId
      setActiveRoomId(snapshot.currentRoomId)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    initFreenet((snapshot) => {
      if (cancelled) return
      const next = applySnapshotToState(snapshot)
      setRooms(next.rooms)
      setMessagesByRoom(next.messagesByRoom)
      setMembersByRoom(next.membersByRoom)
      setIdentity(next.identity)
      setIdentities((prev) =>
        prev.length === 0 ? [next.identity] : prev.map((item, i) => (i === 0 ? next.identity : item)),
      )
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

  const sendDm = useCallback(() => {
    toast.error('Direct messages are not connected to Freenet yet.')
  }, [])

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
      })
      refresh()
      return roomId
    } catch (err) {
      toast.error(`Could not create room: ${errorMessage(err)}`)
      refresh()
      return null
    }
  }, [identity.displayName, refresh])

  const updateRoom = useCallback(async (roomId: string, patch: Partial<Room>): Promise<boolean> => {
    if (
      patch.name !== undefined ||
      patch.description !== undefined ||
      patch.admission !== undefined ||
      patch.maxMembers !== undefined
    ) {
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
        )
        refresh()
        return true
      } catch (err) {
        toast.error(`Could not update room: ${errorMessage(err)}`)
        refresh()
        return false
      }
    }
    // Local-only fields: pinned, unread counters, topic.
    setRooms((prev) => prev.map((room) => (room.id === roomId ? { ...room, ...patch } : room)))
    return true
  }, [rooms, refresh])

  const joinRoom = useCallback((_discoverId: string): string | null => {
    toast.error('Public room discovery is not connected to Freenet yet.')
    return null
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
  }, [])

  const markAllMentionsRead = useCallback(() => {
    setMentions((prev) => prev.map((mention) => ({ ...mention, read: true })))
  }, [])

  const renameIdentity = useCallback((displayName: string) => {
    const trimmed = displayName.trim()
    if (!trimmed) return
    const roomId = activeRoomRef.current
    if (!roomId) {
      toast.error('Create or join a room before setting a nickname.')
      return
    }
    bridgeApi
      .setNickname(roomId, trimmed)
      .then(() => refresh())
      .catch((err) => {
        toast.error(`Could not change nickname: ${errorMessage(err)}`)
        refresh()
      })
  }, [refresh])

  const switchIdentity = useCallback((identityId: string) => {
    const next = identities.find((item) => item.id === identityId)
    if (next) setIdentity(next)
  }, [identities])

  const createIdentity = useCallback((displayName: string) => {
    renameIdentity(displayName)
  }, [renameIdentity])

  const value = useMemo<AppStore>(
    () => ({
      rooms,
      messagesByRoom,
      membersByRoom,
      dmThreads,
      discoverRooms,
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
      acceptInvitation,
      acceptInvitationCode,
      declineInvitation,
      receiveInvitationCode,
      reorderRoom,
      setNotificationPref,
      markMentionRead,
      markAllMentionsRead,
      switchIdentity,
      createIdentity,
      renameIdentity,
    }),
    [
      rooms,
      messagesByRoom,
      membersByRoom,
      dmThreads,
      discoverRooms,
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
      acceptInvitation,
      acceptInvitationCode,
      declineInvitation,
      receiveInvitationCode,
      reorderRoom,
      setNotificationPref,
      markMentionRead,
      markAllMentionsRead,
      switchIdentity,
      createIdentity,
      renameIdentity,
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
