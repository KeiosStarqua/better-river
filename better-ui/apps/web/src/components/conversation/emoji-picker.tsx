import { useState, type ReactElement } from 'react'
import { cn } from '@better-river/ui/lib/utils'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@better-river/ui/components/popover'

export const COMMON_EMOJIS = [
  '👍',
  '❤️',
  '😂',
  '🎉',
  '🚀',
  '👀',
  '✅',
  '🔥',
  '🤔',
  '😄',
  '😮',
  '😢',
  '🙏',
  '👏',
  '💡',
  '🎨',
  '👋',
  '🤝',
  '💯',
  '✨',
  '💬',
  '📌',
  '🤯',
  '😎',
  '🥳',
  '🫡',
  '😍',
  '🙌',
] as const

interface EmojiPickerProps {
  onSelect: (emoji: string) => void
  trigger: ReactElement
  align?: 'start' | 'center' | 'end'
  side?: 'top' | 'bottom' | 'left' | 'right'
  open?: boolean
  onOpenChange?: (open: boolean) => void
  selected?: readonly string[]
}

export function EmojiPicker({
  onSelect,
  trigger,
  align = 'start',
  side = 'top',
  open: controlledOpen,
  onOpenChange,
  selected = [],
}: EmojiPickerProps) {
  const [internalOpen, setInternalOpen] = useState(false)
  const open = controlledOpen ?? internalOpen
  const setOpen = (next: boolean) => {
    if (controlledOpen === undefined) setInternalOpen(next)
    onOpenChange?.(next)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent side={side} align={align} className="w-[272px] p-2.5">
        <div
          className="grid grid-cols-7 gap-1"
          role="group"
          aria-label="Choose a reaction"
        >
          {COMMON_EMOJIS.map((emoji) => {
            const active = selected.includes(emoji)
            return (
              <button
                key={emoji}
                type="button"
                aria-label={
                  active ? `Remove ${emoji} reaction` : `React with ${emoji}`
                }
                aria-pressed={active}
                onClick={() => {
                  onSelect(emoji)
                  setOpen(false)
                }}
                className={cn(
                  'flex size-9 items-center justify-center rounded-lg text-lg leading-none transition-[transform,background-color,box-shadow] duration-150 ease-out hover:scale-110 hover:bg-surface-hover active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 motion-reduce:transform-none motion-reduce:transition-colors',
                  active &&
                    'bg-accent-soft ring-1 ring-link/50 ring-inset hover:bg-accent-soft',
                )}
              >
                <span aria-hidden="true">{emoji}</span>
              </button>
            )
          })}
        </div>
      </PopoverContent>
    </Popover>
  )
}
