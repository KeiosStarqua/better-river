import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import { toast } from 'sonner'
import { ArrowDownIcon, ChatCircleIcon, SpinnerGapIcon } from '@phosphor-icons/react'
import { EmptyState } from '@better-river/ui/components/arc/empty-state/empty-state'
import { impersonationWarnings } from '#/lib/confusable'
import { dayKey } from '#/lib/format'
import { messageIdFromHash } from '#/lib/message-link'
import { sponsorContext, sponsorModeFor } from '#/lib/sponsor'
import { useAppStore } from '#/lib/store'
import type { Member, Message } from '#/lib/types'
import { DateSeparator } from './date-separator'
import { JoinNotice, MessageItem } from './message-item'
import type { ReplyTarget } from './types'
import { useStickyScroll } from './use-sticky-scroll'

const GROUP_WINDOW_MS = 5 * 60_000
// Render the latest messages first, then auto-load older pages in the
// background so switching rooms never blocks a frame on a long history.
const INITIAL_RENDER_MESSAGES = 50
const LOAD_OLDER_BATCH = 50
const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect

interface MessageListProps {
  roomId: string
  messages: Message[]
  members: Member[]
  onReply: (target: ReplyTarget) => void
  readOnly?: boolean
  searchMatchIds?: ReadonlySet<string> | null
  activeSearchId?: string | null
}

