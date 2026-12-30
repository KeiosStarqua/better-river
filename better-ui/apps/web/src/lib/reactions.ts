import type { Message, ReactionSummary } from './types'

function compareEmoji(a: string, b: string): number {
  const left = Array.from(a, (char) => char.codePointAt(0)!)
  const right = Array.from(b, (char) => char.codePointAt(0)!)
  const length = Math.min(left.length, right.length)
  for (let i = 0; i < length; i += 1) {
    if (left[i] !== right[i]) return left[i] - right[i]
  }
  return left.length - right.length
}

/** Mirrors the bridge's toggle: add/remove the current member's reaction. */
export function toggleReactionSummary(
  reactions: ReactionSummary[],
  emoji: string,
): ReactionSummary[] {
  const existing = reactions.find((reaction) => reaction.emoji === emoji)
  if (!existing) {
    return [...reactions, { emoji, count: 1, reactedByMe: true }].sort((a, b) =>
      compareEmoji(a.emoji, b.emoji),
    )
  }
  if (!existing.reactedByMe) {
    return reactions.map((reaction) =>
      reaction.emoji === emoji
        ? { ...reaction, count: reaction.count + 1, reactedByMe: true }
        : reaction,
    )
  }
  if (existing.count <= 1) {
    return reactions.filter((reaction) => reaction.emoji !== emoji)
  }
  return reactions.map((reaction) =>
    reaction.emoji === emoji
      ? { ...reaction, count: reaction.count - 1, reactedByMe: false }
      : reaction,
  )
}

export function applyOptimisticReaction(
  messagesByRoom: Record<string, Message[]>,
  roomId: string,
  messageId: string,
  emoji: string,
): Record<string, Message[]> {
  const messages = messagesByRoom[roomId]
  if (!messages) return messagesByRoom
  let changed = false
  const nextMessages = messages.map((message) => {
    if (message.id !== messageId) return message
    changed = true
    return {
      ...message,
      reactions: toggleReactionSummary(message.reactions, emoji),
    }
  })
  if (!changed) return messagesByRoom
  return { ...messagesByRoom, [roomId]: nextMessages }
}

function sameReactions(a: ReactionSummary[], b: ReactionSummary[]): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i += 1) {
    if (
      a[i].emoji !== b[i].emoji ||
      a[i].count !== b[i].count ||
      a[i].reactedByMe !== b[i].reactedByMe
    ) {
      return false
    }
  }
  return true
}

function sameMessage(a: Message, b: Message): boolean {
  if (a === b) return true
  if (
    a.id !== b.id ||
    a.roomId !== b.roomId ||
    a.authorId !== b.authorId ||
    a.authorName !== b.authorName ||
    a.authorHue !== b.authorHue ||
    a.body !== b.body ||
    a.timestamp !== b.timestamp ||
    (a.timeClamped ?? false) !== (b.timeClamped ?? false) ||
    a.kind !== b.kind ||
    a.state !== b.state ||
    (a.error ?? null) !== (b.error ?? null) ||
    !sameReactions(a.reactions, b.reactions)
  ) {
    return false
  }
  const aReply = a.replyTo
  const bReply = b.replyTo
  if (
    Boolean(aReply) !== Boolean(bReply) ||
    (aReply &&
      bReply &&
      (aReply.messageId !== bReply.messageId ||
        aReply.authorName !== bReply.authorName ||
        aReply.preview !== bReply.preview))
  ) {
    return false
  }
  const aMentions = a.mentions ?? []
  const bMentions = b.mentions ?? []
  if (
    aMentions.length !== bMentions.length ||
    aMentions.some((mention, index) => mention !== bMentions[index])
  ) {
    return false
  }
  return true
}

/** Reuses unchanged message objects/arrays so memoized rows skip re-rendering. */
export function stabilizeMessages(
  prev: Message[] | undefined,
  next: Message[],
): Message[] {
  if (!prev) return next
  const previous = new Map(prev.map((message) => [message.id, message]))
  let changed = prev.length !== next.length
  const out = next.map((message, index) => {
    const old = previous.get(message.id)
    if (old && sameMessage(old, message)) {
      if (prev[index] !== old) changed = true
      return old
    }
    changed = true
    return message
  })
  return changed ? out : prev
}

export function reconcileMessagesByRoom(
  prev: Record<string, Message[]>,
  next: Record<string, Message[]>,
): Record<string, Message[]> {
  const prevKeys = Object.keys(prev)
  const nextKeys = Object.keys(next)
  const sameRooms =
    prevKeys.length === nextKeys.length &&
    nextKeys.every((key) => key in prev)
  if (!sameRooms) {
    const out: Record<string, Message[]> = {}
    for (const key of nextKeys) out[key] = stabilizeMessages(prev[key], next[key])
    return out
  }
  let changed = false
  const out: Record<string, Message[]> = {}
  for (const key of nextKeys) {
    const stable = stabilizeMessages(prev[key], next[key])
    out[key] = stable
    if (stable !== prev[key]) changed = true
  }
  return changed ? out : prev
}
