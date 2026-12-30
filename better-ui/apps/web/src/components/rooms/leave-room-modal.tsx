import { useRef, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { SignOutIcon, SpinnerGapIcon, WarningCircleIcon } from '@phosphor-icons/react'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@better-river/ui/components/dialog'
import { Button } from '@better-river/ui/components/button'
import { useAppStore } from '#/lib/store'
import { avatarStyle, initials, privacyLabel } from '#/lib/format'
import type { Room } from '#/lib/types'

function LeaveRoomDialog({ room }: { room: Room }) {
  const store = useAppStore()
  const navigate = useNavigate()
  const [leaving, setLeaving] = useState(false)

  function close() {
    if (leaving) return
    store.updateUi({ leaveRoomId: null })
  }

  async function confirm() {
    if (leaving) return
    setLeaving(true)
    const wasActive = store.activeRoomId === room.id
    const ok = await store.leaveRoom(room.id)
    if (!ok) {
      setLeaving(false)
      return
    }
    if (wasActive) {
      // Wait for the route to change before dropping the leave guard, or
      // RoomPage's missing-room redirect sends us to the public-room viewer.
      await navigate({ to: '/', replace: true })
    }
    store.updateUi({ leaveRoomId: null })
  }

  return (
    <Dialog open onOpenChange={(next) => { if (!next) close() }}>
      <DialogContent
        className="sm:max-w-md"
        data-testid="leave-room-modal"
        showCloseButton={!leaving}
      >
        <DialogHeader>
          <DialogTitle className="break-words pr-6">
            Leave {room.name}?
          </DialogTitle>
          <DialogDescription>
            This removes the room and its messages from this device and stops
            its notifications. Other members keep their copy, and you can rejoin
            with an invite or room link.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center gap-3 rounded-lg border border-border bg-surface/40 p-3">
          <div
            className="grid size-9 shrink-0 place-items-center rounded-full text-xs font-semibold"
            style={avatarStyle(room.avatarHue)}
            aria-hidden="true"
          >
            {initials(room.name)}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-text">{room.name}</p>
            <p className="truncate text-xs text-text-muted">
              {room.memberCount} {room.memberCount === 1 ? 'member' : 'members'} ·{' '}
              {privacyLabel(room.privacy)}
            </p>
          </div>
        </div>

        {room.isOwner ? (
          <div
            role="alert"
            data-testid="leave-room-owner-warning"
            className="flex gap-2.5 rounded-lg border border-warning/40 bg-warning-bg p-3 text-xs leading-relaxed text-warning-text"
          >
            <WarningCircleIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <p>
              You own this room. Leaving removes your copy; other members keep
              theirs, but no one can approve newcomers or change room settings.
            </p>
          </div>
        ) : null}

        <DialogFooter>
          <DialogClose asChild>
            <Button
              type="button"
              variant="outline"
              disabled={leaving}
              data-testid="leave-room-cancel"
              autoFocus
            >
              Cancel
            </Button>
          </DialogClose>
          <Button
            type="button"
            variant="destructive"
            disabled={leaving}
            aria-busy={leaving}
            onClick={() => void confirm()}
            data-testid="leave-room-confirm"
            className="gap-1.5"
          >
            {leaving ? (
              <SpinnerGapIcon className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <SignOutIcon className="size-4" aria-hidden="true" />
            )}
            {leaving ? 'Leaving…' : 'Leave room'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function LeaveRoomModal() {
  const store = useAppStore()
  const roomId = store.ui.leaveRoomId
  const liveRoom = roomId
    ? store.rooms.find((item) => item.id === roomId) ?? null
    : null
  // The bridge drops the room mid-leave, before the modal can navigate away.
  const lastRoom = useRef<Room | null>(null)
  if (liveRoom) lastRoom.current = liveRoom
  const room =
    liveRoom ?? (roomId && lastRoom.current?.id === roomId ? lastRoom.current : null)

  if (!roomId || !room) return null
  return <LeaveRoomDialog key={roomId} room={room} />
}
