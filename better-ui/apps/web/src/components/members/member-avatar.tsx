import { StatusDot } from '@better-river/ui/components/arc/status-dot/status-dot'
import { cn } from '@better-river/ui/lib/utils'
import { avatarStyle, initials } from '#/lib/format'
import type { MemberPresence } from '#/lib/types'

const SIZES = {
  sm: 'size-7 text-[0.65rem]',
  md: 'size-9 text-xs',
  lg: 'size-12 text-sm',
  xl: 'size-16 text-lg',
} as const

export type MemberAvatarSize = keyof typeof SIZES

export function MemberAvatar({
  name,
  hue,
  presence,
  size = 'md',
  className,
}: {
  name: string
  hue: number
  presence?: MemberPresence
  size?: MemberAvatarSize
  className?: string
}) {
  return (
    <span className={cn('relative inline-flex shrink-0', className)}>
      <span
        className={cn(
          'inline-flex select-none items-center justify-center rounded-full font-semibold shadow-sm ring-1 ring-black/5',
          SIZES[size],
        )}
        style={avatarStyle(hue)}
        aria-hidden="true"
      >
        {initials(name)}
      </span>
      {presence ? (
        <span className="absolute -bottom-0.5 -right-0.5 inline-flex rounded-full bg-panel p-px">
          <StatusDot
            status={presence}
            size="sm"
            showLabel={false}
            pulse={false}
            className="[--status-dot-cutout:var(--river-panel)]"
          />
        </span>
      ) : null}
    </span>
  )
}
