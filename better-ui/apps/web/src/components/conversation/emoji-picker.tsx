import { useState, type ReactElement } from 'react'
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
}

export function EmojiPicker({
  onSelect,
  trigger,
  align = 'start',
  side = 'top',
  open: controlledOpen,
  onOpenChange,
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
      <PopoverContent side={side} align={align} className="w-64 p-2">
        <div
          className="grid grid-cols-7 gap-0.5"
          role="group"
          aria-label="Choose an emoji"
        >
          {COMMON_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              aria-label={`Choose ${emoji}`}
              onClick={() => {
                onSelect(emoji)
                setOpen(false)
              }}
              className="flex size-8 items-center justify-center rounded-md text-base transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              {emoji}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}
