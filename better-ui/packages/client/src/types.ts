export type PrivacyMode = 'public' | 'private'
export type AdmissionPolicy = 'invite_only' | 'open'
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

export type SponsorOffer =
  | { kind: 'not_a_sponsor' }
  | { kind: 'nearly_full'; held: number; max: number }
  | { kind: 'sponsor'; newcomers: string[] }

export interface Member {
  id: string
  displayName: string
  nickname?: string
  shortHandle: string
  avatarHue: number
  isOwner: boolean
  isSelf: boolean
  isBanned?: boolean
  isDeputy?: boolean
  isNewcomer?: boolean
  /** Short member-ID prefix shown when another current member shares this name. */
  nameTag?: string | null
  invitedById?: string | null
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
  error?: string | null
  /** Set locally when a skewed sender timestamp was replaced by arrival time. */
  timeClamped?: boolean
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
  listed?: boolean
  pinned?: boolean
  joined: boolean
  topic?: string
  selfMemberId?: string | null
  selfName?: string | null
  isOwner?: boolean
  sponsorOffer?: SponsorOffer
  identities?: Identity[]
}

export interface BridgeIdentity {
  id: string
  displayName: string
  shortHandle: string
  avatarHue: number
  isCurrent: boolean
  isMember: boolean
  isOwner: boolean
}

export interface BridgeIdentityPreview {
  roomId: string
  roomName: string | null
  identityId: string
  displayName: string
}

export interface BridgeRoom extends Room {
  contractId: string
  messages: Message[]
  members: Member[]
  identities: BridgeIdentity[]
  selfMemberId?: string | null
  selfName?: string | null
  isOwner?: boolean
  readOnly?: boolean
}

export interface BridgeDmInvite {
  roomId?: string | null
  roomName?: string | null
  code?: string | null
  personalMessage?: string | null
  sent?: boolean
}

export interface BridgeDmMessage {
  id: string
  senderId: string
  body: string
  timestamp: number
  kind?: 'text' | 'invite' | 'invite_sent'
  invite?: BridgeDmInvite | null
}

export interface BridgeDmThread {
  roomId: string
  roomName?: string | null
  memberId: string
  messages: BridgeDmMessage[]
  lastActivityAt: number
  unreadCount?: number
  archived?: boolean
}

export interface BridgeArchivedOffer {
  roomId: string
  roomName: string
  identityId: string
  oldName: string
  currentName?: string | null
}

export interface BridgeArchivedState {
  status: 'idle' | 'looking' | 'found' | 'nothing' | 'failed'
  error: string | null
  offers: BridgeArchivedOffer[]
}

export type BridgeViewedStatus =
  | 'resolving'
  | 'handle_not_found'
  | 'handle_transport_error'
  | 'loading'
  | 'not_found'
  | 'invite_only'
  | 'invalid'
  | 'public'

export interface BridgeViewedRoom {
  status: BridgeViewedStatus
  ownerId?: string | null
  handle?: string | null
  error?: string | null
  room?: BridgeRoom | null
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

export interface BridgeMention {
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
  mentions: BridgeMention[]
  discover: BridgeDiscoverSnapshot
  join: BridgeJoinState | null
  viewedRoom?: BridgeViewedRoom | null
  archivedRooms?: BridgeArchivedState
}
