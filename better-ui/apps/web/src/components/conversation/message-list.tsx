import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useRouterState } from '@tanstack/react-router'
import { toast } from 'sonner'
import { ArrowDownIcon, ChatCircleIcon } from '@phosphor-icons/react'
import { EmptyState } from '@better-river/ui/components/arc/empty-state/empty-state'
import { dayKey } from '#/lib/format'
import { messageIdFromHash } from '#/lib/message-link'
import { useAppStore } from '#/lib/store'
import type { Member, Message } from '#/lib/types'
import { DateSeparator } from './date-separator'
import { JoinNotice, MessageItem } from './message-item'
import type { ReplyTarget } from './types'
import { useStickyScroll } from './use-sticky-scroll'

const GROUP_WINDOW_MS = 5 * 60_000

interface MessageListProps {
  roomId: string
  messages: Message[]
  members: Member[]
  onReply: (target: ReplyTarget) => void
  readOnly?: boolean
}

export function MessageList({ roomId, messages, members, onReply, readOnly }: MessageListProps) {
  const { identity } = useAppStore()
  const routeHash = useRouterState({ select: (state) => state.location.hash })
  const deepLinkId = messageIdFromHash(routeHash)
  const deepLinkTargetId =
    deepLinkId && messages.some((message) => message.id === deepLinkId && message.kind === 'message')
      ? deepLinkId
      : null
  const lastMessage = messages[messages.length - 1]
  const lastFromSelf = lastMessage?.authorId === identity.id
  const { scrollRef, atBottom, handleScroll, scrollToBottom } = useStickyScroll(
    roomId,
    messages.length,
    lastFromSelf,
    deepLinkTargetId,
  )
  const [highlightedId, setHighlightedId] = useState<string | null>(null)
  const highlightTimer = useRef<number | null>(null)
  const highlightedDeepLink = useRef<string | null>(null)

  const jumpToMessage = useCallback((messageId: string) => {
    const target = document.getElementById(messageId)
    if (!target) {
      toast('Quoted message is not in this room anymore')
      return
    }
    target.scrollIntoView({ behavior: 'smooth', block: 'center' })
    setHighlightedId(messageId)
    if (highlightTimer.current !== null) window.clearTimeout(highlightTimer.current)
    highlightTimer.current = window.setTimeout(() => {
      setHighlightedId(null)
      highlightTimer.current = null
    }, 1600)
  }, [])

  useEffect(() => {
    if (!deepLinkTargetId) return
    const key = `${roomId}:${deepLinkTargetId}`
    if (highlightedDeepLink.current === key) return
    highlightedDeepLink.current = key
    setHighlightedId(deepLinkTargetId)
    if (highlightTimer.current !== null) window.clearTimeout(highlightTimer.current)
    highlightTimer.current = window.setTimeout(() => {
      setHighlightedId(null)
      highlightTimer.current = null
    }, 1600)
  }, [roomId, deepLinkTargetId])

  useEffect(
    () => () => {
      if (highlightTimer.current !== null) window.clearTimeout(highlightTimer.current)
    },
    [],
  )

  const rows: ReactNode[] = []
  let prev: Message | undefined
  let prevDay: string | null = null
  let prevGroupKey: string | null = null
  let joins: Message[] = []
  const flushJoins = () => {
    if (joins.length === 0) return
    rows.push(<JoinNotice key={`join-${joins[0].id}`} messages={joins} />)
    joins = []
    prev = undefined
    prevGroupKey = null
  }
  for (const message of messages) {
    const day = dayKey(message.timestamp)
    if (day !== prevDay) {
      flushJoins()
      rows.push(<DateSeparator key={`day-${day}`} timestamp={message.timestamp} />)
      prevDay = day
      prev = undefined
      prevGroupKey = null
    }
    if (message.kind === 'join') {
      joins.push(message)
      continue
    }
    flushJoins()
    const grouped =
      prev !== undefined &&
      prev.kind === 'message' &&
      message.kind === 'message' &&
      prev.authorId === message.authorId &&
      message.timestamp - prev.timestamp <= GROUP_WINDOW_MS
    const groupKey: string = grouped && prevGroupKey ? prevGroupKey : message.id
    rows.push(
      <MessageItem
        key={message.id}
        roomId={roomId}
        message={message}
        grouped={grouped}
        groupKey={groupKey}
        isSelf={message.authorId === identity.id}
        members={members}
        highlighted={highlightedId === message.id}
        onReply={onReply}
        onJumpToMessage={jumpToMessage}
        readOnly={readOnly}
      />,
    )
    prev = message
    prevGroupKey = groupKey
  }
  flushJoins()

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        role="log"
        aria-label="Messages"
        data-conversation-history="true"
        className="min-h-0 flex-1 overflow-y-auto"
      >
        {messages.length === 0 ? (
          <div
            className="flex min-h-full items-center justify-center p-6"
            data-testid="room-empty-state"
          >
            <EmptyState
              icon={<ChatCircleIcon size={24} />}
              title="No messages yet"
              description="Say hello — your message will be the first in this room."
            />
          </div>
        ) : (
          <div className="flex flex-col pb-3">{rows}</div>
        )}
      </div>
      {!atBottom && messages.length > 0 && (
        <button
          type="button"
          onClick={() => scrollToBottom('smooth')}
          data-testid="jump-to-latest"
          className="absolute right-4 bottom-3 z-20 inline-flex items-center gap-1.5 rounded-full border border-border bg-panel px-3 py-1.5 text-xs font-medium text-text shadow-md transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <ArrowDownIcon className="size-3.5" aria-hidden="true" />
          Jump to latest
        </button>
      )}
    </div>
  )
}
