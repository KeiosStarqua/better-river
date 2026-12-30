import type { Room } from './types'

const PINNED_ROOMS_KEY = 'better-river-pinned-rooms'

export function loadPinnedRoomIds(): Set<string> {
  try {
    const raw = window.localStorage.getItem(PINNED_ROOMS_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : null
    return new Set(
      Array.isArray(parsed)
        ? parsed.filter((id): id is string => typeof id === 'string')
        : [],
    )
  } catch {
    return new Set()
  }
}

export function savePinnedRoomIds(ids: ReadonlySet<string>): void {
  try {
    window.localStorage.setItem(PINNED_ROOMS_KEY, JSON.stringify([...ids]))
  } catch {
    // Sandboxed iframe storage may be unavailable.
  }
}

export function applyPinnedRooms(
  rooms: Room[],
  pinned: ReadonlySet<string>,
): Room[] {
  return rooms
    .map((room) =>
      Boolean(room.pinned) === pinned.has(room.id)
        ? room
        : { ...room, pinned: pinned.has(room.id) },
    )
    .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)))
}
