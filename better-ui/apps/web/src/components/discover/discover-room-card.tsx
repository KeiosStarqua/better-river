import { useNavigate } from '@tanstack/react-router'
import { toast } from 'sonner'
import {
  ArrowRightIcon,
  CheckIcon,
  ClockIcon,
  GlobeIcon,
  LockIcon,
  UsersIcon,
} from '@phosphor-icons/react'
import { Badge } from '@better-river/ui/components/badge'
import { Button } from '@better-river/ui/components/button'
import { useAppStore } from '#/lib/store'
import type { DiscoverRoom } from '#/lib/types'
import {
  avatarStyle,
  compactNumber,
  formatRelative,
  initials,
  privacyLabel,
} from '#/lib/format'

export function DiscoverRoomCard({ room }: { room: DiscoverRoom }) {
  const store = useAppStore()
  const navigate = useNavigate()

  const existingRoom = store.rooms.find((candidate) => candidate.id === room.id)
  const isJoined = room.joined || Boolean(existingRoom)
  const joining = store.join?.ownerId === room.id
  const unavailable = room.availability !== undefined && room.availability !== 'live'

  function openRoom(roomId: string) {
    store.selectRoom(roomId)
    store.setMobileView('chat')
    navigate({ to: '/room/$roomId', params: { roomId } })
  }

  function openCard() {
    if (existingRoom) {
      openRoom(existingRoom.id)
      return
    }
    // Unjoined rooms open the read-only preview first; Join is its own button.
    navigate({ to: '/public-room', search: { room: room.id } })
  }

  async function handleJoin() {
    const roomId = await store.joinRoom(room.id)
    if (!roomId) return
    store.selectRoom(roomId)
    store.setMobileView('chat')
    toast.success(`Joined ${room.name}`)
    navigate({ to: '/room/$roomId', params: { roomId } })
  }

  const PrivacyIcon = room.privacy === 'private' ? LockIcon : GlobeIcon

  return (
    <article
      className="relative flex flex-col gap-3 rounded-xl border border-border bg-panel p-4 transition-colors hover:border-border-hover"
      data-testid={`discover-room-card-${room.id}`}
    >
      <div className="flex items-start gap-3">
        <div
          className="grid size-11 shrink-0 place-items-center rounded-full text-sm font-semibold"
          style={avatarStyle(room.avatarHue)}
          aria-hidden="true"
        >
          {initials(room.name)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="min-w-0 truncate text-sm font-semibold text-text">
              <button
                type="button"
                onClick={openCard}
                data-testid={`discover-card-open-${room.id}`}
                className="max-w-full truncate rounded-sm text-left after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                {room.name}
              </button>
            </h2>
            <Badge variant="secondary" className="h-auto rounded-full px-2 py-0.5 text-[12px] font-medium">
              {room.featured ? 'Featured' : 'Public'}
            </Badge>
          </div>
          <p className="mt-1 line-clamp-2 text-sm text-text-muted">{room.description}</p>
        </div>
      </div>

      {room.tags.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5" aria-label="Room tags">
          {room.tags.map((tag) => (
            <li key={tag}>
              <span className="inline-flex rounded-md border border-border bg-surface px-1.5 py-0.5 text-[12px] text-text-muted">
                #{tag}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="relative z-10 mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-muted">
          {room.memberCount > 0 ? (
            <span className="inline-flex items-center gap-1">
              <UsersIcon size={13} aria-hidden="true" />
              <span>
                {compactNumber(room.memberCount)} member{room.memberCount === 1 ? '' : 's'}
              </span>
            </span>
          ) : null}
          <span className="inline-flex items-center gap-1">
            <PrivacyIcon size={13} aria-hidden="true" />
            {privacyLabel(room.privacy)}
          </span>
          {room.lastActivityAt > 0 ? (
            <span className="inline-flex items-center gap-1">
              <ClockIcon size={13} aria-hidden="true" />
              {formatRelative(room.lastActivityAt)}
            </span>
          ) : null}
          {unavailable ? <span>may be unavailable</span> : null}
        </div>

        {existingRoom ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => openRoom(existingRoom.id)}
            data-testid={`discover-open-button-${room.id}`}
          >
            Open
            <ArrowRightIcon />
          </Button>
        ) : isJoined ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled
            title="You're already a member of this room."
            data-testid={`discover-joined-button-${room.id}`}
          >
            <CheckIcon />
            Joined
          </Button>
        ) : joining ? (
          <Button
            type="button"
            size="sm"
            disabled
            data-testid={`discover-joining-button-${room.id}`}
          >
            {store.join?.phase === 'solving' ? 'Proving work…' : 'Joining…'}
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            onClick={() => void handleJoin()}
            data-testid={`discover-join-button-${room.id}`}
          >
            Join room
          </Button>
        )}
      </div>
    </article>
  )
}
