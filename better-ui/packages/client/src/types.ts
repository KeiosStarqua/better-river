export type PrivacyMode = 'public' | 'private'
export type AdmissionPolicy = 'invite_only' | 'open' | 'proof_of_work'
export type SyncStatus = 'connected' | 'connecting' | 'disconnected' | 'error'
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

export interface BridgeRoom extends Room {
  contractId: string
  messages: Message[]
  members: Member[]
  selfMemberId?: string | null
  selfName?: string | null
  isOwner?: boolean
}

export interface BridgeSnapshot {
  status: SyncStatus
  error: string | null
  loaded: boolean
  currentRoomId: string | null
  self: Identity | null
  rooms: BridgeRoom[]
}
