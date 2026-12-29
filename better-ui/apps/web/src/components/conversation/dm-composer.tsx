import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { PaperPlaneRightIcon, SmileyIcon } from '@phosphor-icons/react'
import { useAppStore } from '#/lib/store'
import { EmojiPicker } from './emoji-picker'

interface DmComposerProps {
  memberId: string
  memberName: string
}

export function DmComposer({ memberId, memberName }: DmComposerProps) {
  const { sendDm } = useAppStore()
  const [body, setBody] = useState('')
  const composingRef = useRef(false)
  const pendingCaretRef = useRef<number | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    setBody('')
  }, [memberId])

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

  const insertEmoji = (emoji: string) => {
    const ta = textareaRef.current
    const start = ta?.selectionStart ?? body.length
    const end = ta?.selectionEnd ?? body.length
    pendingCaretRef.current = start + emoji.length
    setBody(body.slice(0, start) + emoji + body.slice(end))
  }

  const send = () => {
    const trimmed = body.trim()
    if (!trimmed) return
    sendDm(memberId, trimmed)
    setBody('')
    requestAnimationFrame(() => textareaRef.current?.focus())
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    send()
  }

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing || composingRef.current) return
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      send()
    }
  }

  const canSend = body.trim().length > 0

  return (
    <form onSubmit={handleSubmit}>
      <div className="flex items-end gap-1 rounded-2xl border border-border bg-panel px-1.5 py-1 transition-colors focus-within:border-border-hover focus-within:ring-2 focus-within:ring-ring/25">
        <EmojiPicker
          side="top"
          align="start"
          onSelect={insertEmoji}
          trigger={
            <button
              type="button"
              data-testid="dm-emoji-button"
              aria-label="Add emoji"
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-xl text-text-muted transition-colors hover:bg-surface-hover hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <SmileyIcon className="size-[18px]" aria-hidden="true" />
            </button>
          }
        />
        <textarea
          ref={textareaRef}
          data-testid="dm-input"
          value={body}
          rows={1}
          placeholder={`Message ${memberName}`}
          aria-label={`Message ${memberName}`}
          onChange={(event) => setBody(event.target.value)}
          onKeyDown={handleKeyDown}
          onCompositionStart={() => {
            composingRef.current = true
          }}
          onCompositionEnd={() => {
            composingRef.current = false
          }}
          className="max-h-40 min-h-9 flex-1 resize-none bg-transparent px-1 py-1.5 text-sm leading-relaxed text-text outline-none placeholder:text-text-muted"
        />
        <button
          type="submit"
          data-testid="dm-send-button"
          disabled={!canSend}
          aria-label="Send message"
          className="inline-flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground transition-colors hover:bg-primary/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40"
        >
          <PaperPlaneRightIcon className="size-4" weight="fill" aria-hidden="true" />
        </button>
      </div>
      <p className="mt-1.5 hidden px-1 text-[11px] text-text-muted sm:block">
        Enter to send · Shift+Enter for newline
      </p>
    </form>
  )
}
