import { memo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { toast } from 'sonner'
import {
  ArrowBendUpLeftIcon,
  ChatCircleIcon,
  CopyIcon,
  DotsThreeIcon,
  InfoIcon,
  LinkIcon,
  PencilSimpleIcon,
  ProhibitIcon,
  SmileyStickerIcon,
  TrashIcon,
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
import {
  avatarStyle,
  formatMessageDateTime,
  formatMessageTime,
  initials,
} from '#/lib/format'
import type { AppStore } from '#/lib/store'
import {
  IMPERSONATION_WARNING_GLYPH,
  type ImpersonationWarning,
} from '#/lib/confusable'
import { useMessageTranslation } from '#/lib/translation'
import { useLongPress } from '#/lib/use-long-press'
import type { SponsorMode, SponsorPhase } from '#/lib/sponsor'
import type { Member, Message } from '#/lib/types'
import { MemberIdTag } from '#/components/members/member-id-tag'
import { NewcomerMarker } from '#/components/members/newcomer-marker'
import { RoleBadges } from '#/components/members/role-badges'
import { copyToClipboard } from './clipboard'
import { EmojiPicker } from './emoji-picker'
import { LinkPreview } from './link-preview'
import { Markdown } from './markdown'
import { MessageTranslationStatus } from './message-translation'
import { messagePreview, type ReplyTarget } from './types'
import { MobileMessageSheet } from './mobile-message-sheet'

const toolbarButtonClass =
  'inline-flex size-7 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-surface-hover hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50'

export interface MessageActions {
  updateUi: AppStore['updateUi']
  toggleReaction: AppStore['toggleReaction']
  editMessage: AppStore['editMessage']
  deleteMessage: AppStore['deleteMessage']
  retryMessage: AppStore['retryMessage']
  discardFailedMessage: AppStore['discardFailedMessage']
  returnFailedToDraft: AppStore['returnFailedToDraft']
  banMember: AppStore['banMember']
  sponsorNewcomer: AppStore['sponsorNewcomer']
  selectDm: AppStore['selectDm']
  setMobileView: AppStore['setMobileView']
}

interface MessageItemProps {
  roomId: string
  message: Message
  grouped: boolean
  groupKey: string
  isSelf: boolean
  identityId: string
  members: Member[]
  author?: Member
  authorWarning: ImpersonationWarning | null
  canModerate: boolean
  sponsorMode: SponsorMode
  sponsorPhase: SponsorPhase | null
  actions: MessageActions
  highlighted: boolean
  searchMatch?: boolean
  onReply: (target: ReplyTarget) => void
  onJumpToMessage: (messageId: string) => void
  readOnly?: boolean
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

export const MessageItem = memo(function MessageItem(props: MessageItemProps) {
  if (props.message.kind !== 'message') {
    return <SystemNotice message={props.message} />
  }
  return <ChatMessageItem {...props} />
})

function ChatMessageItem({
  roomId,
  message,
  grouped,
  groupKey,
  isSelf,
  identityId,
  members,
  author,
  authorWarning: authorWarningProp,
  canModerate,
  sponsorMode,
  sponsorPhase,
  actions,
  highlighted,
  searchMatch = false,
  onReply,
  onJumpToMessage,
  readOnly = false,
}: MessageItemProps) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(message.body)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [avatarOpen, setAvatarOpen] = useState(false)
  const [reactOpen, setReactOpen] = useState(false)
  const translation = useMessageTranslation(message.body, isSelf)
  const displayText =
    translation.enabled && translation.translated && !translation.showOriginal
      ? translation.translated
      : message.body
  const authorWarning = !isSelf ? authorWarningProp : null
  const canBanNewcomer =
    !readOnly && !isSelf && Boolean(author?.isNewcomer) && canModerate
  const isPending = message.state === 'sending' || message.state === 'failed'

  const {
    toggleReaction,
    editMessage,
    retryMessage,
    discardFailedMessage,
    returnFailedToDraft,
    deleteMessage,
    banMember,
    sponsorNewcomer,
    selectDm,
    setMobileView,
    updateUi,
  } = actions

  const longPress = useLongPress({
    disabled: readOnly || editing || isPending,
    onLongPress: () => {
      if (window.innerWidth < 768) setSheetOpen(true)
      else setMenuOpen(true)
    },
  })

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

  const handleDelete = () => {
    if (!window.confirm('Delete this message?')) return
    void deleteMessage(roomId, message.id).then((ok) => {
      if (ok) toast.success('Message deleted')
    })
  }

  const handleBanNewcomer = () => {
    if (!author) return
    void banMember(author.id).then((ok) => {
      if (ok) toast.success(`Banned ${author.displayName}`)
    })
  }

  const startEdit = () => {
    setDraft(message.body)
    setEditing(true)
  }

  const saveEdit = async () => {
    const text = draft.trim()
    if (!text) return
    const ok = await editMessage(roomId, message.id, text)
    if (ok) setEditing(false)
  }

  return (
    <div
      ref={translation.observe}
      id={message.id}
      data-testid={`message-item-${message.id}`}
      data-message-row="true"
      {...longPress}
      aria-busy={message.state === 'sending' || undefined}
      data-copy-author={message.authorName}
      data-copy-time={formatMessageTime(message.timestamp, message.timeClamped)}
      data-copy-group={groupKey}
      data-copy-text={message.body}
      data-copy-quote-author={message.replyTo?.authorName}
      data-copy-quote-text={message.replyTo?.preview}
      onClick={(event) => {
        if (readOnly || editing || isPending) return
        if (typeof window === 'undefined' || window.innerWidth >= 768) return
        const target = event.target as HTMLElement
        if (
          target.closest(
            'a, button, input, textarea, select, label, [role="button"], [data-row-actions="exclude"]',
          )
        ) {
          return
        }
        const selection = window.getSelection()
        if (selection && !selection.isCollapsed) return
        setSheetOpen(true)
      }}
      className={cn(
        'group relative flex touch-manipulation gap-3 px-3 transition-colors [-webkit-touch-callout:none] sm:px-4',
        grouped ? 'py-0.5' : 'pt-2 pb-0.5',
        isSelf ? 'bg-row-self hover:bg-row-self-hover' : 'hover:bg-row-hover',
        searchMatch && 'bg-accent-soft/60 hover:bg-accent-soft',
        highlighted && 'ring-2 ring-link/70 ring-inset',
      )}
    >
      {grouped ? (
        <div className="w-9 shrink-0 pt-0.5 text-right">
          <time
            dateTime={new Date(message.timestamp).toISOString()}
            title={formatMessageDateTime(message.timestamp, message.timeClamped)}
            className="text-[11px] leading-5 text-text-muted opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
          >
            {formatMessageTime(message.timestamp, message.timeClamped)}
          </time>
        </div>
      ) : author ? (
        avatarOpen ? (
          <DropdownMenu
            open
            onOpenChange={(next) => {
              if (!next) setAvatarOpen(false)
            }}
          >
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                data-testid={`message-avatar-${message.id}`}
                aria-label={`Actions for ${message.authorName}`}
                aria-haspopup="menu"
                aria-expanded
                className="mt-0.5 flex size-9 shrink-0 cursor-pointer select-none items-center justify-center rounded-full text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                style={avatarStyle(message.authorHue)}
              >
                {initials(message.authorName)}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-44">
              <DropdownMenuItem
                data-testid={`message-avatar-profile-${message.id}`}
                onSelect={() => updateUi({ memberInfoId: author.id })}
              >
                <InfoIcon className="size-4" aria-hidden="true" />
                View profile
              </DropdownMenuItem>
              {!isSelf && !author.isBanned && author.id !== identityId ? (
                <DropdownMenuItem asChild>
                  <Link
                    to="/dm/$memberId"
                    params={{ memberId: author.id }}
                    data-testid={`message-avatar-message-${message.id}`}
                    onClick={() => {
                      selectDm(author.id)
                      setMobileView('chat')
                    }}
                  >
                    <ChatCircleIcon className="size-4" aria-hidden="true" />
                    Message
                  </Link>
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <button
            type="button"
            onClick={() => setAvatarOpen(true)}
            data-testid={`message-avatar-${message.id}`}
            aria-label={`Actions for ${message.authorName}`}
            aria-haspopup="menu"
            aria-expanded={false}
            className="mt-0.5 flex size-9 shrink-0 cursor-pointer select-none items-center justify-center rounded-full text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            style={avatarStyle(message.authorHue)}
          >
            {initials(message.authorName)}
          </button>
        )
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
            {author?.nameTag ? (
              <MemberIdTag
                testId="message-author-id-tag"
                name={message.authorName}
                tag={author.nameTag}
              />
            ) : null}
            <RoleBadges
              isOwner={author?.isOwner}
              isDeputy={author?.isDeputy}
              ownerTestId="message-owner-badge"
              deputyTestId="message-deputy-badge"
            />
            {author && (author.isNewcomer || sponsorPhase) ? (
              <NewcomerMarker
                testId="message-newcomer-badge"
                name={message.authorName}
                mode={sponsorMode}
                phase={sponsorPhase}
                onSponsor={() => void sponsorNewcomer(author.id)}
              />
            ) : null}
            {authorWarning ? (
              <span
                role="img"
                title={authorWarning.tooltip}
                aria-label={authorWarning.tooltip}
                data-testid="message-author-impersonation-warning"
                className="text-xs text-warning-text"
              >
                {IMPERSONATION_WARNING_GLYPH}
              </span>
            ) : null}
            <time
              dateTime={new Date(message.timestamp).toISOString()}
              title={formatMessageDateTime(message.timestamp, message.timeClamped)}
              className="text-[12px] text-text-muted"
            >
              {formatMessageTime(message.timestamp, message.timeClamped)}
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

        {editing ? (
          <div className="mt-1 flex flex-col gap-2">
            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              rows={Math.min(6, Math.max(2, draft.split('\n').length))}
              data-testid="message-edit-input"
              className="w-full resize-y rounded-lg border border-border bg-panel px-2.5 py-1.5 text-sm text-text outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            />
            <div className="flex gap-2">
              <button
                type="button"
                data-testid="message-edit-save"
                onClick={() => void saveEdit()}
                className="rounded-lg bg-primary px-3 py-1 text-xs font-medium text-primary-foreground"
              >
                Save
              </button>
              <button
                type="button"
                data-testid="message-edit-cancel"
                onClick={() => setEditing(false)}
                className="rounded-lg border border-border px-3 py-1 text-xs text-text"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <>
            <div
              data-copy-body="true"
              className={cn(message.state === 'sending' && 'opacity-75')}
            >
              <Markdown
                text={displayText}
                members={members}
                onMentionClick={(memberId) => updateUi({ memberInfoId: memberId })}
                mediaContext={{ roomId, authorId: message.authorId }}
              />
            </div>
            <LinkPreview text={message.body} />
          </>
        )}
        <MessageTranslationStatus
          messageId={message.id}
          translation={translation}
        />

        {message.state === 'sending' && (
          <span
            role="status"
            data-testid={`message-sending-${message.id}`}
            className="mt-1 inline-flex items-center gap-1 text-[12px] text-text-muted"
          >
            <SpinnerGapIcon className="size-3 animate-spin" aria-hidden="true" />
            Sending…
          </span>
        )}
        {message.state === 'failed' && (
          <span
            data-testid={`message-failed-${message.id}`}
            className="mt-1 inline-flex flex-wrap items-center gap-1 text-[12px] text-danger-text"
          >
            <WarningCircleIcon className="size-3.5" aria-hidden="true" />
            <span title={message.error ?? undefined}>
              Failed to send{message.error ? `: ${message.error}` : ''}
            </span>
            <button
              type="button"
              data-testid={`message-retry-${message.id}`}
              onClick={() => void retryMessage(roomId, message.id)}
              className="font-medium underline underline-offset-2 hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              Retry
            </button>
            <button
              type="button"
              data-testid={`message-edit-draft-${message.id}`}
              onClick={() => void returnFailedToDraft(roomId, message.id)}
              className="font-medium underline underline-offset-2 hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              Edit as draft
            </button>
            <button
              type="button"
              data-testid={`message-discard-${message.id}`}
              onClick={() => void discardFailedMessage(roomId, message.id)}
              className="font-medium underline underline-offset-2 hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              Discard
            </button>
          </span>
        )}

        {!isPending && message.reactions.length > 0 && (
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {message.reactions.map((reaction) => (
              <button
                key={reaction.emoji}
                type="button"
                data-testid={`reaction-chip-${message.id}-${reaction.emoji}`}
                onClick={() => {
                  if (!readOnly) toggleReaction(roomId, message.id, reaction.emoji)
                }}
                aria-pressed={reaction.reactedByMe}
                aria-label={`${reaction.emoji} ${reaction.count} ${reaction.count === 1 ? 'reaction' : 'reactions'}${reaction.reactedByMe ? ', including yours' : ''}`}
                className={cn(
                  'inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[13px] leading-none transition-[transform,background-color,border-color,color] duration-150 ease-out active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 motion-reduce:transform-none motion-reduce:transition-colors',
                  reaction.reactedByMe
                    ? 'border-link/40 bg-accent-soft text-link'
                    : 'border-border bg-surface text-text-secondary hover:border-border hover:bg-surface-hover hover:text-text',
                )}
              >
                <span aria-hidden="true" className="text-[15px] leading-none">
                  {reaction.emoji}
                </span>
                <span className="font-medium tabular-nums">{reaction.count}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {!readOnly && !isPending ? (
        <button
          type="button"
          data-testid="mobile-message-actions-entry"
          aria-label="Message options"
          onClick={() => setSheetOpen(true)}
          className="sr-only md:hidden"
        >
          Message options
        </button>
      ) : null}
      {sheetOpen && !readOnly && !isPending ? (
        <MobileMessageSheet
          message={message}
          isSelf={isSelf}
          canBanNewcomer={canBanNewcomer}
          onClose={() => setSheetOpen(false)}
          onReply={() => handleReply()}
          onCopyText={handleCopyText}
          onCopyLink={handleCopyLink}
          onEdit={startEdit}
          onDelete={handleDelete}
          onBanNewcomer={handleBanNewcomer}
          onReact={(emoji) => toggleReaction(roomId, message.id, emoji)}
        />
      ) : null}
      <div
        className={cn(
          'absolute right-3 z-20 hidden items-center gap-0.5 rounded-lg border border-border bg-panel p-0.5 opacity-0 shadow-sm transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100 md:flex',
          grouped ? 'top-0' : 'top-0.5',
          (readOnly || isPending) && 'hidden',
        )}
      >
        {reactOpen ? (
          <EmojiPicker
            open
            onOpenChange={setReactOpen}
            side="top"
            align="end"
            selected={message.reactions
              .filter((reaction) => reaction.reactedByMe)
              .map((reaction) => reaction.emoji)}
            onSelect={(emoji) => toggleReaction(roomId, message.id, emoji)}
            trigger={
              <button
                type="button"
                data-testid={`message-react-${message.id}`}
                aria-label="React to message"
                aria-haspopup="dialog"
                aria-expanded
                className={toolbarButtonClass}
              >
                <SmileyStickerIcon className="size-4" aria-hidden="true" />
              </button>
            }
          />
        ) : (
          <button
            type="button"
            onClick={() => setReactOpen(true)}
            data-testid={`message-react-${message.id}`}
            aria-label="React to message"
            aria-haspopup="dialog"
            aria-expanded={false}
            className={toolbarButtonClass}
          >
            <SmileyStickerIcon className="size-4" aria-hidden="true" />
          </button>
        )}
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
        {menuOpen ? (
        <DropdownMenu open onOpenChange={(next) => setMenuOpen(next)}>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              data-testid={`message-more-${message.id}`}
              aria-label="More message actions"
              aria-haspopup="menu"
              aria-expanded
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
            {isSelf && !readOnly ? (
              <>
                <DropdownMenuItem onSelect={startEdit} data-testid={`message-edit-${message.id}`}>
                  <PencilSimpleIcon aria-hidden="true" />
                  Edit
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={handleDelete} data-testid={`message-delete-${message.id}`}>
                  <TrashIcon aria-hidden="true" />
                  Delete
                </DropdownMenuItem>
              </>
            ) : null}
            {canBanNewcomer ? (
              <DropdownMenuItem onSelect={handleBanNewcomer}>
                <ProhibitIcon aria-hidden="true" />
                Ban newcomer
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
        ) : (
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            data-testid={`message-more-${message.id}`}
            aria-label="More message actions"
            aria-haspopup="menu"
            aria-expanded={false}
            className={toolbarButtonClass}
          >
            <DotsThreeIcon className="size-4" weight="bold" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  )
}
