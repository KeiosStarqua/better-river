import {
  ArrowsLeftRightIcon,
  CaretDownIcon,
  KeyIcon,
} from '@phosphor-icons/react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@better-river/ui/components/dropdown-menu'
import { MemberAvatar } from '#/components/members/member-avatar'
import { useAppStore } from '#/lib/store'

/**
 * Room-scoped identity control. Lives in the room header so it reads as the
 * identity used in this room, not a global River account.
 */
export function IdentityMenu({ roomName }: { roomName: string }) {
  const store = useAppStore()
  const { identity } = store

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-testid="identity-menu-button"
          aria-label={`Your identity in ${roomName}: ${identity.displayName} (@${identity.shortHandle}). Open identity menu.`}
          title={`Your identity in ${roomName}. Each room has its own identity.`}
          className="flex h-10 shrink-0 items-center gap-2 rounded-xl border border-border bg-surface/60 p-1 text-left transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 aria-expanded:bg-surface-hover sm:pr-2"
        >
          <MemberAvatar
            name={identity.displayName}
            hue={identity.avatarHue}
            size="sm"
          />
          <span className="hidden min-w-0 sm:block">
            <span className="block max-w-32 truncate text-[13px] font-semibold leading-tight text-text">
              {identity.displayName}
            </span>
            <span className="block max-w-32 truncate text-[11px] leading-tight text-text-muted">
              @{identity.shortHandle}
            </span>
          </span>
          <CaretDownIcon
            className="hidden size-3 shrink-0 text-text-muted sm:block"
            aria-hidden="true"
          />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={6} className="w-64">
        <DropdownMenuLabel className="flex flex-col gap-0.5 font-normal">
          <span className="text-[11px] font-medium text-text-muted">
            Identity in {roomName}
          </span>
          <span className="truncate text-sm font-semibold text-foreground">
            {identity.displayName}
          </span>
          <span className="truncate text-xs text-muted-foreground">
            @{identity.shortHandle}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => store.updateUi({ switchIdentityOpen: true })}
          data-testid="identity-switch-button"
        >
          <ArrowsLeftRightIcon className="size-4" aria-hidden="true" />
          Switch identity
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => store.updateUi({ joinWithCodeOpen: true })}
          data-testid="identity-join-code-button"
        >
          <KeyIcon className="size-4" aria-hidden="true" />
          Join with code
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
