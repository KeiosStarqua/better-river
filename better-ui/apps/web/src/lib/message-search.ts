import type { Message } from './types'

/** IDs of chat messages whose body contains the query, in chronological order. */
export function findSearchMatches(messages: Message[], query: string): string[] {
  const needle = query.trim().toLocaleLowerCase()
  if (!needle) return []
  return messages
    .filter(
      (message) =>
        message.kind === 'message' &&
        message.body.toLocaleLowerCase().includes(needle),
    )
    .map((message) => message.id)
}
