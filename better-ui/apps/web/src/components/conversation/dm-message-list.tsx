import { useState, type ReactNode } from 'react'
import {
  ArrowDownIcon,
  CopyIcon,
  LockIcon,
  SpinnerGapIcon,
  WarningCircleIcon,
} from '@phosphor-icons/react'
import { cn } from '@better-river/ui/lib/utils'
import { EmptyState } from '@better-river/ui/components/arc/empty-state/empty-state'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@better-river/ui/components/dropdown-menu'
import {
  dayKey,
  formatMessageDateTime,
  formatMessageTime,
} from '#/lib/format'
import { useMessageTranslation } from '#/lib/translation'
import { useLongPress } from '#/lib/use-long-press'
import type { DmMessage, Member } from '#/lib/types'
import { copyToClipboard } from './clipboard'
import { DmInviteCard } from './dm-invite-card'
import { DateSeparator } from './date-separator'
import { MessageTranslationStatus } from './message-translation'
import { useStickyScroll } from './use-sticky-scroll'

const GROUP_WINDOW_MS = 5 * 60_000

interface DmMessageListProps {
  member: Member
  messages: DmMessage[]
  identityId: string
}

function DmMessageRow({
  message,
  isSelf,
  grouped,
  senderLabel,
}: {
  message: DmMessage
  isSelf: boolean
  grouped: boolean
  senderLabel: string
}) {
  const translation = useMessageTranslation(message.body, isSelf)
  const [menuOpen, setMenuOpen] = useState(false)
  const isInvite = message.kind === 'invite' || message.kind === 'invite_sent'
  const longPress = useLongPress({
    disabled: isInvite,
    onLongPress: () => setMenuOpen(true),
  })
  const displayText =
    translation.enabled && translation.translated && !translation.showOriginal
      ? translation.translated
      : message.body

  if (isInvite) {
    return (
      <div
        data-testid={`dm-message-${message.id}`}
        data-dm-self={isSelf ? 'true' : 'false'}
        className={cn(
          'flex flex-col px-4',
          isSelf ? 'items-end' : 'items-start',
          grouped ? 'mt-0.5' : 'mt-2.5',
        )}
      >
        {!grouped ? (
          <span className="mb-0.5 px-1 text-[12px] font-medium text-text-muted">
            {senderLabel}
          </span>
        ) : null}
        <DmInviteCard message={message} isSelf={isSelf} />
        <div
          className={cn(
            'mt-1 flex items-center gap-1.5 text-[11px] text-text-muted',
            isSelf ? 'justify-end' : 'justify-start',
          )}
        >
          <time
            dateTime={new Date(message.timestamp).toISOString()}
            title={formatMessageDateTime(message.timestamp, message.timeClamped)}
          >
            {formatMessageTime(message.timestamp, message.timeClamped)}
          </time>
        </div>
      </div>
    )
  }

  return (
    <div
      ref={translation.observe}
      data-testid={`dm-message-${message.id}`}
      data-dm-self={isSelf ? 'true' : 'false'}
      {...longPress}
      className={cn(
        'relative flex flex-col px-4 [-webkit-touch-callout:none]',
        isSelf ? 'items-end' : 'items-start',
        grouped ? 'mt-0.5' : 'mt-2.5',
      )}
    >
      {!grouped ? (
        <span className="mb-0.5 px-1 text-[12px] font-medium text-text-muted">
          {senderLabel}
        </span>
      ) : null}
      <div
        className={cn(
          'max-w-[78%] rounded-2xl border px-3.5 py-2 text-sm leading-[22px] break-words',
          isSelf
            ? 'rounded-br-md border-transparent bg-bubble-self text-bubble-self-text'
            : 'rounded-bl-md border-border bg-surface text-text',
        )}
      >
        <p className="whitespace-pre-wrap">{displayText}</p>
        <MessageTranslationStatus
          messageId={message.id}
          translation={translation}
          testIdPrefix="dm"
        />
      </div>
      <div
        className={cn(
          'mt-1 flex items-center gap-1.5 text-[11px] text-text-muted',
          isSelf ? 'justify-end' : 'justify-start',
        )}
      >
        {message.state === 'sending' && (
          <span className="inline-flex items-center gap-1">
            <SpinnerGapIcon className="size-3 animate-spin" aria-hidden="true" />
            Sending…
          </span>
        )}
        {message.state === 'failed' && (
          <span className="inline-flex items-center gap-1 text-danger-text">
            <WarningCircleIcon className="size-3" aria-hidden="true" />
            Not delivered
          </span>
        )}
        <time
          dateTime={new Date(message.timestamp).toISOString()}
          title={formatMessageDateTime(message.timestamp, message.timeClamped)}
        >
          {formatMessageTime(message.timestamp, message.timeClamped)}
        </time>
      </div>
      {menuOpen ? (
        <DropdownMenu open onOpenChange={setMenuOpen}>
          <DropdownMenuTrigger asChild>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute left-1/2 top-1/2 size-px"
            />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="center" className="w-44">
            <DropdownMenuItem
              data-testid={`dm-message-copy-${message.id}`}
              onSelect={() => void copyToClipboard(message.body, 'Message copied')}
            >
              <CopyIcon className="size-4" aria-hidden="true" />
              Copy text
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </div>
  )
}

export function DmMessageList({ member, messages, identityId }: DmMessageListProps) {
  const lastMessage = messages[messages.length - 1]
  const lastFromSelf = lastMessage?.senderId === identityId
  const { scrollRef, bottomRef, atBottom, handleScroll, scrollToBottom } = useStickyScroll(
    member.id,
    messages.length,
    lastFromSelf,
    lastMessage?.id ?? null,
  )

  const rows: ReactNode[] = []
  let prev: DmMessage | undefined
  let prevDay: string | null = null
  for (const message of messages) {
    const day = dayKey(message.timestamp)
    if (day !== prevDay) {
      rows.push(<DateSeparator key={`day-${day}`} timestamp={message.timestamp} />)
      prevDay = day
      prev = undefined
    }
    const isSelf = message.senderId === identityId
    const grouped =
      prev !== undefined &&
      prev.senderId === message.senderId &&
      message.timestamp - prev.timestamp <= GROUP_WINDOW_MS
    rows.push(
      <DmMessageRow
        key={message.id}
        message={message}
        isSelf={isSelf}
        grouped={grouped}
        senderLabel={isSelf ? 'You' : member.displayName}
      />,
    )
    prev = message
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        role="log"
        aria-label="Direct messages"
        className="min-h-0 flex-1 overflow-y-auto"
      >
        {messages.length === 0 ? (
          <div
            className="flex min-h-full items-center justify-center p-6"
            data-testid="dm-empty-state"
          >
            <div className="w-full max-w-sm rounded-2xl border border-border bg-surface/40 p-2">
              <EmptyState
                icon={<LockIcon size={24} />}
                title={`Start a private conversation with ${member.displayName}`}
                description="Send a message to begin. Only the two of you can read it."
              />
            </div>
          </div>
        ) : (
          <div className="flex flex-col pb-3">
            {rows}
            <div ref={bottomRef} aria-hidden="true" className="h-px w-full shrink-0" />
          </div>
        )}
      </div>
      {!atBottom && messages.length > 0 && (
        <button
          type="button"
          onClick={() => scrollToBottom('smooth')}
          data-testid="dm-jump-to-latest"
          className="absolute right-4 bottom-3 z-20 inline-flex items-center gap-1.5 rounded-full border border-border bg-panel px-3 py-1.5 text-xs font-medium text-text shadow-md transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <ArrowDownIcon className="size-3.5" aria-hidden="true" />
          Jump to latest
        </button>
      )}
    </div>
  )
}
