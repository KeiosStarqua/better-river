import { useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { toast } from 'sonner'
import {
  CheckIcon,
  ClockIcon,
  CopyIcon,
  UsersIcon,
  XIcon,
} from '@phosphor-icons/react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@better-river/ui/components/dialog'
import { Button } from '@better-river/ui/components/button'
import { Input } from '@better-river/ui/components/input'
import { Label } from '@better-river/ui/components/label'
import { useAppStore } from '#/lib/store'
import { avatarStyle, compactNumber, formatRelative, hueForName, initials } from '#/lib/format'
import { copyText } from './clipboard'

export function ReceiveInvitationModal() {
  const store = useAppStore()
  const navigate = useNavigate()
  const invitation = store.ui.receiveInvitation
  const currentName = store.identity.displayName.trim()
  const [nickname, setNickname] = useState(() =>
    currentName && !['You', 'Not signed in', 'unknown', 'Member'].includes(currentName)
      ? currentName
      : '',
  )
  if (!invitation) return null

  function close() {
    store.updateUi({ receiveInvitation: null })
  }

  async function handleAccept() {
    if (!invitation) return
    const roomId = await store.acceptInvitation(invitation.id, nickname.trim())
    if (!roomId) return
    store.updateUi({ receiveInvitation: null })
    store.selectRoom(roomId)
    store.setMobileView('chat')
    toast.success(`Joined ${invitation.roomName}`)
    navigate({ to: '/room/$roomId', params: { roomId } })
  }

  function handleDecline() {
    if (!invitation) return
    store.declineInvitation(invitation.id)
    store.updateUi({ receiveInvitation: null })
    toast('Invitation declined')
  }

  return (
    <Dialog open onOpenChange={(next) => { if (!next) close() }}>
      <DialogContent className="sm:max-w-md" data-testid="receive-invitation-modal">
        <DialogHeader>
          <DialogTitle>Room invitation</DialogTitle>
          <DialogDescription>You've been invited to join this room on Better River.</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <div
              className="grid size-12 shrink-0 place-items-center rounded-full text-sm font-semibold"
              style={avatarStyle(hueForName(invitation.roomName))}
              aria-hidden="true"
            >
              {initials(invitation.roomName)}
            </div>
            <div className="min-w-0">
              <h3 className="truncate text-lg font-semibold tracking-tight text-text">
                {invitation.roomName}
              </h3>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-muted">
                <span className="inline-flex items-center gap-1">
                  <UsersIcon size={13} aria-hidden="true" />
                  {compactNumber(invitation.memberCount)} members
                </span>
                <span className="inline-flex items-center gap-1">
                  <ClockIcon size={13} aria-hidden="true" />
                  {formatRelative(invitation.timestamp)}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-lg border border-border bg-surface/40 p-3">
            <div
              className="grid size-9 shrink-0 place-items-center rounded-full text-xs font-semibold"
              style={avatarStyle(invitation.inviterHue)}
              aria-hidden="true"
            >
              {initials(invitation.inviterName)}
            </div>
            <p className="min-w-0 flex-1 text-sm text-text-muted">
              Invited by <span className="font-medium text-text">{invitation.inviterName}</span>
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="receive-invitation-nickname" className="text-xs text-text-muted">
              Your display name in this room
            </Label>
            <Input
              id="receive-invitation-nickname"
              data-testid="receive-invitation-nickname"
              value={nickname}
              onChange={(event) => setNickname(event.target.value)}
              placeholder="Leave blank for a generated name"
            />
          </div>

          <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface/50 py-1.5 pr-1.5 pl-3">
            <code className="truncate font-mono text-xs text-text-muted">{invitation.code}</code>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Copy invite code"
              title="Copy invite code"
              data-testid="receive-invitation-copy"
              onClick={() => copyText(invitation.code, 'Invite code copied')}
            >
              <CopyIcon />
            </Button>
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={handleDecline}
            data-testid="receive-invitation-decline"
          >
            <XIcon />
            Decline
          </Button>
          <Button
            type="button"
            onClick={handleAccept}
            data-testid="receive-invitation-accept"
          >
            <CheckIcon />
            Accept invitation
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
