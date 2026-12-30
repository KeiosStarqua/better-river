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
import type { Room } from '#/lib/types'
import { avatarStyle, initials } from '#/lib/format'
import {
  RoomFormFields,
  validateRoomForm,
  type RoomFormErrors,
  type RoomFormValues,
} from './room-form-fields'

function roomToForm(room: Room): RoomFormValues {
  return {
    name: room.name,
    description: room.description ?? '',
    topic: room.topic ?? '',
    privacy: room.privacy,
    admission: room.admission,
    maxMembers: room.maxMembers ? String(room.maxMembers) : '',
    listed: Boolean(room.listed),
  }
}

function EditRoomForm({ room, onClose }: { room: Room; onClose: () => void }) {
  const store = useAppStore()
  const [values, setValues] = useState<RoomFormValues>(() => roomToForm(room))
  const [errors, setErrors] = useState<RoomFormErrors>({})

  function update(patch: Partial<RoomFormValues>) {
    setValues((prev) => ({ ...prev, ...patch }))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const nextErrors = validateRoomForm(values)
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    const ok = await store.updateRoom(room.id, {
      name: values.name.trim(),
      description: values.description.trim(),
      topic: values.topic.trim(),
      privacy: values.privacy,
      admission: values.admission,
      maxMembers: values.maxMembers.trim() ? Number(values.maxMembers.trim()) : undefined,
      listed:
        values.privacy === 'public' &&
        values.admission !== 'invite_only' &&
        values.listed,
    })
    if (!ok) return
    toast.success('Room details updated')
    onClose()
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
      <div className="flex items-center gap-3 rounded-lg border border-border bg-surface/40 p-3">
        <div
          className="grid size-10 shrink-0 place-items-center rounded-full text-sm font-semibold"
          style={avatarStyle(room.avatarHue)}
          aria-hidden="true"
        >
          {initials(values.name.trim() || room.name)}
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-text">
            {values.name.trim() || 'Untitled room'}
          </p>
          <p className="text-xs text-text-muted">Editing room details</p>
        </div>
      </div>

      <p className="rounded-lg border border-border bg-surface/40 px-3 py-2 text-xs text-text-muted">
        Name, description, privacy, admission and member limit are published to
        Freenet for the room owner. Topic is kept locally.
      </p>

      {values.privacy === 'private' &&
      room.privacy === 'public' &&
      (store.messagesByRoom[room.id]?.length ?? 0) > 0 ? (
        <p
          role="alert"
          data-testid="edit-room-privacy-warning"
          className="rounded-lg border border-border bg-warning-bg px-3 py-2 text-xs text-warning-text"
        >
          Making this room private removes its existing public messages from
          the room; they cannot be re-encrypted.
        </p>
      ) : null}

      <RoomFormFields
        idPrefix="edit-room"
        values={values}
        errors={errors}
        onChange={update}
        showTopic
      />

      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            Cancel
          </Button>
        </DialogClose>
        <Button type="submit" data-testid="edit-room-save">
          Save changes
        </Button>
      </DialogFooter>
    </form>
  )
}

export function EditRoomModal() {
  const store = useAppStore()
  const room = store.ui.editRoomId
    ? store.rooms.find((item) => item.id === store.ui.editRoomId) ?? null
    : null

  if (!room) return null

  function close() {
    store.updateUi({ editRoomId: null })
  }

  return (
    <Dialog open onOpenChange={(next) => { if (!next) close() }}>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl"
        data-testid="edit-room-modal"
      >
        <DialogHeader>
          <DialogTitle>Edit room</DialogTitle>
          <DialogDescription>
            Update the name, description, and access rules for this room.
          </DialogDescription>
        </DialogHeader>
        <EditRoomForm key={room.id} room={room} onClose={close} />
      </DialogContent>
    </Dialog>
  )
}
