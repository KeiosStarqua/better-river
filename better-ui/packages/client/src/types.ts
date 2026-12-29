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
  isMember?: boolean
  isCurrent?: boolean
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
    messageId?: string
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
  selfMemberId?: string | null
  selfName?: string | null
  isOwner?: boolean
  identities?: Identity[]
}

export interface BridgeRoom extends Room {
  contractId: string
  messages: Message[]
  members: Member[]
  selfMemberId?: string | null
  selfName?: string | null
  isOwner?: boolean
  identities?: Identity[]
}

export interface BridgeDmMessage {
  id: string
  senderId: string
  body: string
  timestamp: number
}

export interface BridgeDmThread {
  roomId: string
  memberId: string
  messages: BridgeDmMessage[]
  lastActivityAt: number
}

export interface BridgeDiscoverRoom {
  id: string
  ownerKey: string
  name: string
  description: string
  tags: string[]
  featured: boolean
  availability: 'live' | 'unreachable' | 'stale' | 'unknown'
  addedAt: number
  lastVerifiedAt: number | null
  avatarHue: number
  joined: boolean
}

export interface BridgeDiscoverSnapshot {
  state: 'loading' | 'ready' | 'empty' | 'hidden' | 'error'
  rooms: BridgeDiscoverRoom[]
}

export interface BridgeJoinState {
  ownerId: string
  phase: 'solving' | 'submitting'
  tried: number
  expected: number
}

export interface BridgeSnapshot {
  status: SyncStatus
  error: string | null
  loaded: boolean
  currentRoomId: string | null
  self: Identity | null
  rooms: BridgeRoom[]
  dmThreads: BridgeDmThread[]
  discover: BridgeDiscoverSnapshot
  join: BridgeJoinState | null
}
