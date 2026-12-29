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
import { INVALID_INVITE_MESSAGE, extractInviteCode } from '#/components/invites/invite-code'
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
    const extracted = extractInviteCode(code)
    if (!extracted) {
      setError(INVALID_INVITE_MESSAGE)
      return
    }
    if (joining) return
    setJoining(true)
    const roomId = await store.acceptInvitationCode(extracted)
    setJoining(false)
    if (!roomId) {
      setError('Could not join that room. Check the invite code and try again.')
      return
    }
    onClose()
    store.selectRoom(roomId)
    store.setMobileView('chat')
    toast.success('Joined room')
    navigate({ to: '/room/$roomId', params: { roomId } })
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="join-code-input">Invite code or link</Label>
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
          placeholder="river-invite-… or a link containing it"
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
            Paste the full invitation link or just the code starting with{' '}
            <span className="font-mono">river-invite-</span>.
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
          <DialogTitle>Join with an invite code</DialogTitle>
          <DialogDescription>
            Paste an invitation link or code that someone shared with you.
          </DialogDescription>
        </DialogHeader>
        {open ? <JoinCodeForm onClose={close} /> : null}
      </DialogContent>
    </Dialog>
  )
}
