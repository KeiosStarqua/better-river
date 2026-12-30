import { useState, type FormEvent } from 'react'
import { useNavigate } from '@tanstack/react-router'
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
import {
  EMPTY_ROOM_FORM,
  RoomFormFields,
  validateRoomForm,
  type RoomFormErrors,
  type RoomFormValues,
} from './room-form-fields'

function CreateRoomForm({ onClose }: { onClose: () => void }) {
  const store = useAppStore()
  const navigate = useNavigate()
  const [values, setValues] = useState<RoomFormValues>(EMPTY_ROOM_FORM)
  const [errors, setErrors] = useState<RoomFormErrors>({})
  const [creating, setCreating] = useState(false)

  function update(patch: Partial<RoomFormValues>) {
    setValues((prev) => ({ ...prev, ...patch }))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const nextErrors = validateRoomForm(values)
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0 || creating) return

    const name = values.name.trim()
    setCreating(true)
    const roomId = await store.createRoom({
      name,
      description: values.description.trim(),
      privacy: values.privacy,
      admission: values.admission,
      maxMembers: values.maxMembers.trim() ? Number(values.maxMembers.trim()) : undefined,
      listed:
        values.privacy === 'public' &&
        values.admission !== 'invite_only' &&
        values.listed,
    })
    setCreating(false)
    if (!roomId) return
    onClose()
    store.selectRoom(roomId)
    store.setMobileView('chat')
    toast.success(`Room "${name}" created`)
    navigate({ to: '/room/$roomId', params: { roomId } })
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
        <RoomFormFields idPrefix="create-room" values={values} errors={errors} onChange={update} />
      </div>
      <DialogFooter className="mx-0 mb-0 shrink-0 rounded-none border-border bg-surface/30 px-5 py-3.5 sm:px-6">
        <DialogClose asChild>
          <Button type="button" variant="outline">
            Cancel
          </Button>
        </DialogClose>
        <Button type="submit" disabled={creating} data-testid="create-room-submit">
          {creating ? 'Creating…' : 'Create room'}
        </Button>
      </DialogFooter>
    </form>
  )
}

export function CreateRoomModal() {
  const store = useAppStore()
  const open = store.ui.createRoomOpen

  function close() {
    store.updateUi({ createRoomOpen: false })
  }

  return (
    <Dialog open={open} onOpenChange={(next) => store.updateUi({ createRoomOpen: next })}>
      <DialogContent
        className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl"
        data-testid="create-room-modal"
      >
        <DialogHeader className="shrink-0 gap-1.5 border-b border-border/60 pb-4 pl-5 pr-12 pt-5 sm:pl-6">
          <DialogTitle className="text-lg font-bold tracking-[-0.01em]">
            Create a room
          </DialogTitle>
          <DialogDescription className="text-sm leading-relaxed text-text-muted">
            Start a new conversation on Freenet. You can change these settings later.
          </DialogDescription>
        </DialogHeader>
        {open ? <CreateRoomForm onClose={close} /> : null}
      </DialogContent>
    </Dialog>
  )
}
