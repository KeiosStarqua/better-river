import { createConnectionGate } from './connection-gate'
import { currentBridge, nodeWebSocketUrl, openBridge } from './transport'

export { nodeWebSocketUrl } from './transport'
import type { BridgeSnapshot } from './types'

export type {
  AdmissionPolicy,
  BridgeArchivedOffer,
  BridgeArchivedState,
  BridgeDiscoverRoom,
  BridgeDiscoverSnapshot,
  BridgeDmInvite,
  BridgeViewedRoom,
  BridgeViewedStatus,
  BridgeDmMessage,
  BridgeDmThread,
  BridgeIdentity,
  BridgeIdentityPreview,
  BridgeJoinState,
  BridgeMention,
  BridgeRoom,
  BridgeSnapshot,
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
} from './types'

let initPromise: Promise<void> | null = null
let listener: ((snapshot: BridgeSnapshot) => void) | null = null
const connection = createConnectionGate()

// Every node-backed bridge call goes through this: pages never need their own
// "wait until connected" guard on direct load/reload or reconnect.
async function connectedBridge() {
  await connection.whenConnected()
  return openBridge()
}

export function readSnapshot(): BridgeSnapshot | null {
  const bridge = currentBridge()
  if (!bridge) return null
  try {
    return JSON.parse(bridge.snapshot()) as BridgeSnapshot
  } catch {
    return null
  }
}

export function initFreenet(
  onChange: (snapshot: BridgeSnapshot) => void,
): Promise<void> {
  listener = onChange
  if (!initPromise) {
    initPromise = openBridge()
      .then((bridge) => {
        bridge.on_state_change(() => {
          const snapshot = readSnapshot()
          if (snapshot) {
            connection.setConnected(snapshot.status === 'connected')
            listener?.(snapshot)
          }
        })
      })
      .catch((error) => {
        initPromise = null
        throw error
      })
  }
  return initPromise
}

export async function connectToNode(): Promise<void> {
  const bridge = await openBridge()
  await bridge.connect(nodeWebSocketUrl(), null)
  const snapshot = readSnapshot()
  connection.setConnected(snapshot?.status === 'connected')
}

