import type { Room } from './types'

export function applyPinnedRooms(rooms: Room[]): Room[] {
  return [...rooms].sort(
    (a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)),
  )
}
