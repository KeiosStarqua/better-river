import { useEffect, useState, type FormEvent } from 'react'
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
import { Label } from '@better-river/ui/components/label'
import { Textarea } from '@better-river/ui/components/textarea'
import { useAppStore } from '#/lib/store'
import {
  INVALID_INVITE_MESSAGE,
  extractInviteCode,
  extractRoomKey,
  extractRoomReference,
} from '#/components/invites/invite-code'
import { QrScanDialog, qrScanSupported } from '#/components/invites/qr-scan-dialog'

function JoinCodeForm({ onClose }: { onClose: () => void }) {
  const store = useAppStore()
  const navigate = useNavigate()
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [joining, setJoining] = useState(false)
  const [scanOpen, setScanOpen] = useState(false)
  const [canScan, setCanScan] = useState(false)

  useEffect(() => {
    setCanScan(qrScanSupported())
  }, [])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const roomKey = extractRoomKey(code)
    const roomRef = roomKey ? null : extractRoomReference(code)
    const extracted = roomKey || roomRef ? null : extractInviteCode(code)
    if (!roomKey && !roomRef && !extracted) {
      setError(INVALID_INVITE_MESSAGE)
      return
    }
    if (joining) return
    setJoining(true)
    const resolvedKey = roomKey ?? (roomRef ? await store.resolveRoomInput(roomRef) : null)
    if (roomKey || roomRef) {
      if (!resolvedKey) {
        setJoining(false)
        setError('Could not resolve that room link or short handle.')
        return
      }
    }
    const alreadyJoined = Boolean(
      resolvedKey && store.rooms.some((room) => room.id === resolvedKey),
    )
    const roomId = resolvedKey
      ? alreadyJoined
        ? resolvedKey
        : await store.joinRoom(resolvedKey)
      : await store.acceptInvitationCode(extracted!)
    setJoining(false)
    if (!roomId) {
      setError('Could not open that room. Check the invite code, link, or room ID and try again.')
      return
    }
    onClose()
    store.selectRoom(roomId)
    store.setMobileView('chat')
    toast.success(alreadyJoined ? 'Opened room' : 'Joined room')
    navigate({ to: '/room/$roomId', params: { roomId } })
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="join-code-input">Invite code, link, or room ID</Label>
          {canScan ? (
            <Button
              type="button"
              variant="outline"
              size="xs"
              data-testid="join-code-scan-button"
              onClick={() => setScanOpen(true)}
            >
              Scan QR code
            </Button>
          ) : null}
        </div>
        <Textarea
          id="join-code-input"
          value={code}
          onChange={(event) => {
            setCode(event.target.value)
            if (error) setError(null)
          }}
          placeholder="river-invite-…, room link, or room ID"
          rows={3}
          className="font-mono text-sm"
          aria-invalid={Boolean(error)}
          aria-describedby={error ? 'join-code-error' : undefined}
          data-testid="join-code-input"
          autoFocus
        />
        {error ? (
          <p id="join-code-error" role="alert" className="text-xs text-danger-text">
            {error}
          </p>
        ) : (
          <p className="text-xs text-text-muted">
            Paste an invite code or link, a public room link containing{' '}
            <span className="font-mono">?room=</span>, or a room ID.
          </p>
        )}
      </div>
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            Cancel
          </Button>
        </DialogClose>
        <Button type="submit" disabled={joining} data-testid="join-code-submit">
          {joining ? 'Joining…' : 'Continue'}
        </Button>
      </DialogFooter>
      <QrScanDialog
        open={scanOpen}
        onOpenChange={setScanOpen}
        onCode={(value) => {
          setCode(value)
          if (error) setError(null)
        }}
      />
    </form>
  )
}

export function JoinWithCodeModal() {
  const store = useAppStore()
  const open = store.ui.joinWithCodeOpen

  function close() {
    store.updateUi({ joinWithCodeOpen: false })
  }

  return (
    <Dialog open={open} onOpenChange={(next) => store.updateUi({ joinWithCodeOpen: next })}>
      <DialogContent className="sm:max-w-md" data-testid="join-with-code-modal">
        <DialogHeader>
          <DialogTitle>Join or open a room</DialogTitle>
          <DialogDescription>
            Paste an invitation, a room link, or a room ID.
          </DialogDescription>
        </DialogHeader>
        {open ? <JoinCodeForm onClose={close} /> : null}
      </DialogContent>
    </Dialog>
  )
}
