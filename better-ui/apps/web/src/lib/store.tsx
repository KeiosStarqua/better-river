import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import {
  IDENTITY,
  IDENTITIES,
  INITIAL_DISCOVER_ROOMS,
  INITIAL_DM_THREADS,
  INITIAL_INVITATIONS,
  INITIAL_MENTIONS,
  INITIAL_MESSAGES_BY_ROOM,
  INITIAL_ROOMS,
  MEMBERS,
  MEMBER_LIST_BY_ROOM,
  MOCK_NOW,
} from './mock-data'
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

let idCounter = 0
function nextId(prefix: string) {
  idCounter += 1
  return `${prefix}-${Date.now().toString(36)}-${idCounter}`
}

function cloneState<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function preview(body: string, max = 80) {
  const flat = body.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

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

function initialMessages(): Record<string, Message[]> {
  return cloneState(INITIAL_MESSAGES_BY_ROOM)
}

function initialRooms(): Room[] {
  return cloneState(INITIAL_ROOMS)
}

function initialMembersByRoom(): Record<string, Member[]> {
  return cloneState(MEMBER_LIST_BY_ROOM)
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
  sendDm: (memberId: string, body: string) => void
  createRoom: (input: CreateRoomInput) => string
  updateRoom: (roomId: string, patch: Partial<Room>) => void
  joinRoom: (discoverId: string) => string | null
  acceptInvitation: (invitationId: string) => string | null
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

export function AppStoreProvider({ children }: { children: ReactNode }) {
  const [rooms, setRooms] = useState<Room[]>(initialRooms)
  const [messagesByRoom, setMessagesByRoom] =
    useState<Record<string, Message[]>>(initialMessages)
  const [membersByRoom, setMembersByRoom] = useState<Record<string, Member[]>>(
    initialMembersByRoom,
  )
  const [dmThreads, setDmThreads] = useState<DmThread[]>(() =>
    cloneState(INITIAL_DM_THREADS),
  )
  const [discoverRooms, setDiscoverRooms] = useState<DiscoverRoom[]>(() =>
    cloneState(INITIAL_DISCOVER_ROOMS),
  )
  const [invitations, setInvitations] = useState<Invitation[]>(() =>
    cloneState(INITIAL_INVITATIONS),
  )
  const [mentions, setMentions] = useState<MentionNotification[]>(() =>
    cloneState(INITIAL_MENTIONS),
  )
  const [identities, setIdentities] = useState<Identity[]>(() => cloneState(IDENTITIES))
  const [identity, setIdentity] = useState<Identity>(() => cloneState(IDENTITY))
  const [activeRoomId, setActiveRoomId] = useState<string | null>(
    INITIAL_ROOMS[0]?.id ?? null,
  )
  const [activeDmMemberId, setActiveDmMemberId] = useState<string | null>(null)
  const [membersPanelOpen, setMembersPanelOpen] = useState<boolean | null>(null)
  const [mobileView, setMobileView] = useState<MobileView>('chat')
  const [connectionStatus, setConnectionStatus] = useState<SyncStatus>('connected')
  const [theme, setTheme] = useState<ThemeMode>('auto')
  const [notificationPrefs, setNotificationPrefs] = useState<
    Record<string, RoomNotificationPrefs>
  >({})
  const [ui, setUi] = useState<AppUiState>(EMPTY_UI)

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
    setActiveRoomId(roomId)
    setActiveDmMemberId(null)
    setMembersPanelOpen(null)
    if (roomId) {
      setRooms((prev) =>
        prev.map((room) =>
          room.id === roomId ? { ...room, unreadCount: 0, mentionCount: 0 } : room,
        ),
      )
      setMentions((prev) =>
        prev.map((mention) =>
          mention.roomId === roomId ? { ...mention, read: true } : mention,
        ),
      )
    }
  }, [])

  const selectDm = useCallback((memberId: string | null) => {
    setActiveDmMemberId(memberId)
    if (memberId) {
      setDmThreads((prev) =>
        prev.map((thread) =>
          thread.memberId === memberId ? { ...thread, unreadCount: 0 } : thread,
        ),
      )
    }
  }, [])

  const toggleMembersPanel = useCallback(() => {
    setMembersPanelOpen((prev) => {
      if (prev === null) return window.innerWidth < 1024 ? true : false
      return !prev
    })
  }, [])

  const sendMessage = useCallback(
    (roomId: string, body: string, replyToId?: string) => {
      const trimmed = body.trim()
      if (!roomId || !trimmed) return
      setMessagesByRoom((prev) => {
        const list = prev[roomId] ?? []
        const replied = replyToId
          ? list.find((message) => message.id === replyToId)
          : undefined
        const message: Message = {
          id: nextId('msg'),
          roomId,
          authorId: identity.id,
          authorName: identity.displayName,
          authorHue: identity.avatarHue,
          body: trimmed,
          timestamp: Date.now(),
          kind: 'message',
          reactions: [],
          state: 'sent',
          mentions: trimmed.includes('@') ? [trimmed.match(/@([A-Za-z][\w .-]*)/)?.[1] ?? ''] : [],
          replyTo: replied
            ? { authorName: replied.authorName, preview: preview(replied.body) }
            : undefined,
        }
        return { ...prev, [roomId]: [...list, message] }
      })
      setRooms((prev) =>
        prev.map((room) =>
          room.id === roomId
            ? { ...room, lastActivityAt: Date.now() }
            : room,
        ),
      )
    },
    [identity],
  )

  const retryMessage = useCallback((roomId: string, messageId: string) => {
    setMessagesByRoom((prev) => ({
      ...prev,
      [roomId]: (prev[roomId] ?? []).map((message) =>
        message.id === messageId ? { ...message, state: 'sent' } : message,
      ),
    }))
  }, [])

  const toggleReaction = useCallback(
    (roomId: string, messageId: string, emoji: string) => {
      setMessagesByRoom((prev) => ({
        ...prev,
        [roomId]: (prev[roomId] ?? []).map((message) => {
          if (message.id !== messageId) return message
          const existing = message.reactions.find((r) => r.emoji === emoji)
          let reactions
          if (!existing) {
            reactions = [...message.reactions, { emoji, count: 1, reactedByMe: true }]
          } else if (existing.reactedByMe) {
            const count = existing.count - 1
            reactions =
              count <= 0
                ? message.reactions.filter((r) => r.emoji !== emoji)
                : message.reactions.map((r) =>
                    r.emoji === emoji ? { ...r, count, reactedByMe: false } : r,
                  )
          } else {
            reactions = message.reactions.map((r) =>
              r.emoji === emoji
                ? { ...r, count: r.count + 1, reactedByMe: true }
                : r,
            )
          }
          return { ...message, reactions }
        }),
      }))
    },
    [],
  )

  const sendDm = useCallback(
    (memberId: string, body: string) => {
      const trimmed = body.trim()
      if (!memberId || !trimmed) return
      setDmThreads((prev) => {
        const existing = prev.find((thread) => thread.memberId === memberId)
        const message = {
          id: nextId('dm'),
          senderId: identity.id,
          body: trimmed,
          timestamp: Date.now(),
          state: 'sent' as const,
        }
        if (!existing) {
          return [
            {
              memberId,
              messages: [message],
              unreadCount: 0,
              lastActivityAt: message.timestamp,
            },
            ...prev,
          ]
        }
        return prev.map((thread) =>
          thread.memberId === memberId
            ? {
                ...thread,
                messages: [...thread.messages, message],
                lastActivityAt: message.timestamp,
                unreadCount: 0,
              }
            : thread,
        )
      })
    },
    [identity],
  )

  const createRoom = useCallback(
    (input: CreateRoomInput) => {
      const slug = input.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
      const id = `${slug || 'room'}-${Date.now().toString(36)}`
      const maxMembers =
        input.maxMembers && input.maxMembers > 0 ? input.maxMembers : undefined
      const room: Room = {
        id,
        name: input.name.trim(),
        description: input.description.trim(),
        topic: '',
        privacy: input.privacy,
        admission: input.admission,
        memberIds: [identity.id],
        memberCount: 1,
        ownerId: identity.id,
        unreadCount: 0,
        mentionCount: 0,
        lastActivityAt: Date.now(),
        avatarHue: Math.floor(Math.random() * 360),
        maxMembers,
        joined: true,
      }
      setRooms((prev) => [room, ...prev])
      setMessagesByRoom((prev) => ({ ...prev, [id]: [] }))
      setMembersByRoom((prev) => ({
        ...prev,
        [id]: [
          {
            ...MEMBERS.self,
            id: identity.id,
            displayName: identity.displayName,
            shortHandle: identity.shortHandle,
            avatarHue: identity.avatarHue,
          },
        ],
      }))
      setActiveRoomId(id)
      return id
    },
    [identity],
  )

  const updateRoom = useCallback((roomId: string, patch: Partial<Room>) => {
    setRooms((prev) =>
      prev.map((room) => (room.id === roomId ? { ...room, ...patch } : room)),
    )
  }, [])

  const joinRoom = useCallback(
    (discoverId: string) => {
      const discover = discoverRooms.find((room) => room.id === discoverId)
      if (!discover) return null
      const existing = rooms.find((room) => room.id === `joined-${discover.id}`)
      setDiscoverRooms((prev) =>
        prev.map((room) =>
          room.id === discoverId ? { ...room, joined: true } : room,
        ),
      )
      if (existing) {
        setActiveRoomId(existing.id)
        return existing.id
      }
      if (discover.joined) return null
      const id = `joined-${discover.id}`
      const room: Room = {
        id,
        name: discover.name,
        description: discover.description,
        topic: '',
        privacy: discover.privacy,
        admission: discover.admission,
        memberIds: [identity.id],
        memberCount: discover.memberCount + 1,
        ownerId: 'self',
        unreadCount: 0,
        mentionCount: 0,
        lastActivityAt: Date.now(),
        avatarHue: discover.avatarHue,
        joined: true,
      }
      setRooms((prev) => [...prev, room])
      setMessagesByRoom((prev) => ({
        ...prev,
        [id]: [
          {
            id: nextId('join'),
            roomId: id,
            authorId: 'system',
            authorName: 'System',
            authorHue: 0,
            body: `${identity.displayName} joined the room.`,
            timestamp: Date.now(),
            kind: 'join',
            reactions: [],
          },
        ],
      }))
      setMembersByRoom((prev) => ({
        ...prev,
        [id]: [
          {
            ...MEMBERS.self,
            id: identity.id,
            displayName: identity.displayName,
            shortHandle: identity.shortHandle,
            avatarHue: identity.avatarHue,
          },
        ],
      }))
      setActiveRoomId(id)
      return id
    },
    [discoverRooms, identity, rooms],
  )

  const acceptInvitation = useCallback(
    (invitationId: string) => {
      const invitation = invitations.find((item) => item.id === invitationId)
      if (!invitation) return null
      setInvitations((prev) =>
        prev.map((item) =>
          item.id === invitationId ? { ...item, status: 'accepted' } : item,
        ),
      )
      setUi((prev) => ({
        ...prev,
        receiveInvitation:
          prev.receiveInvitation?.id === invitationId ? null : prev.receiveInvitation,
      }))
      const existing = rooms.find((room) => room.id === invitation.roomId)
      if (existing) {
        setActiveRoomId(existing.id)
        return existing.id
      }
      const room: Room = {
        id: invitation.roomId,
        name: invitation.roomName,
        description: `Invited by ${invitation.inviterName}.`,
        topic: '',
        privacy: 'private',
        admission: 'invite_only',
        memberIds: [identity.id],
        memberCount: invitation.memberCount,
        ownerId: 'self',
        unreadCount: 0,
        mentionCount: 0,
        lastActivityAt: Date.now(),
        avatarHue: invitation.inviterHue,
        joined: true,
      }
      setRooms((prev) => [room, ...prev])
      setMessagesByRoom((prev) => ({ ...prev, [room.id]: [] }))
      setMembersByRoom((prev) => ({
        ...prev,
        [room.id]: [
          {
            ...MEMBERS.self,
            id: identity.id,
            displayName: identity.displayName,
            shortHandle: identity.shortHandle,
            avatarHue: identity.avatarHue,
          },
        ],
      }))
      setActiveRoomId(room.id)
      return room.id
    },
    [identity, invitations, rooms],
  )

  const declineInvitation = useCallback((invitationId: string) => {
    setInvitations((prev) =>
      prev.map((item) =>
        item.id === invitationId ? { ...item, status: 'declined' } : item,
      ),
    )
    setUi((prev) => ({
      ...prev,
      receiveInvitation:
        prev.receiveInvitation?.id === invitationId ? null : prev.receiveInvitation,
    }))
  }, [])

  const receiveInvitationCode = useCallback((code: string) => {
    const trimmed = code.trim()
    if (!trimmed) return
    const existing = INITIAL_INVITATIONS.find((item) => item.code === trimmed)
    const invitation: Invitation = existing
      ? cloneState(existing)
      : {
          id: nextId('inv'),
          roomId: nextId('invited-room'),
          roomName: 'Invited Room',
          inviterName: 'A Freenet friend',
          inviterHue: Math.floor(Math.random() * 360),
          memberCount: 0,
          code: trimmed,
          timestamp: Date.now(),
          status: 'pending',
        }
    setUi((prev) => ({ ...prev, receiveInvitation: invitation }))
  }, [])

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
      prev.map((mention) =>
        mention.id === mentionId ? { ...mention, read: true } : mention,
      ),
    )
  }, [])

  const markAllMentionsRead = useCallback(() => {
    setMentions((prev) => prev.map((mention) => ({ ...mention, read: true })))
  }, [])

  const applyIdentityName = useCallback((next: Identity) => {
    setIdentity(next)
    setIdentities((prev) =>
      prev.map((item) => (item.id === next.id ? next : item)),
    )
    setMembersByRoom((prev) => {
      const updated: Record<string, Member[]> = {}
      for (const [roomId, members] of Object.entries(prev)) {
        updated[roomId] = members.map((member) =>
          member.id === next.id
            ? {
                ...member,
                displayName: next.displayName,
                shortHandle: next.shortHandle,
                avatarHue: next.avatarHue,
              }
            : member,
        )
      }
      return updated
    })
    setMessagesByRoom((prev) => {
      const updated: Record<string, Message[]> = {}
      for (const [roomId, messages] of Object.entries(prev)) {
        updated[roomId] = messages.map((message) =>
          message.authorId === next.id
            ? {
                ...message,
                authorId: next.id,
                authorName: next.displayName,
                authorHue: next.avatarHue,
              }
            : message,
        )
      }
      return updated
    })
  }, [])

  const switchIdentity = useCallback(
    (identityId: string) => {
      const next = identities.find((item) => item.id === identityId)
      if (next) applyIdentityName(next)
    },
    [applyIdentityName, identities],
  )

  const createIdentity = useCallback(
    (displayName: string) => {
      const trimmed = displayName.trim() || 'New Identity'
      const next: Identity = {
        id: nextId('identity'),
        displayName: trimmed,
        shortHandle: trimmed
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, ''),
        avatarHue: Math.floor(Math.random() * 360),
      }
      setIdentities((prev) => [...prev, next])
      applyIdentityName(next)
    },
    [applyIdentityName],
  )

  const renameIdentity = useCallback(
    (displayName: string) => {
      const trimmed = displayName.trim()
      if (!trimmed || trimmed === identity.displayName) return
      applyIdentityName({ ...identity, displayName: trimmed })
    },
    [applyIdentityName, identity],
  )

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
      sendDm,
      createRoom,
      updateRoom,
      joinRoom,
      acceptInvitation,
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
      sendDm,
      createRoom,
      updateRoom,
      joinRoom,
      acceptInvitation,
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

export { MOCK_NOW }
export type { AdmissionPolicy, PrivacyMode }
