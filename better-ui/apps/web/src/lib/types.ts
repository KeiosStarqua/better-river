export type PrivacyMode = 'public' | 'private'
export type AdmissionPolicy = 'invite_only' | 'open' | 'proof_of_work'
export type SyncStatus = 'connected' | 'connecting' | 'disconnected' | 'error'
export type ThemeMode = 'auto' | 'light' | 'dark'
export type MobileView = 'rooms' | 'chat' | 'members'
export type MemberPresence = 'online' | 'away' | 'offline'

export interface Identity {
  id: string
  displayName: string
  shortHandle: string
  avatarHue: number
  isOwner?: boolean
}

export interface Member {
  id: string
  displayName: string
  nickname?: string
  shortHandle: string
  avatarHue: number
  isOwner: boolean
  isSelf: boolean
  isBanned?: boolean
  presence: MemberPresence
  bio?: string
  joinedAt: number
}

export interface ReactionSummary {
  emoji: string
  count: number
  reactedByMe: boolean
}

export type MessageKind = 'message' | 'join' | 'system' | 'ban'
export type SendState = 'sent' | 'sending' | 'failed'

export interface Message {
  id: string
  roomId: string
  authorId: string
  authorName: string
  authorHue: number
  body: string
  timestamp: number
  kind: MessageKind
  reactions: ReactionSummary[]
  replyTo?: {
    authorName: string
    preview: string
  }
  mentions?: string[]
  state?: SendState
}

export interface Room {
  id: string
  name: string
  description: string
  privacy: PrivacyMode
  admission: AdmissionPolicy
  memberIds: string[]
  memberCount: number
  ownerId: string
  unreadCount: number
  mentionCount: number
  lastActivityAt: number
  avatarHue: number
  maxMembers?: number
  pinned?: boolean
  joined: boolean
  topic?: string
}

export interface DmMessage {
  id: string
  senderId: string
  body: string
  timestamp: number
  state?: SendState
}

export interface DmThread {
  memberId: string
  messages: DmMessage[]
  unreadCount: number
  lastActivityAt: number
}

export interface DiscoverRoom {
  id: string
  name: string
  description: string
  category: string
  memberCount: number
  privacy: PrivacyMode
  admission: AdmissionPolicy
  joined: boolean
  tags: string[]
  lastActivityAt: number
  avatarHue: number
}

export interface Invitation {
  id: string
  roomId: string
  roomName: string
  inviterName: string
  inviterHue: number
  memberCount: number
  code: string
  timestamp: number
  status: 'pending' | 'accepted' | 'declined'
}

export interface MentionNotification {
  id: string
  roomId: string
  roomName: string
  authorName: string
  authorHue: number
  preview: string
  messageId: string
  timestamp: number
  read: boolean
}

export interface RoomNotificationPrefs {
  level: 'all' | 'mentions' | 'none'
}

export interface AppUiState {
  createRoomOpen: boolean
  joinWithCodeOpen: boolean
  editRoomId: string | null
  notificationRoomId: string | null
  memberInfoId: string | null
  inviteMemberOpen: boolean
  switchIdentityOpen: boolean
  receiveInvitation: Invitation | null
  actionsMenuRoomId: string | null
}

export interface CreateRoomInput {
  name: string
  description: string
  privacy: PrivacyMode
  admission: AdmissionPolicy
  maxMembers?: number
}
