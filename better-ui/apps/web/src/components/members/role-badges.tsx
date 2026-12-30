import { CrownIcon } from '@phosphor-icons/react'

const CHIP =
  'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-1.5 py-px text-[11px] font-semibold uppercase tracking-wide'

export function RoleBadges({
  isOwner,
  isDeputy,
  ownerTestId,
  deputyTestId,
}: {
  isOwner?: boolean
  isDeputy?: boolean
  ownerTestId: string
  deputyTestId: string
}) {
  return (
    <>
      {isOwner ? (
        <span
          data-testid={ownerTestId}
          title="Room owner"
          className={`${CHIP} border-warning/40 bg-warning-bg text-warning-text`}
        >
          <CrownIcon className="size-3" weight="fill" aria-hidden="true" />
          Owner
        </span>
      ) : null}
      {isDeputy ? (
        <span
          data-testid={deputyTestId}
          title="Deputy moderator"
          className={`${CHIP} border-border bg-surface text-text-secondary`}
        >
          Deputy
        </span>
      ) : null}
    </>
  )
}
