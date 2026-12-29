import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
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
import { avatarStyle, initials } from '#/lib/format'
import type { Room, RoomNotificationPrefs } from '#/lib/types'
import { ChoiceCards, type ChoiceOption } from './choice-cards'

type NotificationLevel = RoomNotificationPrefs['level']

const LEVEL_OPTIONS: ChoiceOption<NotificationLevel>[] = [
  {
    value: 'all',
    label: 'All messages',
    description: 'Notify me about every new message in this room.',
  },
  {
    value: 'mentions',
    label: 'Only @mentions',
    description: 'Notify me only when someone mentions me.',
  },
  {
    value: 'none',
    label: 'Muted',
    description: "I won't receive notifications from this room.",
  },
]

function NotificationForm({ room, onClose }: { room: Room; onClose: () => void }) {
  const store = useAppStore()
  const [level, setLevel] = useState<NotificationLevel>(
    () => store.notificationPrefs[room.id]?.level ?? 'all',
  )

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    store.setNotificationPref(room.id, level)
    toast.success('Notification settings saved')
    onClose()
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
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
          <p className="text-xs text-text-muted">Room notifications</p>
        </div>
      </div>

      <ChoiceCards
        name={`notification-level-${room.id}`}
        label="Notification level"
        value={level}
        options={LEVEL_OPTIONS.map((option) => ({
          ...option,
          testId: `notification-level-${option.value}`,
        }))}
        onChange={setLevel}
      />

      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            Cancel
          </Button>
        </DialogClose>
        <Button type="submit" data-testid="notification-save">
          Save
        </Button>
      </DialogFooter>
    </form>
  )
}

export function NotificationModal() {
  const store = useAppStore()
  const room = store.ui.notificationRoomId
    ? store.rooms.find((item) => item.id === store.ui.notificationRoomId) ?? null
    : null

  if (!room) return null

  function close() {
    store.updateUi({ notificationRoomId: null })
  }

  return (
    <Dialog open onOpenChange={(next) => { if (!next) close() }}>
      <DialogContent className="sm:max-w-md" data-testid="notification-modal">
        <DialogHeader>
          <DialogTitle>Notification settings</DialogTitle>
          <DialogDescription>
            Choose when this room should get your attention.
          </DialogDescription>
        </DialogHeader>
        <NotificationForm key={room.id} room={room} onClose={close} />
      </DialogContent>
    </Dialog>
  )
}
