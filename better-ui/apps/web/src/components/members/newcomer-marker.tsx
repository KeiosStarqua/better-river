import { cn } from '@better-river/ui/lib/utils'
import {
  newcomerMarkerAriaLabel,
  newcomerMarkerTooltip,
  SPONSOR_TOOLTIP,
  WAITING_SPONSOR_TOOLTIP,
  type SponsorMode,
  type SponsorPhase,
} from '#/lib/sponsor'

const CHIP =
  'inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-1.5 py-px text-[11px] font-semibold uppercase tracking-wide transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50'
const EXPLICIT_BTN =
  'inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-lg border px-2 text-[12px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50'
const INERT_LOOK = 'border-warning/30 bg-warning-bg text-warning-text'
const LINK_LOOK =
  'cursor-pointer border-link/40 bg-warning-bg text-link underline decoration-dotted underline-offset-2 hover:bg-surface-hover'
const PENDING_LOOK = 'cursor-progress border-border bg-surface text-text-muted'
const EXPLICIT_SPONSOR_LOOK =
  'border-link/50 bg-transparent text-link hover:bg-accent-soft'

interface NewcomerMarkerProps {
  testId: string
  name: string
  mode: SponsorMode
  phase: SponsorPhase | null
  nearlyFullTooltipText?: string | null
  onSponsor: () => void
  /** Explicit "Sponsor" button shape (waiting-for-sponsor prompt). */
  explicit?: boolean
}

export function NewcomerMarker({
  testId,
  name,
  mode,
  phase,
  nearlyFullTooltipText = null,
  onSponsor,
  explicit = false,
}: NewcomerMarkerProps) {
  const pending = phase !== null
  if (!pending && mode !== 'sponsor') {
    if (explicit) return null
    const tooltip = newcomerMarkerTooltip(mode, nearlyFullTooltipText)
    const label = newcomerMarkerAriaLabel(mode, name, false, nearlyFullTooltipText)
    return (
      <span
        data-testid={testId}
        data-sponsor-state={mode === 'nearly_full' ? 'full' : 'inert'}
        role="img"
        aria-label={label}
        title={tooltip}
        className={cn(CHIP, INERT_LOOK)}
      >
        new
      </span>
    )
  }
  const sending = phase === 'sending'
  const retry = phase === 'retry'
  const label = retry
    ? `Retry sponsoring ${name}`
    : newcomerMarkerAriaLabel(mode, name, pending, nearlyFullTooltipText)
  let dataState: 'retry' | 'pending' | 'sponsor'
  let title: string
  let text: string
  let look: string
  if (retry) {
    dataState = 'retry'
    title = 'Sponsoring was not confirmed: click to send it again'
    text = explicit ? 'Retry' : 'new · retry'
    look = explicit ? EXPLICIT_SPONSOR_LOOK : LINK_LOOK
  } else if (sending) {
    dataState = 'pending'
    title = label
    text = explicit ? 'Sponsoring…' : 'new · sending…'
    look = PENDING_LOOK
  } else {
    dataState = 'sponsor'
    title = explicit ? WAITING_SPONSOR_TOOLTIP : SPONSOR_TOOLTIP
    text = explicit ? 'Sponsor' : 'new · sponsor'
    look = explicit ? EXPLICIT_SPONSOR_LOOK : LINK_LOOK
  }
  return (
    <button
      type="button"
      data-testid={testId}
      data-sponsor-state={dataState}
      aria-disabled={sending ? 'true' : 'false'}
      aria-busy={sending ? 'true' : 'false'}
      aria-label={label}
      title={title}
      className={cn(explicit ? EXPLICIT_BTN : CHIP, look)}
      onClick={(event) => {
        // Inside a clickable row, the click is the marker's only.
        event.stopPropagation()
        if (!sending) onSponsor()
      }}
    >
      {text}
    </button>
  )
}
