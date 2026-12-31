import { stripRoomImageMarkers } from '#/lib/room-media-token'

export interface ReplyTarget {
  id: string
  authorName: string
  preview: string
}

export function messagePreview(body: string, max = 100): string {
  const flat = stripRoomImageMarkers(body).replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}
