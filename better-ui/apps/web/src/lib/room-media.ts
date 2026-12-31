import {
  FreenetMediaTransport,
  FreeMedia,
  MediaError,
  MemoryStore,
  WASM_CODE_HASH,
  decodeReference,
  openFreenetWs,
} from '@better-river/media'
import wasm from '@better-river/media/freeimg-media-object.wasm'
import { nodeWebSocketUrl } from '@better-river/client'
import { prepareBrowserImage } from './media-image'

export interface RoomMediaContext {
  conversationId: string
  authorId: string
  epoch: number
}

class PooledMediaTransport {
  private transports: FreenetMediaTransport[]
  private busy: number[]
  private next = 0
  constructor(transports: FreenetMediaTransport[]) {
    this.transports = transports
    this.busy = transports.map(() => 0)
  }
  private async run<T>(fn: (transport: FreenetMediaTransport) => Promise<T>): Promise<T> {
    const n = this.transports.length
    if (n === 1) return fn(this.transports[0])
    let pick = 0
    for (let i = 0; i < n; i++) {
      const idx = (this.next + i) % n
      if (this.busy[idx] < this.busy[pick]) pick = idx
    }
    this.next = (pick + 1) % n
    this.busy[pick]++
    try {
      return await fn(this.transports[pick])
    } finally {
      this.busy[pick]--
    }
  }
  putImmutable(ref: unknown, params: Uint8Array, state: Uint8Array, signal?: AbortSignal) {
    return this.run((t) => t.putImmutable(ref, params, state, signal))
  }
  get(ref: unknown, signal?: AbortSignal) {
    return this.run((t) => t.get(ref, signal))
  }
  capabilities() {
    return this.transports[0].capabilities()
  }
}

function mediaWebSocketUrl(): string {
  // FreeMedia's transport speaks the default node protocol; Better River's
  // bridge uses the native encoding query, which this transport does not need.
  try {
    const url = new URL(nodeWebSocketUrl())
    url.searchParams.delete('encodingProtocol')
    return url.toString()
  } catch {
    return nodeWebSocketUrl()
  }
}

function createTransport(connections: number) {
  const url = mediaWebSocketUrl()
  const transports = Array.from(
    { length: connections },
    () =>
      new FreenetMediaTransport({
        client: null,
        wasm,
        wasmHash: WASM_CODE_HASH,
        connect: () => openFreenetWs(url),
        timeoutMs: 30_000,
      } as never),
  )
  return connections > 1 ? (new PooledMediaTransport(transports) as never) : transports[0]
}

let uploadClient: FreeMedia | null = null
let readClient: FreeMedia | null = null

function makeClient(connections: number): FreeMedia {
  return new FreeMedia({
    transport: createTransport(connections),
    store: new MemoryStore(),
    retryAttempts: 2,
    retryBaseMs: 700,
  })
}

function getUploadClient() {
  uploadClient ??= makeClient(2)
  return uploadClient
}

function getReadClient() {
  readClient ??= makeClient(2)
  return readClient
}

export type ImageUploadStage = 'preparing' | 'publishing'

export interface UploadPrivateRoomImageOptions {
  signal?: AbortSignal
  onStage?: (stage: ImageUploadStage) => void
  /** Fraction of object bytes accepted by the node, 0..1. */
  onProgress?: (fraction: number) => void
}

export async function uploadPrivateRoomImage(
  file: File,
  context: RoomMediaContext,
  { signal, onStage, onProgress }: UploadPrivateRoomImageOptions = {},
): Promise<Record<string, unknown>> {
  onStage?.('preparing')
  const image = await prepareBrowserImage(file)
  if (signal?.aborted) throw new MediaError('CANCELLED', 'Upload cancelled')
  const fm = getUploadClient()
  const job = await fm.prepare(image, { mode: 'private', ...context })
  if (signal?.aborted) throw new MediaError('CANCELLED', 'Upload cancelled')
  onStage?.('publishing')
  const reference = await fm.upload(job.jobId, {
    signal,
    onProgress: (event: { phase?: string; doneBytes?: number; totalBytes?: number }) => {
      if (!onProgress || event?.phase !== 'SHARDS_PUT' || !event.totalBytes) return
      onProgress(Math.min(1, (event.doneBytes ?? 0) / event.totalBytes))
    },
  })
  const desc = decodeReference(reference)
  if (desc.mode !== 'private') throw new Error('Room image upload did not use private mode')
  return reference as Record<string, unknown>
}

export function isRoomMediaCancelled(error: unknown): boolean {
  const code = error instanceof MediaError ? (error as { code?: string }).code : ''
  return code === 'CANCELLED' || (error instanceof Error && error.name === 'AbortError')
}

export async function loadRoomImage(
  reference: Record<string, unknown>,
  context: RoomMediaContext,
  signal?: AbortSignal,
): Promise<{
  bytes: Uint8Array
  mime: string
  width: number | null
  height: number | null
}> {
  const desc = decodeReference(reference)
  if (desc.mode !== 'private') throw new Error('Room images must use private FreeMedia mode')
  const out = await getReadClient().download(reference, { context }, signal)
  return {
    bytes: out.bytes,
    mime: out.manifest.mime,
    width: out.manifest.width ?? null,
    height: out.manifest.height ?? null,
  }
}

export function roomMediaErrorMessage(error: unknown): string {
  const code = error instanceof MediaError ? (error as { code?: string }).code : ''
  const map: Record<string, string> = {
    MANIFEST_UNAVAILABLE: 'Image metadata is unavailable on the network right now.',
    INSUFFICIENT_SHARDS: 'Not enough copies are reachable to recover this image.',
    KEY_UNAVAILABLE: 'The key for this image is unavailable.',
    CORRUPT: 'The image failed integrity verification.',
    CANCELLED: 'Upload cancelled.',
    OFFLINE: 'Cannot reach the local Freenet node.',
    TIMEOUT: 'The Freenet node timed out.',
    UNAUTHENTICATED: 'This image does not belong to this room message.',
    UNSUPPORTED: 'Unsupported image reference.',
    TOO_LARGE: 'Image is too large.',
  }
  return (code && map[code]) || (error instanceof Error ? error.message : String(error))
}
