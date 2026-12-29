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
import { Label } from '@better-river/ui/components/label'
import { Textarea } from '@better-river/ui/components/textarea'
import { useAppStore } from '#/lib/store'
import { INVALID_INVITE_MESSAGE, extractInviteCode } from '#/components/invites/invite-code'

function JoinCodeForm({ onClose }: { onClose: () => void }) {
  const store = useAppStore()
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const extracted = extractInviteCode(code)
    if (!extracted) {
      setError(INVALID_INVITE_MESSAGE)
      return
    }
    store.receiveInvitationCode(extracted)
    onClose()
    toast.success('Invitation opened')
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="join-code-input">Invite code or link</Label>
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
        <Button type="submit" data-testid="join-code-submit">
          Continue
        </Button>
      </DialogFooter>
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
