import {
  ArrowBendUpLeftIcon,
  CopyIcon,
  DotsThreeIcon,
  InfoIcon,
  LinkIcon,
  ProhibitIcon,
  SmileyStickerIcon,
  SpinnerGapIcon,
  UserPlusIcon,
  WarningCircleIcon,
} from '@phosphor-icons/react'
import { cn } from '@better-river/ui/lib/utils'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@better-river/ui/components/dropdown-menu'
import { avatarStyle, formatDateTime, formatTime, initials } from '#/lib/format'
import { useAppStore } from '#/lib/store'
import { useMessageTranslation } from '#/lib/translation'
import type { Member, Message } from '#/lib/types'
import { copyToClipboard } from './clipboard'
import { EmojiPicker } from './emoji-picker'
import { Markdown } from './markdown'
import { MessageTranslationStatus } from './message-translation'
import { messagePreview, type ReplyTarget } from './types'

const toolbarButtonClass =
  'inline-flex size-7 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-surface-hover hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50'

interface MessageItemProps {
  roomId: string
  message: Message
  grouped: boolean
  isSelf: boolean
  members: Member[]
  highlighted: boolean
  onReply: (target: ReplyTarget) => void
  onJumpToMessage: (messageId: string) => void
}

function SystemNotice({ message }: { message: Message }) {
  const Icon =
    message.kind === 'join'
      ? UserPlusIcon
      : message.kind === 'ban'
        ? ProhibitIcon
        : InfoIcon
  return (
    <div
      data-testid={`message-item-${message.id}`}
      className="flex justify-center px-4 py-1.5"
    >
      <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-surface/60 px-2.5 py-1 text-xs text-text-muted">
        <Icon className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="truncate">{message.body}</span>
      </span>
    </div>
  )
}

export function JoinNotice({ messages }: { messages: Message[] }) {
  const names = [...new Set(messages.map((message) => message.authorName))]
  const body =
    names.length === 1
      ? `${names[0]} joined the room`
      : names.length === 2
        ? `${names[0]} and ${names[1]} joined the room`
        : names.length === 3
          ? `${names[0]}, ${names[1]} and ${names[2]} joined the room`
          : `${names[0]}, ${names[1]} and ${names.length - 2} others joined the room`
  return (
    <div
      data-testid={`message-item-${messages[0].id}`}
      className="flex justify-center px-4 py-1.5"
    >
      <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-surface/60 px-2.5 py-1 text-xs text-text-muted">
        <UserPlusIcon className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="truncate">{body}</span>
      </span>
    </div>
  )
}

export function MessageItem(props: MessageItemProps) {
  if (props.message.kind !== 'message') {
    return <SystemNotice message={props.message} />
  }
  return <ChatMessageItem {...props} />
}

