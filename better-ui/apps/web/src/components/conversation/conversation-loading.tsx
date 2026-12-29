import { cn } from '@better-river/ui/lib/utils'

const pulse = 'motion-safe:animate-pulse'

function Line({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn('rounded-md bg-surface', pulse, className)} />
}

function HeaderSkeleton({ variant }: { variant: 'room' | 'dm' }) {
  return (
    <div className="flex h-18 shrink-0 items-center gap-3 border-b border-border bg-panel px-3 sm:px-4">
      {variant === 'dm' && (
        <div aria-hidden="true" className={cn('size-8 shrink-0 rounded-lg bg-surface', pulse)} />
      )}
      <div
        aria-hidden="true"
        className={cn(
          'size-10 shrink-0 bg-surface',
          variant === 'dm' ? 'rounded-full' : 'rounded-xl',
          pulse,
        )}
      />
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex items-center gap-2">
          <Line className="h-3.5 w-28" />
          <Line className="h-5 w-16 rounded-full" />
        </div>
        <Line className="h-3 w-44 max-w-[60%]" />
      </div>
    </div>
  )
}

function MessageRowSkeleton({ align }: { align: 'start' | 'end' }) {
  const isEnd = align === 'end'
  return (
    <div
      aria-hidden="true"
      className={cn('flex items-end gap-2.5', isEnd && 'flex-row-reverse')}
    >
      {!isEnd && <div className={cn('size-8 shrink-0 rounded-full bg-surface', pulse)} />}
      <div className={cn('flex max-w-[72%] flex-col gap-1.5', isEnd && 'items-end')}>
        {!isEnd && <Line className="h-3 w-24" />}
        <div
          className={cn(
            'h-9 bg-surface',
            pulse,
            isEnd ? 'w-48 rounded-2xl rounded-br-md' : 'w-64 rounded-2xl rounded-bl-md',
          )}
        />
      </div>
    </div>
  )
}

export function ConversationLoading({
  variant,
  label,
}: {
  variant: 'room' | 'dm'
  label: string
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid={variant === 'dm' ? 'dm-loading' : 'room-loading'}
      className="flex h-full min-h-0 flex-col bg-panel"
    >
      <span className="sr-only">{label}</span>
      <HeaderSkeleton variant={variant} />
      <div aria-hidden="true" className="flex flex-1 flex-col justify-end gap-5 overflow-hidden px-3 py-4 sm:px-4">
        <MessageRowSkeleton align="start" />
        <MessageRowSkeleton align="end" />
        <MessageRowSkeleton align="start" />
      </div>
      <div
        aria-hidden="true"
        className="flex shrink-0 items-center gap-2 border-t border-border bg-panel px-3 py-3 sm:px-4"
      >
        <div className={cn('h-11 flex-1 rounded-lg bg-surface', pulse)} />
        <div className={cn('size-9 shrink-0 rounded-lg bg-surface', pulse)} />
      </div>
    </div>
  )
}