export const bridgeApi = {
  createRoom: async (input: {
    name: string
    description?: string
    privacy: string
    admission?: string
    maxMembers?: number
    nickname?: string
    listed?: boolean
  }) =>
    (await connectedBridge()).create_room(
      JSON.stringify({
        name: input.name,
        description: input.description,
        isPrivate: input.privacy === 'private',
        admission: input.admission,
        maxMembers: input.maxMembers,
        nickname: input.nickname,
        listed: input.listed,
      }),
    ),
  sendMessage: async (roomId: string, body: string, replyToId?: string) =>
    (await connectedBridge()).send_message(roomId, body, replyToId ?? null),
  retryMessage: async (roomId: string, messageId: string) =>
    (await connectedBridge()).retry_message(roomId, messageId),
  discardOutboxMessage: async (roomId: string, messageId: string) =>
    (await openBridge()).discard_outbox_message(roomId, messageId),
  resolveRoomInput: async (raw: string) =>
    (await connectedBridge()).resolve_room_input(raw),
  toggleReaction: async (roomId: string, messageId: string, emoji: string) =>
    (await connectedBridge()).toggle_reaction(roomId, messageId, emoji),
  editMessage: async (roomId: string, messageId: string, text: string) =>
    (await connectedBridge()).edit_message(roomId, messageId, text),
  deleteMessage: async (roomId: string, messageId: string) =>
    (await connectedBridge()).delete_message(roomId, messageId),
  setNickname: async (roomId: string, nickname: string) =>
    (await connectedBridge()).set_nickname(roomId, nickname),
  createInvitation: async (roomId: string) =>
    (await connectedBridge()).create_invitation(roomId),
  acceptInvitation: async (code: string, nickname: string) =>
    (await connectedBridge()).accept_invitation(code, nickname),
  leaveRoom: async (roomId: string) => (await connectedBridge()).leave_room(roomId),
  updateRoomDisplay: async (
    roomId: string,
    name: string,
    description: string,
    admission?: string,
    maxMembers?: number,
    privacy?: string,
    listed?: boolean,
  ) =>
    (await connectedBridge()).update_room_display(
      roomId,
      name,
      description,
      admission ?? null,
      maxMembers ?? null,
      privacy ?? null,
      listed ?? null,
    ),
  sendDm: async (roomId: string, memberId: string, body: string) =>
    (await connectedBridge()).send_dm(roomId, memberId, body),
  sendDmInvite: async (
    roomId: string,
    memberId: string,
    targetRoomId: string,
    personalMessage?: string,
  ) =>
    (await connectedBridge()).send_dm_invite(
      roomId,
      memberId,
      targetRoomId,
      personalMessage ?? null,
    ),
  markDmRead: async (roomId: string, memberId: string) =>
    (await connectedBridge()).mark_dm_read(roomId, memberId),
  archiveDmThread: async (roomId: string, memberId: string) =>
    (await connectedBridge()).archive_dm_thread(roomId, memberId),
  unarchiveDmThread: async (roomId: string, memberId: string) =>
    (await connectedBridge()).unarchive_dm_thread(roomId, memberId),
  updateRoomTopic: async (roomId: string, topic: string) =>
    (await connectedBridge()).update_room_topic(roomId, topic),
  updateRoomPinned: async (roomId: string, pinned: boolean) =>
    (await connectedBridge()).update_room_pinned(roomId, pinned),
  updateRoomOrder: async (roomIds: string[]) =>
    (await connectedBridge()).update_room_order(roomIds),
  openPublicRoom: async (raw: string) =>
    JSON.parse(await (await connectedBridge()).open_public_room(raw)) as {
      joined: boolean
      roomId?: string
    },
  closePublicRoom: async () => (await openBridge()).close_public_room(),
  retryPublicRoom: async () =>
    JSON.parse(await (await connectedBridge()).retry_public_room()) as {
      joined: boolean
      roomId?: string
    },
  shortLinkForRoom: async (roomId: string) =>
    (await connectedBridge()).short_link_for_room(roomId),
  publicRoomLink: async (roomId: string) =>
    (await openBridge()).public_room_link(roomId),
  lookOlderRooms: async () => (await connectedBridge()).look_older_rooms(),
  dismissOlderIdentity: async (roomId: string, identityId: string) =>
    (await openBridge()).dismiss_older_identity(roomId, identityId),
  joinPublicRoom: async (ownerId: string, nickname: string, firstMessage: string) =>
    (await connectedBridge()).join_public_room(ownerId, nickname, firstMessage),
  switchIdentity: async (roomId: string, identityId: string) =>
    (await connectedBridge()).switch_identity(roomId, identityId),
  createIdentity: async (roomId: string, nickname?: string) =>
    JSON.parse(
      await (await connectedBridge()).create_identity(roomId, nickname ?? null),
    ) as { id: string; name: string },
  inviteIdentity: async (roomId: string, identityId: string) =>
    (await connectedBridge()).invite_identity(roomId, identityId),
  renameIdentity: async (roomId: string, nickname: string) =>
    (await connectedBridge()).rename_identity(roomId, nickname),
  exportIdentity: async (roomId: string) =>
    (await openBridge()).export_identity(roomId),
  previewIdentityToken: async (token: string) =>
    JSON.parse(
      await (await openBridge()).preview_identity_token(token),
    ) as import('./types').BridgeIdentityPreview,
  importIdentity: async (token: string) =>
    (await connectedBridge()).import_identity(token),
  markRoomRead: async (roomId: string) =>
    (await connectedBridge()).mark_room_read(roomId),
  markMentionRead: async (mentionId: string) =>
    (await connectedBridge()).mark_mention_read(mentionId),
  markAllMentionsRead: async () =>
    (await connectedBridge()).mark_all_mentions_read(),
  banMember: async (roomId: string, memberId: string) =>
    (await connectedBridge()).ban_member(roomId, memberId),
  setDeputy: async (roomId: string, memberId: string, add: boolean) =>
    (await connectedBridge()).set_deputy(roomId, memberId, add),
  sponsorNewcomer: async (roomId: string, memberId: string) =>
    (await connectedBridge()).sponsor_newcomer(roomId, memberId),
}

export async function openDiscover(): Promise<void> {
  ;(await connectedBridge()).discover_open()
}

export async function closeDiscover(): Promise<void> {
  ;(await openBridge()).discover_close()
}

export async function retryDiscover(): Promise<void> {
  ;(await connectedBridge()).discover_retry()
}
