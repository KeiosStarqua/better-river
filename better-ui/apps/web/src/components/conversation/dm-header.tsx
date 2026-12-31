import { Link } from '@tanstack/react-router'
import { ArrowLeftIcon, InfoIcon, LockIcon, UserPlusIcon } from '@phosphor-icons/react'
import { StatusDot } from '@better-river/ui/components/arc/status-dot/status-dot'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@better-river/ui/components/tooltip'
import { MemberIdTag } from '#/components/members/member-id-tag'
import { avatarStyle, initials } from '#/lib/format'
import { useAppStore } from '#/lib/store'
import type { Member } from '#/lib/types'

function presenceLabel(presence: Member['presence']): string {
  if (presence === 'online') return 'Online'
  if (presence === 'away') return 'Away'
  return 'Offline'
}

interface DmHeaderProps {
  member: Member
  backRoomId: string | null
}

export function DmHeader({ member, backRoomId }: DmHeaderProps) {
  const store = useAppStore()
  const { updateUi } = store

  return (
    <header
      data-testid="dm-header"
      className="flex h-18 shrink-0 items-center gap-3 border-b border-border bg-panel px-3 sm:px-4"
    >
      {backRoomId ? (
        <Link
          to="/room/$roomId"
          params={{ roomId: backRoomId }}
          data-testid="dm-back-button"
          aria-label="Back to chat"
          title="Back to chat"
          className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface-hover hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <ArrowLeftIcon className="size-4" aria-hidden="true" />
        </Link>
      ) : (
        <Link
          to="/"
          data-testid="dm-back-button"
          aria-label="Back to chat"
          title="Back to chat"
          className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface-hover hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <ArrowLeftIcon className="size-4" aria-hidden="true" />
        </Link>
      )}

      <div className="relative shrink-0">
        <div
          aria-hidden="true"
          className="flex size-10 select-none items-center justify-center rounded-full text-sm font-bold"
          style={avatarStyle(member.avatarHue)}
        >
          {initials(member.displayName)}
        </div>
        <span
          className="absolute -right-0.5 -bottom-0.5 rounded-full bg-panel p-0.5"
          title={presenceLabel(member.presence)}
        >
          <StatusDot status={member.presence} showLabel={false} size="sm" />
        </span>
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <h1 className="flex min-w-0 items-baseline gap-1.5 text-sm font-semibold text-text">
            <span className="truncate">{member.displayName}</span>
            {member.nameTag ? (
              <MemberIdTag
                testId="dm-header-id-tag"
                name={member.displayName}
                tag={member.nameTag}
              />
            ) : null}
          </h1>
          <span className="truncate text-xs text-text-muted">@{member.shortHandle}</span>
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-[12px] text-text-muted">
            {presenceLabel(member.presence)}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-1.5 py-0.5 text-[11px] font-medium text-text-secondary">
            <LockIcon className="size-2.5" aria-hidden="true" />
            End-to-end encrypted
          </span>
        </div>
      </div>

      {store.rooms.length > 1 ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              data-testid="dm-thread-share-invite-button"
              aria-label={`Share an invite with ${member.displayName}`}
              onClick={() => updateUi({ inviteViaDmMemberId: member.id })}
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface-hover hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <UserPlusIcon className="size-4" aria-hidden="true" />
            </button>
          </TooltipTrigger>
          <TooltipContent>Share invite</TooltipContent>
        </Tooltip>
      ) : null}

      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            data-testid="dm-info-button"
            aria-label={`View ${member.displayName} info`}
            onClick={() => updateUi({ memberInfoId: member.id })}
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface-hover hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <InfoIcon className="size-4" aria-hidden="true" />
          </button>
        </TooltipTrigger>
        <TooltipContent>Member info</TooltipContent>
      </Tooltip>
    </header>
  )
}
