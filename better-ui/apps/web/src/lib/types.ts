import type { AdmissionPolicy, PrivacyMode, SendState } from '@better-river/client'

export type {
  AdmissionPolicy,
  BridgeArchivedOffer,
  BridgeArchivedState,
  BridgeDmInvite,
  BridgeIdentity,
  BridgeIdentityPreview,
  BridgeMention,
  BridgeRoom,
  BridgeSnapshot,
  BridgeViewedRoom,
  BridgeViewedStatus,
  Identity,
  Member,
  MemberPresence,
  Message,
  MessageKind,
  PrivacyMode,
  ReactionSummary,
  Room,
  SendState,
  SponsorOffer,
  SyncStatus,
} from '@better-river/client'

export type ThemeMode = 'auto' | 'light' | 'dark'
export type MobileView = 'rooms' | 'chat' | 'members'

export interface DmMessage {
  id: string
  senderId: string
  body: string
  timestamp: number
  state?: SendState
  kind?: 'text' | 'invite' | 'invite_sent'
  invite?: import('@better-river/client').BridgeDmInvite | null
  /** Set locally when a skewed sender timestamp was replaced by arrival time. */
  timeClamped?: boolean
}

export interface DmThread {
  roomId: string
  roomName?: string | null
  memberId: string
  messages: DmMessage[]
  unreadCount: number
  lastActivityAt: number
  archived?: boolean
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
  featured?: boolean
  availability?: 'live' | 'unreachable' | 'stale' | 'unknown'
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
  leaveRoomId: string | null
  memberInfoId: string | null
  inviteMemberOpen: boolean
  switchIdentityOpen: boolean
  receiveInvitation: Invitation | null
  actionsMenuRoomId: string | null
  inviteViaDmMemberId: string | null
}

export interface DraftReply {
  id: string
  authorName: string
  preview: string
}

export interface Draft {
  text: string
  replyTo: DraftReply | null
}

export interface CreateRoomInput {
  name: string
  description: string
  privacy: PrivacyMode
  admission: AdmissionPolicy
  maxMembers?: number
  listed?: boolean
}