export function MessageList({
  roomId,
  messages,
  members,
  onReply,
  readOnly,
  searchMatchIds,
  activeSearchId,
}: MessageListProps) {
  const {
    identity,
    rooms,
    sponsorings,
    sponsorNewcomer,
    updateUi,
    toggleReaction,
    editMessage,
    deleteMessage,
    retryMessage,
    discardFailedMessage,
    returnFailedToDraft,
    banMember,
    selectDm,
    setMobileView,
  } = useAppStore()
  const identityId = identity.id
  const actions = useMemo(
    () => ({
      updateUi,
      toggleReaction,
      editMessage,
      deleteMessage,
      retryMessage,
      discardFailedMessage,
      returnFailedToDraft,
      banMember,
      sponsorNewcomer,
      selectDm,
      setMobileView,
    }),
    [
      updateUi,
      toggleReaction,
      editMessage,
      deleteMessage,
      retryMessage,
      discardFailedMessage,
      returnFailedToDraft,
      banMember,
      sponsorNewcomer,
      selectDm,
      setMobileView,
    ],
  )
  const sponsorCtx = useMemo(
    () =>
      sponsorContext(rooms.find((room) => room.id === roomId)?.sponsorOffer),
    [rooms, roomId],
  )
  const sponsorPhases = sponsorings[roomId]
  const memberById = useMemo(
    () => new Map(members.map((member) => [member.id, member])),
    [members],
  )
  const warnings = useMemo(() => impersonationWarnings(members), [members])
  const canModerate = Boolean(
    identity.isOwner || memberById.get(identityId)?.isDeputy,
  )

  const navigate = useNavigate()
  const routeHash = useRouterState({ select: (state) => state.location.hash })
  const deepLinkId = messageIdFromHash(routeHash)
  const deepLinkTargetId =
    deepLinkId && messages.some((message) => message.id === deepLinkId && message.kind === 'message')
      ? deepLinkId
      : null
  const lastMessage = messages[messages.length - 1]
  const lastFromSelf = lastMessage?.authorId === identityId
  const { scrollRef, bottomRef, atBottom, handleScroll, scrollToBottom } = useStickyScroll(
    roomId,
    messages.length,
    lastFromSelf,
    lastMessage?.id ?? null,
    deepLinkTargetId,
  )
  const [highlightedId, setHighlightedId] = useState<string | null>(null)
  const [hiddenCount, setHiddenCount] = useState(() =>
    deepLinkTargetId ? 0 : Math.max(0, messages.length - INITIAL_RENDER_MESSAGES),
  )
  const [renderedRoomId, setRenderedRoomId] = useState(roomId)
  // Switching rooms reuses this component; reset paging so no messages stay hidden.
  if (renderedRoomId !== roomId) {
    setRenderedRoomId(roomId)
    setHiddenCount(
      deepLinkTargetId ? 0 : Math.max(0, messages.length - INITIAL_RENDER_MESSAGES),
    )
  }
  const highlightTimer = useRef<number | null>(null)
  const highlightedDeepLink = useRef<string | null>(null)
  const pendingJumpRef = useRef<string | null>(null)
  const prependHeightRef = useRef<number | null>(null)
  const hiddenCountRef = useRef(hiddenCount)
  hiddenCountRef.current = hiddenCount

  const startHighlight = useCallback((messageId: string) => {
    const target = document.getElementById(messageId)
    if (!target) return false
    target.scrollIntoView({ behavior: 'smooth', block: 'center' })
    setHighlightedId(messageId)
    if (highlightTimer.current !== null) window.clearTimeout(highlightTimer.current)
    highlightTimer.current = window.setTimeout(() => {
      setHighlightedId(null)
      highlightTimer.current = null
    }, 1600)
    return true
  }, [])

  const jumpToMessage = useCallback(
    (messageId: string) => {
      if (startHighlight(messageId)) return
      if (hiddenCountRef.current > 0) {
        pendingJumpRef.current = messageId
        prependHeightRef.current = null
        setHiddenCount(0)
        return
      }
      toast('Quoted message is not in this room anymore')
    },
    [startHighlight],
  )

  useEffect(() => {
    if (!activeSearchId) return
    jumpToMessage(activeSearchId)
  }, [activeSearchId, jumpToMessage])

  useEffect(() => {
    const onJump = (event: Event) => {
      const detail = (
        event as CustomEvent<{ roomId?: string; messageId?: string }>
      ).detail
      if (detail?.roomId !== roomId || !detail.messageId) return
      jumpToMessage(detail.messageId)
    }
    window.addEventListener('better-river:jump-message', onJump)
    return () => window.removeEventListener('better-river:jump-message', onJump)
  }, [roomId, jumpToMessage])

  useEffect(() => {
    if (!deepLinkTargetId) return
    const key = `${roomId}:${deepLinkTargetId}`
    if (highlightedDeepLink.current === key) return
    highlightedDeepLink.current = key
    setHiddenCount(0)
    setHighlightedId(deepLinkTargetId)
    if (highlightTimer.current !== null) window.clearTimeout(highlightTimer.current)
    highlightTimer.current = window.setTimeout(() => {
      setHighlightedId(null)
      highlightTimer.current = null
    }, 1600)
  }, [roomId, deepLinkTargetId])

  const loadOlder = useCallback(() => {
    const el = scrollRef.current
    prependHeightRef.current = el ? el.scrollHeight : null
    setHiddenCount((count) => Math.max(0, count - LOAD_OLDER_BATCH))
  }, [scrollRef])

  useEffect(() => {
    if (hiddenCount <= 0) return
    let cancelled = false
    const reveal = () => {
      if (cancelled) return
      loadOlder()
    }
    let cancel: () => void
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(reveal, { timeout: 120 })
      cancel = () => window.cancelIdleCallback(id)
    } else {
      const id = window.setTimeout(reveal, 16)
      cancel = () => window.clearTimeout(id)
    }
    return () => {
      cancelled = true
      cancel()
    }
  }, [hiddenCount, loadOlder])

  const onScroll = useCallback(() => {
    handleScroll()
    const el = scrollRef.current
    if (!el || hiddenCountRef.current <= 0 || el.scrollTop > 200) return
    loadOlder()
  }, [handleScroll, loadOlder, scrollRef])

  useIsoLayoutEffect(() => {
    const previousHeight = prependHeightRef.current
    prependHeightRef.current = null
    const el = scrollRef.current
    if (!el || previousHeight === null || pendingJumpRef.current) return
    if (atBottom) {
      el.scrollTop = el.scrollHeight
    } else {
      // Keep the messages the reader is looking at in place when older rows prepend.
      const delta = el.scrollHeight - previousHeight
      if (delta > 0) el.scrollTop += delta
    }
  }, [hiddenCount, atBottom, scrollRef])

  useEffect(() => {
    if (hiddenCount !== 0) return
    const pending = pendingJumpRef.current
    if (!pending) return
    pendingJumpRef.current = null
    startHighlight(pending)
  }, [hiddenCount, startHighlight])

  useEffect(
    () => () => {
      if (highlightTimer.current !== null) window.clearTimeout(highlightTimer.current)
    },
    [],
  )

  const hiddenCountClamped = Math.min(hiddenCount, messages.length)
  const visibleMessages =
    hiddenCountClamped > 0 ? messages.slice(hiddenCountClamped) : messages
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
  for (const message of visibleMessages) {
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
        isSelf={message.authorId === identityId}
        identityId={identityId}
        members={members}
        author={memberById.get(message.authorId)}
        authorWarning={warnings.get(message.authorId) ?? null}
        canModerate={canModerate}
        sponsorMode={sponsorModeFor(sponsorCtx, message.authorId)}
        sponsorPhase={sponsorPhases?.[message.authorId]?.phase ?? null}
        actions={actions}
        highlighted={
          highlightedId === message.id || activeSearchId === message.id
        }
        searchMatch={searchMatchIds?.has(message.id) ?? false}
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
        onScroll={onScroll}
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
          <div className="flex min-h-full flex-col justify-end pb-3">
            {hiddenCountClamped > 0 && (
              <div
                role="status"
                aria-label="Loading older messages"
                data-testid="loading-older-messages"
                className="flex justify-center px-4 pb-2 pt-1"
              >
                <SpinnerGapIcon
                  className="size-4 text-text-muted motion-safe:animate-spin"
                  aria-hidden="true"
                />
              </div>
            )}
            {rows}
            <div ref={bottomRef} aria-hidden="true" className="h-px w-full shrink-0" />
          </div>
        )}
      </div>
      {!atBottom && messages.length > 0 && (
        <button
          type="button"
          onClick={() => {
            scrollToBottom('smooth')
            if (deepLinkId) {
              void navigate({
                to: '/room/$roomId',
                params: { roomId },
                hash: '',
                replace: true,
              })
            }
          }}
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
