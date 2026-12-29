import { formatDayLabel } from '#/lib/format'

export function DateSeparator({ timestamp }: { timestamp: number }) {
  return (
    <div
      data-testid="date-separator"
      className="sticky top-0 z-10 flex justify-center py-2"
    >
      <span className="rounded-full border border-border bg-panel/90 px-3 py-0.5 text-[12px] font-medium text-text-muted shadow-sm backdrop-blur">
        {formatDayLabel(timestamp)}
      </span>
    </div>
  )
}
