import { currentBridge, nodeWebSocketUrl, openBridge } from './transport'
import type { BridgeSnapshot } from './types'

export type {
  AdmissionPolicy,
  BridgeDiscoverRoom,
  BridgeDiscoverSnapshot,
  BridgeDmMessage,
  BridgeDmThread,
  BridgeJoinState,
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
  SyncStatus,
} from './types'

let initPromise: Promise<void> | null = null
let listener: ((snapshot: BridgeSnapshot) => void) | null = null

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
          if (snapshot) listener?.(snapshot)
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
}

export const bridgeApi = {
  createRoom: async (input: {
    name: string
    description?: string
    privacy: string
    admission?: string
    maxMembers?: number
    nickname?: string
  }) =>
    (await openBridge()).create_room(
      JSON.stringify({
        name: input.name,
        description: input.description,
        isPrivate: input.privacy === 'private',
        admission: input.admission,
        maxMembers: input.maxMembers,
        nickname: input.nickname,
      }),
    ),
  sendMessage: async (roomId: string, body: string, replyToId?: string) =>
    (await openBridge()).send_message(roomId, body, replyToId ?? null),
  toggleReaction: async (roomId: string, messageId: string, emoji: string) =>
    (await openBridge()).toggle_reaction(roomId, messageId, emoji),
  editMessage: async (roomId: string, messageId: string, text: string) =>
    (await openBridge()).edit_message(roomId, messageId, text),
  deleteMessage: async (roomId: string, messageId: string) =>
    (await openBridge()).delete_message(roomId, messageId),
  setNickname: async (roomId: string, nickname: string) =>
    (await openBridge()).set_nickname(roomId, nickname),
  createInvitation: async (roomId: string) =>
    (await openBridge()).create_invitation(roomId),
  acceptInvitation: async (code: string, nickname: string) =>
    (await openBridge()).accept_invitation(code, nickname),
  leaveRoom: async (roomId: string) => (await openBridge()).leave_room(roomId),
  updateRoomDisplay: async (
    roomId: string,
    name: string,
    description: string,
    admission?: string,
    maxMembers?: number,
    privacy?: string,
  ) =>
    (await openBridge()).update_room_display(
      roomId,
      name,
      description,
      admission ?? null,
      maxMembers ?? null,
      privacy ?? null,
    ),
  sendDm: async (roomId: string, memberId: string, body: string) =>
    (await openBridge()).send_dm(roomId, memberId, body),
  joinPublicRoom: async (ownerId: string, nickname: string, firstMessage: string) =>
    (await openBridge()).join_public_room(ownerId, nickname, firstMessage),
  refreshIdentities: async () => (await openBridge()).refresh_identities(),
  switchIdentity: async (roomId: string, identityId: string) =>
    (await openBridge()).switch_identity(roomId, identityId),
  createIdentity: async (roomId: string, nickname: string) =>
    (await openBridge()).create_identity(roomId, nickname),
  renameIdentity: async (roomId: string, nickname: string) =>
    (await openBridge()).rename_identity(roomId, nickname),
  exportIdentity: async (roomId: string) =>
    (await openBridge()).export_identity(roomId),
  importIdentity: async (token: string) =>
    (await openBridge()).import_identity(token),
}

export async function openDiscover(): Promise<void> {
  ;(await openBridge()).discover_open()
}

export async function closeDiscover(): Promise<void> {
  ;(await openBridge()).discover_close()
}

export async function retryDiscover(): Promise<void> {
  ;(await openBridge()).discover_retry()
}
