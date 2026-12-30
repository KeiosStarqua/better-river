import { useEffect, useRef, useState } from 'react'
import {
  ArrowBendUpLeftIcon,
  CopyIcon,
  LinkIcon,
  PencilSimpleIcon,
  ProhibitIcon,
  TrashIcon,
} from '@phosphor-icons/react'
import { cn } from '@better-river/ui/lib/utils'
import type { Message } from '#/lib/types'
import { COMMON_EMOJIS } from './emoji-picker'

interface MobileMessageSheetProps {
  message: Message
  isSelf: boolean
  canBanNewcomer: boolean
  onClose: () => void
  onReply: () => void
  onCopyText: () => void
  onCopyLink: () => void
  onEdit: () => void
  onDelete: () => void
  onBanNewcomer: () => void
  onReact: (emoji: string) => void
}

export function MobileMessageSheet({
  message,
  isSelf,
  canBanNewcomer,
  onClose,
  onReply,
  onCopyText,
  onCopyLink,
  onEdit,
  onDelete,
  onBanNewcomer,
  onReact,
}: MobileMessageSheetProps) {
  const [dragY, setDragY] = useState(0)
  const dragState = useRef<{ startY: number; active: boolean }>({
    startY: 0,
    active: false,
  })
  const myReactions = new Set(
    message.reactions
      .filter((reaction) => reaction.reactedByMe)
      .map((reaction) => reaction.emoji),
  )

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    dragState.current = { startY: event.clientY, active: true }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragState.current.active) return
    const delta = Math.max(0, event.clientY - dragState.current.startY)
    setDragY(delta)
  }
  const handlePointerUp = () => {
    if (!dragState.current.active) return
    dragState.current.active = false
    if (dragY > 80) onClose()
    else setDragY(0)
  }

  const run = (action: () => void) => () => {
    onClose()
    action()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end md:hidden" role="presentation">
      <button
        type="button"
        aria-label="Close message options"
        data-testid="mobile-message-sheet-backdrop"
        className="absolute inset-0 bg-black/45"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Message options"
        data-testid="mobile-message-sheet"
        className="relative z-10 w-full rounded-t-2xl border-t border-border bg-panel px-3 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2 shadow-2xl"
        style={dragY > 0 ? { transform: `translateY(${dragY}px)` } : undefined}
      >
        <div
          className="flex cursor-grab touch-none justify-center pb-3 pt-1"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          <span className="h-1 w-10 rounded-full bg-border" aria-hidden="true" />
        </div>
        <div
          data-testid="mobile-reaction-palette"
          role="group"
          aria-label="Reactions"
          className="flex gap-1.5 overflow-x-auto pb-2"
        >
          {COMMON_EMOJIS.map((emoji) => {
            const current = myReactions.has(emoji)
            return (
              <button
                key={emoji}
                type="button"
                data-testid={`mobile-reaction-${emoji}`}
                aria-label={current ? `Remove ${emoji} reaction` : `React with ${emoji}`}
                aria-pressed={current}
                onClick={run(() => onReact(emoji))}
                className={cn(
                  'flex size-10 shrink-0 items-center justify-center rounded-xl text-lg leading-none transition-[transform,background-color,box-shadow] duration-150 ease-out active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 motion-reduce:transform-none motion-reduce:transition-colors',
                  current
                    ? 'bg-accent-soft ring-1 ring-link/50 ring-inset'
                    : 'bg-surface hover:bg-surface-hover',
                )}
              >
                <span aria-hidden="true">{emoji}</span>
              </button>
            )
          })}
        </div>
        <div className="flex flex-col divide-y divide-border rounded-xl border border-border bg-surface/40">
          <button
            type="button"
            data-testid="mobile-message-action-reply"
            className="flex items-center gap-3 px-3 py-2.5 text-left text-sm text-text hover:bg-surface-hover"
            onClick={run(onReply)}
          >
            <ArrowBendUpLeftIcon className="size-4" aria-hidden="true" />
            Reply
          </button>
          <button
            type="button"
            data-testid="mobile-message-action-copy-text"
            className="flex items-center gap-3 px-3 py-2.5 text-left text-sm text-text hover:bg-surface-hover"
            onClick={run(onCopyText)}
          >
            <CopyIcon className="size-4" aria-hidden="true" />
            Copy text
          </button>
          <button
            type="button"
            data-testid="mobile-message-action-copy-link"
            className="flex items-center gap-3 px-3 py-2.5 text-left text-sm text-text hover:bg-surface-hover"
            onClick={run(onCopyLink)}
          >
            <LinkIcon className="size-4" aria-hidden="true" />
            Copy message link
          </button>
          {canBanNewcomer ? (
            <button
              type="button"
              data-testid="mobile-message-action-ban-newcomer"
              className="flex items-center gap-3 px-3 py-2.5 text-left text-sm text-danger-text hover:bg-surface-hover"
              onClick={run(onBanNewcomer)}
            >
              <ProhibitIcon className="size-4" aria-hidden="true" />
              Ban newcomer
            </button>
          ) : null}
          {isSelf ? (
            <>
              <button
                type="button"
                data-testid="mobile-message-action-edit"
                className="flex items-center gap-3 px-3 py-2.5 text-left text-sm text-text hover:bg-surface-hover"
                onClick={run(onEdit)}
              >
                <PencilSimpleIcon className="size-4" aria-hidden="true" />
                Edit
              </button>
              <button
                type="button"
                data-testid="mobile-message-action-delete"
                className="flex items-center gap-3 px-3 py-2.5 text-left text-sm text-danger-text hover:bg-surface-hover"
                onClick={run(onDelete)}
              >
                <TrashIcon className="size-4" aria-hidden="true" />
                Delete
              </button>
            </>
          ) : null}
        </div>
      </div>
    </div>
  )
}