function ChatMessageItem({
  roomId,
  message,
  grouped,
  isSelf,
  members,
  highlighted,
  onReply,
  onJumpToMessage,
}: MessageItemProps) {
  const store = useAppStore()
  const translation = useMessageTranslation(message.body, isSelf)
  const displayText =
    translation.enabled && translation.translated && !translation.showOriginal
      ? translation.translated
      : message.body

  const { toggleReaction, retryMessage, updateUi } = store

  const handleCopyText = () => {
    void copyToClipboard(message.body, 'Message copied')
  }

  const handleCopyLink = () => {
    const base = `${window.location.origin}${window.location.pathname}`
    const link = `${base}#/room/${roomId}#${message.id}`
    void copyToClipboard(link, 'Message link copied')
  }

  const handleReply = () => {
    onReply({
      id: message.id,
      authorName: message.authorName,
      preview: messagePreview(message.body),
    })
  }

  return (
    <div
      ref={translation.observe}
      id={message.id}
      data-testid={`message-item-${message.id}`}
      className={cn(
        'group relative flex gap-3 px-3 transition-colors sm:px-4',
        grouped ? 'py-0.5' : 'pt-2 pb-0.5',
        isSelf ? 'bg-row-self hover:bg-row-self-hover' : 'hover:bg-row-hover',
        highlighted && 'ring-2 ring-link/70 ring-inset',
      )}
    >
      {grouped ? (
        <div className="w-9 shrink-0 pt-0.5 text-right">
          <time
            dateTime={new Date(message.timestamp).toISOString()}
            title={formatDateTime(message.timestamp)}
            className="text-[10px] leading-5 text-text-muted opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
          >
            {formatTime(message.timestamp)}
          </time>
        </div>
      ) : (
        <div
          aria-hidden="true"
          className="mt-0.5 flex size-9 shrink-0 select-none items-center justify-center rounded-full text-xs font-bold"
          style={avatarStyle(message.authorHue)}
        >
          {initials(message.authorName)}
        </div>
      )}

      <div className="min-w-0 flex-1">
        {!grouped && (
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-sm font-semibold text-text">{message.authorName}</span>
            <time
              dateTime={new Date(message.timestamp).toISOString()}
              title={formatDateTime(message.timestamp)}
              className="text-[11px] text-text-muted"
            >
              {formatTime(message.timestamp)}
            </time>
          </div>
        )}

        {message.replyTo &&
          (message.replyTo.messageId ? (
            <button
              type="button"
              data-testid={`reply-quote-${message.id}`}
              aria-label={`Jump to message from ${message.replyTo.authorName}`}
              onClick={() => onJumpToMessage(message.replyTo!.messageId!)}
              className="mt-1 mb-1 block w-full rounded-r-md border-l-2 border-link/70 bg-surface/60 py-1 pr-2 pl-2.5 text-left text-xs transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <span className="font-medium text-text-secondary">
                {message.replyTo.authorName}
              </span>
              <p className="truncate text-text-quote">{message.replyTo.preview}</p>
            </button>
          ) : (
            <div className="mt-1 mb-1 rounded-r-md border-l-2 border-link/70 bg-surface/60 py-1 pr-2 pl-2.5 text-xs">
              <span className="font-medium text-text-secondary">
                {message.replyTo.authorName}
              </span>
              <p className="truncate text-text-quote">{message.replyTo.preview}</p>
            </div>
          ))}

        <Markdown
          text={displayText}
          members={members}
          onMentionClick={(memberId) => updateUi({ memberInfoId: memberId })}
        />
        <MessageTranslationStatus
          messageId={message.id}
          translation={translation}
        />

        {message.state === 'sending' && (
          <span className="mt-1 inline-flex items-center gap-1 text-[11px] text-text-muted">
            <SpinnerGapIcon className="size-3 animate-spin" aria-hidden="true" />
            Sending…
          </span>
        )}
        {message.state === 'failed' && (
          <span className="mt-1 inline-flex items-center gap-1 text-[11px] text-danger-text">
            <WarningCircleIcon className="size-3.5" aria-hidden="true" />
            Failed to send
            <button
              type="button"
              onClick={() => retryMessage(roomId, message.id)}
              className="font-medium underline underline-offset-2 hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              Retry
            </button>
          </span>
        )}

        <div className="mt-1 flex flex-wrap items-center gap-1">
          {message.reactions.map((reaction) => (
            <button
              key={reaction.emoji}
              type="button"
              onClick={() => toggleReaction(roomId, message.id, reaction.emoji)}
              aria-pressed={reaction.reactedByMe}
              aria-label={`${reaction.emoji} ${reaction.count} ${reaction.count === 1 ? 'reaction' : 'reactions'}${reaction.reactedByMe ? ', including yours' : ''}`}
              className={cn(
                'inline-flex h-6 items-center gap-1 rounded-full border px-2 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
                reaction.reactedByMe
                  ? 'border-link/40 bg-accent-soft text-link'
                  : 'border-border bg-surface text-text-secondary hover:bg-surface-hover',
              )}
            >
              <span aria-hidden="true">{reaction.emoji}</span>
              <span className="tabular-nums">{reaction.count}</span>
            </button>
          ))}
          <EmojiPicker
            side="top"
            align="start"
            onSelect={(emoji) => toggleReaction(roomId, message.id, emoji)}
            trigger={
              <button
                type="button"
                data-testid={`add-reaction-${message.id}`}
                aria-label="Add reaction"
                className="inline-flex size-6 items-center justify-center rounded-full border border-border text-text-muted transition-colors hover:bg-surface-hover hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <SmileyStickerIcon className="size-3.5" aria-hidden="true" />
              </button>
            }
          />
        </div>
      </div>

      <div
        className={cn(
          'absolute right-3 z-20 flex items-center gap-0.5 rounded-lg border border-border bg-panel p-0.5 opacity-0 shadow-sm transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100',
          grouped ? 'top-0' : 'top-0.5',
        )}
      >
        <EmojiPicker
          side="top"
          align="end"
          onSelect={(emoji) => toggleReaction(roomId, message.id, emoji)}
          trigger={
            <button
              type="button"
              data-testid={`message-react-${message.id}`}
              aria-label="React to message"
              className={toolbarButtonClass}
            >
              <SmileyStickerIcon className="size-4" aria-hidden="true" />
            </button>
          }
        />
        <button
          type="button"
          data-testid={`message-reply-${message.id}`}
          aria-label="Reply"
          onClick={handleReply}
          className={toolbarButtonClass}
        >
          <ArrowBendUpLeftIcon className="size-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          data-testid={`message-copy-${message.id}`}
          aria-label="Copy message text"
          onClick={handleCopyText}
          className={toolbarButtonClass}
        >
          <CopyIcon className="size-4" aria-hidden="true" />
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              data-testid={`message-more-${message.id}`}
              aria-label="More message actions"
              className={toolbarButtonClass}
            >
              <DotsThreeIcon className="size-4" weight="bold" aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem onSelect={handleCopyLink}>
              <LinkIcon aria-hidden="true" />
              Copy message link
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={handleCopyText}>
              <CopyIcon aria-hidden="true" />
              Copy text
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={handleReply}>
              <ArrowBendUpLeftIcon aria-hidden="true" />
              Reply
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )
}
