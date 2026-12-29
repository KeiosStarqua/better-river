import { useEffect, useMemo, useState } from 'react'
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
import { toast } from 'sonner'
import { copyToClipboard } from './clipboard'
import { MemberAvatar } from './member-avatar'

function inviteSuffix(value: string): string {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

export function InviteMemberModal() {
  const store = useAppStore()
  const open = store.ui.inviteMemberOpen
  const [tab, setTab] = useState<'link' | 'code'>('link')

  const room =
    store.rooms.find((item) => item.id === store.activeRoomId) ?? store.rooms[0] ?? null

  const invite = useMemo(() => {
    const code = `river-invite-${inviteSuffix(room?.id ?? '')}`
    const origin = typeof window !== 'undefined' ? window.location.origin : ''
    return { code, link: `${origin}/invites?code=${code}` }
  }, [room?.id])

  useEffect(() => {
    if (open) setTab('link')
  }, [open])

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
            <p className="mt-0.5 text-[11px] text-text-muted">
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

        {tab === 'link' ? (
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

        <p className="text-sm text-text-muted">
          {restricted
            ? `Anyone with this link can join ${room.name}. Only share it with people you trust.`
            : `Share this link so people can find and join ${room.name}.`}
        </p>

        <p className="flex items-start gap-1.5 text-xs text-text-muted">
          <InfoIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>
            Invites are tied to your identity @{store.identity.shortHandle} and
            this room in this mock client.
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
