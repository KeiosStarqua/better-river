export const LONG_PRESS_MS = 500
export const LONG_PRESS_MOVE_TOLERANCE_PX = 10

export function canStartLongPress(
  pointerType: string,
  button: number,
  isPrimary: boolean,
): boolean {
  if (!isPrimary) return false
  if (pointerType === 'touch') return true
  return button === 0
}

export function exceedsLongPressSlop(
  origin: { x: number; y: number },
  point: { x: number; y: number },
  tolerance = LONG_PRESS_MOVE_TOLERANCE_PX,
): boolean {
  const dx = point.x - origin.x
  const dy = point.y - origin.y
  return dx * dx + dy * dy > tolerance * tolerance
}
