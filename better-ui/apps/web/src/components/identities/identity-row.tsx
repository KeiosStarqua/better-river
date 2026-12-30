import { Link } from '@tanstack/react-router'
import { CopyIcon } from '@phosphor-icons/react'
import { Badge } from '@better-river/ui/components/badge'
import { Button } from '@better-river/ui/components/button'
import { MemberAvatar } from '#/components/members/member-avatar'
import { copyToClipboard } from '#/components/conversation/clipboard'
import { avatarStyle, initials } from '#/lib/format'
import {
  roomRoleLabel,
  shortIdentityId,
  type IdentityRoomLink,
  type RiverIdentity,
} from '#/lib/identities'
import { cn } from '@better-river/ui/lib/utils'

function roomLinkTitle(link: IdentityRoomLink, identityName: string): string | undefined {
  const names = link.names.filter((name) => name !== identityName)
  return names.length > 0 ? `Shown as ${names.join(', ')} in this room` : undefined
}

function RoomChip({
  identityId,
  identityName,
  link,
  onOpenRoom,
}: {
  identityId: string
  identityName: string
  link: IdentityRoomLink
  onOpenRoom: (roomId: string) => void
}) {
  const alias = link.names.find((name) => name !== identityName)
  return (
    <Link
      to="/room/$roomId"
      params={{ roomId: link.roomId }}
      onClick={() => onOpenRoom(link.roomId)}
      title={roomLinkTitle(link, identityName)}
      data-testid={`identity-room-link-${identityId}-${link.roomId}`}
      className={cn(
        'group flex min-w-[10.5rem] max-w-full items-center gap-2 rounded-lg border border-border bg-surface/40 px-2.5 py-2 text-left outline-none transition-colors',
        'hover:border-link/40 hover:bg-row-hover focus-visible:ring-2 focus-visible:ring-ring sm:max-w-xs',
      )}
    >
      <span
        aria-hidden="true"
        className="grid size-6 shrink-0 place-items-center rounded-md text-[10px] font-bold"
        style={avatarStyle(link.roomAvatarHue)}
      >
        {initials(link.roomName)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-semibold text-text group-hover:text-link">
          {link.roomName}
        </span>
        <span className="block text-[11px] leading-snug text-text-muted">
          {roomRoleLabel(link)}
          {alias ? ` · as ${alias}` : ''}
        </span>
      </span>
    </Link>
  )
}

export function IdentityRow({
  identity,
  onOpenRoom,
}: {
  identity: RiverIdentity
  onOpenRoom: (roomId: string) => void
}) {
  const keptOnly = !identity.rooms.some((link) => link.isCurrent)
  return (
    <li
      data-testid={`identity-row-${identity.id}`}
      className="grid gap-3 px-4 py-4 sm:grid-cols-[minmax(0,17rem)_minmax(0,1fr)] sm:gap-5"
    >
      <div className="flex min-w-0 items-start gap-3">
        <MemberAvatar name={identity.name} hue={identity.avatarHue} size="md" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="min-w-0 break-words text-sm font-semibold text-text">
              {identity.name}
            </span>
            {identity.isOwner ? (
              <Badge variant="secondary" className="h-4 px-1.5 text-[11px]">
                Owner
              </Badge>
            ) : null}
            {identity.rooms.length > 1 ? (
              <Badge
                variant="outline"
                className="h-4 px-1.5 text-[11px] text-text-secondary"
              >
                Shared across {identity.rooms.length} rooms
              </Badge>
            ) : null}
            {keptOnly ? (
              <Badge
                variant="outline"
                className="h-4 px-1.5 text-[11px] text-text-muted"
              >
                Kept only
              </Badge>
            ) : null}
          </div>

          <div className="mt-1 flex items-center gap-1">
            <code
              className="min-w-0 truncate font-mono text-[12px] text-text-muted"
              title={identity.id}
              data-testid={`identity-key-${identity.id}`}
            >
              {shortIdentityId(identity.id)}
            </code>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`Copy identity key for ${identity.name}`}
              title="Copy identity key"
              data-testid={`identity-copy-${identity.id}`}
              onClick={() => void copyToClipboard(identity.id, 'Identity key copied')}
            >
              <CopyIcon aria-hidden="true" />
            </Button>
          </div>

          {identity.aliases.length > 0 ? (
            <p className="mt-1 text-xs leading-snug text-text-muted">
              Also known as{' '}
              <span className="break-words text-text-secondary">
                {identity.aliases.join(', ')}
              </span>
            </p>
          ) : null}
        </div>
      </div>

      <div
        className="flex min-w-0 flex-wrap content-start gap-2"
        aria-label={`Rooms connected to ${identity.name}`}
      >
        {identity.rooms.map((link) => (
          <RoomChip
            key={link.roomId}
            identityId={identity.id}
            identityName={identity.name}
            link={link}
            onOpenRoom={onOpenRoom}
          />
        ))}
      </div>
    </li>
  )
}
