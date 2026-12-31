import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import {
  ArrowBendUpLeftIcon,
  ImageSquareIcon,
  PaperPlaneRightIcon,
  SmileyIcon,
  SpinnerGapIcon,
  XIcon,
} from '@phosphor-icons/react'
import { toast } from 'sonner'
import { cn } from '@better-river/ui/lib/utils'
import { MemberIdTag } from '#/components/members/member-id-tag'
import { avatarStyle, initials } from '#/lib/format'
import { draftKey, useAppStore } from '#/lib/store'
import { useDraft } from '#/lib/drafts'
import { roomMediaErrorMessage, uploadPrivateRoomImage } from '#/lib/room-media'
import { encodeRoomImageMarker } from '#/lib/room-media-token'
import type { Member } from '#/lib/types'
import { EmojiPicker } from './emoji-picker'

interface MentionTrigger {
  start: number
  query: string
}

function findMentionTrigger(text: string, caret: number): MentionTrigger | null {
  const before = text.slice(0, caret)
  const at = before.lastIndexOf('@')
  if (at < 0) return null
  if (at > 0 && !/[\s([{"']/.test(before[at - 1] ?? '')) return null
  const query = before.slice(at + 1)
  if (query.length > 32) return null
  if (query.includes('\n') || query.includes('@')) return null
  if (!/^[A-Za-z0-9 ._-]*$/.test(query)) return null
  return { start: at, query }
}

interface MessageInputProps {
  roomId: string
  members: Member[]
  placeholder?: string
}

export function MessageInput({
  roomId,
  members,
  placeholder = 'Message',
}: MessageInputProps) {
  const { identity, setDraftText, clearDraft, setDraftReply, sendMessage } = useAppStore()
  const draft = useDraft(draftKey(roomId, identity.id))
  const body = draft.text
  const replyTo = draft.replyTo
  const setBody = (next: string) => setDraftText(roomId, next)
  const onCancelReply = () => setDraftReply(roomId, null)
  const [mention, setMention] = useState<MentionTrigger | null>(null)
  const [mentionIndex, setMentionIndex] = useState(0)
  const dismissedRef = useRef(false)
  const pendingCaretRef = useRef<number | null>(null)
  const composingRef = useRef(false)
  const sendingRef = useRef(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const imageInputRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)

  useEffect(() => {
    setMention(null)
    setMentionIndex(0)
    dismissedRef.current = false
  }, [roomId, identity.id])

  useEffect(() => {
    const ta = textareaRef.current
    if (!ta) return
    if (pendingCaretRef.current !== null) {
      const pos = pendingCaretRef.current
      pendingCaretRef.current = null
      ta.focus()
      ta.setSelectionRange(pos, pos)
    }
    ta.style.height = 'auto'
    const nextHeight = Math.min(ta.scrollHeight, 160)
    ta.style.height = `${nextHeight}px`
    ta.style.overflowY = ta.scrollHeight > 160 ? 'auto' : 'hidden'
  }, [body])

  useEffect(() => {
    if (!replyTo) return
    const ta = textareaRef.current
    if (!ta) return
    ta.focus()
    ta.setSelectionRange(ta.value.length, ta.value.length)
  }, [replyTo])

  const mentionCandidates = useMemo(() => {
    if (!mention) return []
    const query = mention.query.trim().toLowerCase()
    return members
      .filter((member) => member.id !== identity.id)
      .filter((member) => {
        if (!query) return true
        return (
          member.displayName.toLowerCase().includes(query) ||
          member.shortHandle.toLowerCase().includes(query) ||
          (member.nickname?.toLowerCase().includes(query) ?? false)
        )
      })
      .slice(0, 6)
  }, [mention, members, identity.id])

  const selectedIndex =
    mentionCandidates.length > 0 ? Math.min(mentionIndex, mentionCandidates.length - 1) : 0

  const syncMention = (el: HTMLTextAreaElement) => {
    if (dismissedRef.current) return
    const next = findMentionTrigger(el.value, el.selectionStart ?? el.value.length)
    setMention((prev) =>
      prev?.start === next?.start && prev?.query === next?.query ? prev : next,
    )
  }

  const insertMention = (member: Member) => {
    const ta = textareaRef.current
    if (!ta || !mention) return
    const caret = ta.selectionEnd ?? body.length
    const inserted = `@${member.displayName} `
    const next = body.slice(0, mention.start) + inserted + body.slice(caret)
    pendingCaretRef.current = mention.start + inserted.length
    setBody(next)
    setMention(null)
    setMentionIndex(0)
    dismissedRef.current = false
  }

  const insertEmoji = (emoji: string) => {
    const ta = textareaRef.current
    const start = ta?.selectionStart ?? body.length
    const end = ta?.selectionEnd ?? body.length
    pendingCaretRef.current = start + emoji.length
    setBody(body.slice(0, start) + emoji + body.slice(end))
  }

  const send = () => {
    const sentText = body
    const trimmed = sentText.trim()
    if (!trimmed || sendingRef.current) return
    sendingRef.current = true
    void sendMessage(roomId, trimmed, replyTo?.id).then((id) => {
      sendingRef.current = false
      if (!id) return
      clearDraft(roomId, sentText)
      setMention(null)
      setMentionIndex(0)
      onCancelReply?.()
      requestAnimationFrame(() => textareaRef.current?.focus())
    })
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    send()
  }

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing || composingRef.current) return
    if (mention) {
      if (event.key === 'Escape') {
        event.preventDefault()
        dismissedRef.current = true
        setMention(null)
        return
      }
      if (mentionCandidates.length > 0) {
        if (event.key === 'ArrowDown') {
          event.preventDefault()
          setMentionIndex((index) => (index + 1) % mentionCandidates.length)
          return
        }
        if (event.key === 'ArrowUp') {
          event.preventDefault()
          setMentionIndex(
            (index) => (index - 1 + mentionCandidates.length) % mentionCandidates.length,
          )
          return
        }
        if (event.key === 'Enter' || event.key === 'Tab') {
          event.preventDefault()
          const chosen = mentionCandidates[selectedIndex]
          if (chosen) insertMention(chosen)
          return
        }
      }
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      send()
    }
  }

  const uploadImage = async (file: File) => {
    if (uploading) return
    setUploading(true)
    try {
      const reference = await uploadPrivateRoomImage(file, {
        conversationId: roomId,
        authorId: identity.id,
        epoch: 0,
      })
      const marker = encodeRoomImageMarker(reference)
      const id = await sendMessage(roomId, marker, replyTo?.id)
      if (!id) return
      onCancelReply?.()
      requestAnimationFrame(() => textareaRef.current?.focus())
    } catch (err) {
      toast.error(`Could not upload image: ${roomMediaErrorMessage(err)}`)
    } finally {
      setUploading(false)
    }
  }

  const canSend = body.trim().length > 0

  return (
    <div className="shrink-0 border-t border-border bg-panel px-3 py-3 sm:px-4">
      <form onSubmit={handleSubmit}>
        {replyTo && (
          <div
            data-testid="reply-preview"
            className="mb-2 flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2"
          >
            <ArrowBendUpLeftIcon
              className="size-3.5 shrink-0 text-text-muted"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1 text-xs">
              <span className="font-medium text-text">
                Replying to {replyTo.authorName}
              </span>
              <p className="truncate text-text-muted">{replyTo.preview}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                onCancelReply?.()
                textareaRef.current?.focus()
              }}
              data-testid="cancel-reply-button"
              aria-label="Cancel reply"
              className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-hover hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <XIcon className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="relative flex items-end gap-1 rounded-2xl border border-border bg-panel px-1.5 py-1 transition-colors focus-within:border-border-hover focus-within:ring-2 focus-within:ring-ring/25">
          {mention && mentionCandidates.length > 0 && (
            <div
              data-testid="mention-popup"
              role="listbox"
              aria-label="Mention suggestions"
              className="absolute bottom-full left-0 z-30 mb-2 w-72 max-w-[calc(100%-0.5rem)] overflow-hidden rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-md"
            >
              {mentionCandidates.map((member, index) => {
                const duplicateName =
                  !member.nameTag &&
                  mentionCandidates.some(
                    (other) =>
                      other.id !== member.id &&
                      other.displayName.toLowerCase() === member.displayName.toLowerCase(),
                  )
                return (
                  <button
                    key={member.id}
                    type="button"
                    role="option"
                    aria-selected={index === selectedIndex}
                    data-testid="mention-suggestion"
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setMentionIndex(index)}
                    onClick={() => insertMention(member)}
                    className={cn(
                      'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors',
                      index === selectedIndex ? 'bg-surface-hover text-text' : 'text-text-secondary',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className="flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold"
                      style={avatarStyle(member.avatarHue)}
                    >
                      {initials(member.displayName)}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-medium">
                      {member.displayName}
                    </span>
                    {member.nameTag ? (
                      <MemberIdTag
                        testId="mention-option-id-tag"
                        name={member.displayName}
                        tag={member.nameTag}
                      />
                    ) : duplicateName ? (
                      <span
                        className="shrink-0 truncate font-mono text-[12px] text-text-muted"
                        title="Member ID (shown because another member shares this name)"
                      >
                        {member.id}
                      </span>
                    ) : (
                      <span className="shrink-0 truncate text-xs text-text-muted">
                        @{member.shortHandle}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          )}

          <input
            ref={imageInputRef}
            data-testid="composer-image-input"
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) void uploadImage(file)
            }}
          />
          <button
            type="button"
            data-testid="composer-image-button"
            aria-label="Attach private image"
            title="Attach image (private to this room)"
            disabled={uploading}
            onClick={() => imageInputRef.current?.click()}
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-xl text-text-muted transition-colors hover:bg-surface-hover hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40"
          >
            {uploading ? (
              <SpinnerGapIcon className="size-[18px] animate-spin" aria-hidden="true" />
            ) : (
              <ImageSquareIcon className="size-[18px]" aria-hidden="true" />
            )}
          </button>

          <EmojiPicker
            side="top"
            align="start"
            onSelect={insertEmoji}
            trigger={
              <button
                type="button"
                data-testid="composer-emoji-button"
                aria-label="Add emoji"
                className="inline-flex size-8 shrink-0 items-center justify-center rounded-xl text-text-muted transition-colors hover:bg-surface-hover hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <SmileyIcon className="size-[18px]" aria-hidden="true" />
              </button>
            }
          />

          <textarea
            ref={textareaRef}
            data-testid="message-input"
            value={body}
            rows={1}
            placeholder={placeholder}
            aria-label={placeholder}
            onChange={(event) => {
              const value = event.target.value
              const caret = event.target.selectionStart ?? value.length
              dismissedRef.current = false
              setBody(value)
              setMentionIndex(0)
              setMention(findMentionTrigger(value, caret))
            }}
            onClick={(event) => syncMention(event.currentTarget)}
            onKeyUp={(event) => {
              if (event.key !== 'Enter' && event.key !== 'Escape') {
                syncMention(event.currentTarget)
              }
            }}
            onKeyDown={handleKeyDown}
            onCompositionStart={() => {
              composingRef.current = true
            }}
            onCompositionEnd={(event) => {
              composingRef.current = false
              syncMention(event.currentTarget)
            }}
            className="max-h-40 min-h-9 flex-1 resize-none bg-transparent px-1 py-1.5 text-sm leading-6 text-text outline-none placeholder:text-text-muted"
          />

          <button
            type="submit"
            data-testid="send-message-button"
            disabled={!canSend}
            aria-label="Send message"
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground transition-colors hover:bg-primary/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40"
          >
            <PaperPlaneRightIcon className="size-4" weight="fill" aria-hidden="true" />
          </button>
        </div>

        {uploading ? (
          <p
            role="status"
            data-testid="composer-image-uploading"
            className="mt-1.5 px-1 text-[12px] text-text-muted"
          >
            Encrypting and publishing private image…
          </p>
        ) : (
          <p className="mt-1.5 hidden px-1 text-[12px] text-text-muted sm:block">
            Enter to send · Shift+Enter for newline
          </p>
        )}
      </form>
    </div>
  )
}
