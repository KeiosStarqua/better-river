import { useEffect, useRef } from 'react'
import {
  CaretDownIcon,
  CaretUpIcon,
  MagnifyingGlassIcon,
  XIcon,
} from '@phosphor-icons/react'

interface MessageSearchBarProps {
  query: string
  onQueryChange: (query: string) => void
  matchCount: number
  activeIndex: number
  onPrev: () => void
  onNext: () => void
  onClose: () => void
}

const iconButtonClass =
  'inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface-hover hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40'

export function MessageSearchBar({
  query,
  onQueryChange,
  matchCount,
  activeIndex,
  onPrev,
  onNext,
  onClose,
}: MessageSearchBarProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const hasQuery = query.trim().length > 0

  return (
    <div
      data-testid="message-search-bar"
      className="flex shrink-0 items-center gap-1.5 border-b border-border bg-panel px-3 py-2 sm:px-4"
    >
      <div className="relative min-w-0 flex-1">
        <MagnifyingGlassIcon
          className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-text-muted"
          aria-hidden="true"
        />
        <input
          ref={inputRef}
          type="search"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              onClose()
            } else if (event.key === 'Enter') {
              event.preventDefault()
              if (event.shiftKey) onPrev()
              else onNext()
            }
          }}
          placeholder="Search messages"
          aria-label="Search messages in this room"
          data-testid="message-search-input"
          className="h-8 w-full rounded-lg border border-border bg-surface/60 pr-2.5 pl-8 text-sm text-text outline-none placeholder:text-text-muted focus-visible:ring-2 focus-visible:ring-ring/50"
        />
      </div>
      <span
        role="status"
        aria-live="polite"
        data-testid="message-search-count"
        className="w-16 shrink-0 text-right text-xs text-text-muted tabular-nums"
      >
        {hasQuery
          ? matchCount > 0
            ? `${activeIndex + 1} of ${matchCount}`
            : 'No matches'
          : ''}
      </span>
      <button
        type="button"
        onClick={onPrev}
        disabled={matchCount === 0}
        aria-label="Previous match"
        title="Previous match (Shift+Enter)"
        data-testid="message-search-prev"
        className={iconButtonClass}
      >
        <CaretUpIcon className="size-4" aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={onNext}
        disabled={matchCount === 0}
        aria-label="Next match"
        title="Next match (Enter)"
        data-testid="message-search-next"
        className={iconButtonClass}
      >
        <CaretDownIcon className="size-4" aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={onClose}
        aria-label="Close message search"
        title="Close search (Esc)"
        data-testid="message-search-close"
        className={iconButtonClass}
      >
        <XIcon className="size-4" aria-hidden="true" />
      </button>
    </div>
  )
}
