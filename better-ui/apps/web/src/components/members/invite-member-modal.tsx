import { useEffect, useState } from 'react'
import { CopyIcon, InfoIcon } from '@phosphor-icons/react'
import SegmentedControl from '@better-river/ui/components/arc/segmented-control/segmented-control'
import { Button } from '@better-river/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@better-river/ui/components/dialog'
import { Input } from '@better-river/ui/components/input'
import { Label } from '@better-river/ui/components/label'
import { admissionLabel, privacyLabel } from '#/lib/format'
import { useAppStore } from '#/lib/store'
import { bridgeApi } from '@better-river/client'
import { toast } from 'sonner'
import { copyToClipboard } from './clipboard'
import { MemberAvatar } from './member-avatar'
import { InviteQr } from '#/components/invites/invite-qr'

export function InviteMemberModal() {
  const store = useAppStore()
  const open = store.ui.inviteMemberOpen
  const [tab, setTab] = useState<'link' | 'code'>('link')

  const room =
    store.rooms.find((item) => item.id === store.activeRoomId) ?? store.rooms[0] ?? null

  const [invite, setInvite] = useState<{ code: string; link: string } | null>(null)
  const [inviteError, setInviteError] = useState<string | null>(null)
  const [loadingInvite, setLoadingInvite] = useState(false)

  useEffect(() => {
    if (open) setTab('link')
  }, [open])

  useEffect(() => {
    if (!open || !room) return
    let cancelled = false
    setInvite(null)
    setInviteError(null)
    setLoadingInvite(true)
    bridgeApi
      .createInvitation(room.id)
      .then((code) => {
        if (cancelled) return
        const base = `${window.location.origin}${window.location.pathname}`
        setInvite({ code, link: `${base}?invitation=${encodeURIComponent(code)}` })
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setInviteError(err instanceof Error ? err.message : String(err))
      })
      .finally(() => {
        if (!cancelled) setLoadingInvite(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, room?.id])

  if (!room) return null

  const close = () => store.updateUi({ inviteMemberOpen: false })

  const handleCopy = async (value: string) => {
    const ok = await copyToClipboard(value)
    if (ok) toast.success('Copied to clipboard')
    else toast.error('Could not copy to clipboard')
  }

  const restricted = room.privacy === 'private' || room.admission === 'invite_only'

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close()
      }}
    >
      <DialogContent className="sm:max-w-md" data-testid="invite-member-modal">
        <DialogHeader>
          <DialogTitle>Invite to {room.name}</DialogTitle>
          <DialogDescription>
            Share a link or an invite code to bring someone into this room.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center gap-3 rounded-lg border border-border bg-surface/40 p-3">
          <MemberAvatar name={room.name} hue={room.avatarHue} size="md" />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-text">{room.name}</p>
            <p className="mt-0.5 text-[12px] text-text-muted">
              {privacyLabel(room.privacy)}
              <span className="mx-1.5" aria-hidden="true">
                ·
              </span>
              {admissionLabel(room.admission)}
            </p>
          </div>
        </div>

        <SegmentedControl
          options={[
            { value: 'link', label: 'Link' },
            { value: 'code', label: 'Code' },
          ]}
          value={tab}
          onValueChange={(value) => setTab(value === 'code' ? 'code' : 'link')}
          label="Invite format"
          fullWidth
        />

        {inviteError ? (
          <p role="alert" className="text-sm text-danger-text">
            Could not create an invitation: {inviteError}
          </p>
        ) : loadingInvite || !invite ? (
          <p className="text-sm text-text-muted">Creating invitation…</p>
        ) : tab === 'link' ? (
          <div className="space-y-1.5">
            <Label
              htmlFor="invite-link-field"
              className="text-xs text-text-muted"
            >
              Invite link
            </Label>
            <div className="flex items-center gap-2">
              <Input
                id="invite-link-field"
                readOnly
                value={invite.link}
                onFocus={(event) => event.currentTarget.select()}
                className="font-mono text-xs"
              />
              <Button
                type="button"
                variant="outline"
                className="shrink-0 gap-1.5"
                data-testid="invite-link-copy"
                onClick={() => handleCopy(invite.link)}
              >
                <CopyIcon className="size-4" aria-hidden="true" />
                Copy
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-1.5">
            <Label
              htmlFor="invite-code-field"
              className="text-xs text-text-muted"
            >
              Invite code
            </Label>
            <div className="flex items-center gap-2">
              <Input
                id="invite-code-field"
                readOnly
                value={invite.code}
                onFocus={(event) => event.currentTarget.select()}
                className="font-mono text-xs"
              />
              <Button
                type="button"
                variant="outline"
                className="shrink-0 gap-1.5"
                data-testid="invite-code-copy"
                onClick={() => handleCopy(invite.code)}
              >
                <CopyIcon className="size-4" aria-hidden="true" />
                Copy
              </Button>
            </div>
          </div>
        )}

        {invite ? (
          <div className="flex flex-col items-center gap-2 rounded-lg border border-border bg-surface/30 p-3 text-center">
            <span className="text-sm font-medium text-text">QR code</span>
            <p className="text-xs text-text-muted">
              Have the other person open Enter Invite Code and tap Scan QR code.
              This is the same single-use code as above.
            </p>
            <InviteQr code={invite.code} />
          </div>
        ) : null}

        <p className="text-sm text-text-muted">
          {restricted
            ? `Anyone with this link can join ${room.name}. Only share it with people you trust.`
            : `Share this link so people can find and join ${room.name}.`}
        </p>

        <p className="flex items-start gap-1.5 text-xs text-text-muted">
          <InfoIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>
            This invite is a bearer credential: anyone with the link or code can
            join this room as one new member. Share it only with people you
            trust.
          </span>
        </p>

        <DialogFooter>
          <Button
            variant="outline"
            data-testid="invite-member-close"
            onClick={close}
          >
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
