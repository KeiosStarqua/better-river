const CLOCK_SKEW_TOLERANCE_MS = 60_000

const firstSeenByMessage = new Map<string, number>()

export interface ClampedMessageTime {
  timestamp: number
  timeClamped: boolean
}

/**
 * A sender's timestamp ahead of when this client first saw the message is
 * untrustworthy (clock skew), so show the arrival time instead.
 */
export function clampMessageTime(
  key: string,
  timestamp: number,
  now = Date.now(),
): ClampedMessageTime {
  const seen = firstSeenByMessage.get(key)
  const firstSeen = seen ?? now
  if (seen === undefined) firstSeenByMessage.set(key, now)
  if (timestamp > firstSeen + CLOCK_SKEW_TOLERANCE_MS) {
    return { timestamp: firstSeen, timeClamped: true }
  }
  return { timestamp, timeClamped: false }
}

export function clampMessageTimes<
  T extends { id: string; timestamp: number; timeClamped?: boolean },
>(scope: string, messages: T[], now = Date.now()): T[] {
  return messages.map((message) => {
    const { timestamp, timeClamped } = clampMessageTime(
      `${scope}:${message.id}`,
      message.timestamp,
      now,
    )
    return { ...message, timestamp, timeClamped }
  })
}
