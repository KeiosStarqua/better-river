import {
  JUMP_TO_MESSAGE,
  NO_VISIBLE_MESSAGES,
  WAITING_HELP,
  nearlyFullText,
  nearlyFullTooltip,
  type SponsorMode,
  type SponsorNearlyFull,
  type SponsorPending,
} from '#/lib/sponsor'
import { NewcomerMarker } from './newcomer-marker'

export interface WaitingRow {
  id: string
  name: string
  mode: SponsorMode
}

interface NewcomersWaitingProps {
  rows: WaitingRow[]
  pending: Record<string, SponsorPending> | undefined
  nearlyFull: SponsorNearlyFull | null
  latestByAuthor: Map<string, string>
  onSponsor: (memberId: string) => void
  onJump: (messageId: string) => void
}

export function NewcomersWaiting({
  rows,
  pending,
  nearlyFull,
  latestByAuthor,
  onSponsor,
  onJump,
}: NewcomersWaitingProps) {
  const shown: Array<WaitingRow & { phase: SponsorPending['phase'] | null }> =
    rows.map((row) => ({
      ...row,
      phase: pending?.[row.id]?.phase ?? null,
    }))
  const shownIds = new Set(shown.map((row) => row.id))
  for (const [id, entry] of Object.entries(pending ?? {})) {
    if (shownIds.has(id)) continue
    shown.push({ id, name: entry.name, mode: 'inert', phase: entry.phase })
  }
  if (shown.length === 0) return null

  const waiting = rows.length
  const heading =
    waiting === 0
      ? 'Sponsoring'
      : waiting === 1
        ? '1 newcomer waiting for a sponsor'
        : `${waiting} newcomers waiting for a sponsor`
  const fullTooltip = nearlyFull
    ? nearlyFullTooltip(nearlyFull.held, nearlyFull.max)
    : null

  return (
    <section
      data-testid="newcomers-waiting"
      aria-labelledby="newcomers-waiting-heading"
      className="mx-2 mt-2 shrink-0 rounded-lg border border-border bg-surface/60 px-3 py-2"
    >
      <h3
        id="newcomers-waiting-heading"
        data-testid="newcomers-waiting-heading"
        className="text-[13px] font-semibold text-text"
      >
        {heading}
      </h3>
      {waiting > 0 ? (
        nearlyFull ? (
          <p
            data-testid="newcomers-waiting-full"
            className="mt-0.5 text-[12px] text-text-muted"
          >
            {nearlyFullText(nearlyFull.held, nearlyFull.max)}
          </p>
        ) : (
          <p className="mt-0.5 text-[12px] text-text-muted">{WAITING_HELP}</p>
        )
      ) : null}
      <ul className="mt-1.5 max-h-40 space-y-1 overflow-y-auto">
        {shown.map((row) => {
          const latest = latestByAuthor.get(row.id)
          return (
            <li
              key={row.id}
              data-testid={`newcomer-waiting-${row.id}`}
              className="flex min-w-0 flex-col gap-0.5 py-0.5 text-[13.5px] text-text-secondary"
            >
              <div className="flex min-w-0 items-center justify-between gap-2">
                <span className="min-w-0 truncate">{row.name}</span>
                <NewcomerMarker
                  testId="newcomer-waiting-sponsor"
                  name={row.name}
                  mode={row.mode}
                  phase={row.phase}
                  nearlyFullTooltipText={fullTooltip}
                  onSponsor={() => onSponsor(row.id)}
                  explicit
                />
              </div>
              {latest ? (
                <button
                  type="button"
                  data-testid="newcomer-waiting-jump"
                  aria-label={`${JUMP_TO_MESSAGE} from ${row.name}`}
                  onClick={() => onJump(latest)}
                  className="self-start text-left text-[11.5px] font-medium text-link hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  {JUMP_TO_MESSAGE}
                </button>
              ) : (
                <p
                  data-testid="newcomer-waiting-no-messages"
                  className="text-[11.5px] text-text-muted"
                >
                  {NO_VISIBLE_MESSAGES}
                </p>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
