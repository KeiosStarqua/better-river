import {
  BellIcon,
  DotsThreeIcon,
  GlobeIcon,
  LinkIcon,
  LockIcon,
  MagnifyingGlassIcon,
  PencilIcon,
  SignOutIcon,
  UserPlusIcon,
  UsersIcon,
} from '@phosphor-icons/react'
import { cn } from '@better-river/ui/lib/utils'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@better-river/ui/components/dropdown-menu'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@better-river/ui/components/tooltip'
import {
  admissionLabel,
  avatarStyle,
  compactNumber,
  initials,
  privacyLabel,
} from '#/lib/format'
import { useAppStore } from '#/lib/store'
import type { Room } from '#/lib/types'
import { IdentityMenu } from '#/components/layout/identity-menu'
import { copyToClipboard } from './clipboard'
import { Markdown } from './markdown'

const headerIconButtonClass =
  'inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface-hover hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50'

export function RoomHeader({
  room,
  searchOpen,
  onToggleSearch,
}: {
  room: Room
  searchOpen: boolean
  onToggleSearch: () => void
}) {
  const {
    membersPanelOpen,
    toggleMembersPanel,
    updateUi,
    publicRoomLink,
    shortLinkForRoom,
  } = useAppStore()
  const membersOpen = membersPanelOpen === true
  const isPrivate = room.privacy === 'private'

  const handleCopyLink = () => {
    const base = `${window.location.origin}${window.location.pathname}`
    void copyToClipboard(`${base}#/room/${room.id}`, 'Room link copied')
  }

  const handleCopyPublicLink = async () => {
    const link = await publicRoomLink(room.id)
    if (link) void copyToClipboard(link, 'Public room link copied')
  }

  const handleCopyShortLink = async () => {
    const link = await shortLinkForRoom(room.id)
    if (link) void copyToClipboard(link, 'Short room link copied')
  }

  return (
    <header className="flex h-18 shrink-0 items-center gap-3 border-b border-border bg-panel px-3 sm:px-4">
      <div
        aria-hidden="true"
        className="flex size-10 shrink-0 select-none items-center justify-center rounded-xl text-sm font-bold"
        style={avatarStyle(room.avatarHue)}
      >
        {initials(room.name)}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
          <h1 className="truncate text-sm font-semibold text-text">{room.name}</h1>

          <span
            className={cn(
              'inline-flex h-5 items-center gap-1 rounded-full border px-1.5 text-[12px] font-medium',
              isPrivate
                ? 'border-link/25 bg-accent-soft text-link'
                : 'border-border bg-surface text-text-secondary',
            )}
          >
            {isPrivate ? (
              <LockIcon className="size-3" aria-hidden="true" />
            ) : (
              <GlobeIcon className="size-3" aria-hidden="true" />
            )}
            {privacyLabel(room.privacy)}
          </span>

          {room.admission !== 'open' && (
            <span className="hidden h-5 items-center rounded-full border border-border bg-surface px-1.5 text-[12px] font-medium text-text-secondary sm:inline-flex">
              {admissionLabel(room.admission)}
            </span>
          )}

          <button
            type="button"
            onClick={toggleMembersPanel}
            aria-pressed={membersOpen}
            data-testid="room-members-button"
            className={cn(
              'inline-flex h-5 items-center gap-1 rounded-full border px-1.5 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
              membersOpen
                ? 'border-link/30 bg-accent-soft text-link'
                : 'border-border bg-surface text-text-secondary hover:bg-surface-hover hover:text-text',
            )}
          >
            <UsersIcon className="size-3" aria-hidden="true" />
            {compactNumber(room.memberCount)}
          </button>
        </div>

        {(room.topic || room.description) && (
          <div
            data-testid="room-header-description"
            className="mt-0.5 max-h-[calc(1lh+4px)] overflow-hidden"
          >
            <Markdown
              text={room.topic || room.description}
              className="truncate text-xs leading-normal text-text-muted [&_*]:my-0 [&_p]:inline [&_a]:underline"
            />
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <div className="flex items-center gap-0.5">
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              data-testid="room-search-button"
              aria-label="Search messages"
              aria-pressed={searchOpen}
              onClick={onToggleSearch}
              className={cn(
                headerIconButtonClass,
                searchOpen && 'bg-accent-soft text-link',
              )}
            >
              <MagnifyingGlassIcon className="size-4" aria-hidden="true" />
            </button>
          </TooltipTrigger>
          <TooltipContent>Search messages</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              data-testid="edit-room-button"
              aria-label={room.isOwner ? 'Edit room' : 'Edit topic'}
              onClick={() => updateUi({ editRoomId: room.id })}
              className={headerIconButtonClass}
            >
              <PencilIcon className="size-4" aria-hidden="true" />
            </button>
          </TooltipTrigger>
          <TooltipContent>{room.isOwner ? 'Edit room' : 'Edit topic'}</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              data-testid="room-notifications-button"
              aria-label="Notification settings"
              onClick={() => updateUi({ notificationRoomId: room.id })}
              className={headerIconButtonClass}
            >
              <BellIcon className="size-4" aria-hidden="true" />
            </button>
          </TooltipTrigger>
          <TooltipContent>Notifications</TooltipContent>
        </Tooltip>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              data-testid="room-more-button"
              aria-label="More room actions"
              className={headerIconButtonClass}
            >
              <DotsThreeIcon className="size-4" weight="bold" aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem onSelect={handleCopyLink}>
              <LinkIcon aria-hidden="true" />
              Copy room link
            </DropdownMenuItem>
            {!isPrivate ? (
              <>
                <DropdownMenuItem
                  onSelect={() => void handleCopyPublicLink()}
                  data-testid="copy-public-room-link"
                >
                  <GlobeIcon aria-hidden="true" />
                  Copy public room link
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={() => void handleCopyShortLink()}
                  data-testid="copy-short-room-link"
                >
                  <LinkIcon aria-hidden="true" />
                  Copy short link
                </DropdownMenuItem>
              </>
            ) : null}
            <DropdownMenuItem onSelect={() => updateUi({ inviteMemberOpen: true })}>
              <UserPlusIcon aria-hidden="true" />
              Invite member
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => updateUi({ leaveRoomId: room.id })}
              data-testid="room-header-leave"
            >
              <SignOutIcon aria-hidden="true" />
              Leave room
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        </div>
        <IdentityMenu roomName={room.name} />
      </div>
    </header>
  )
}
