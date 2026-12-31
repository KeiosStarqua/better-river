import { useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { CheckIcon, EnvelopeSimpleIcon, WarningCircleIcon } from '@phosphor-icons/react'
import { toast } from 'sonner'
import { Button } from '@better-river/ui/components/button'
import { cn } from '@better-river/ui/lib/utils'
import { useAppStore } from '#/lib/store'
import type { DmMessage } from '#/lib/types'

export function DmInviteCard({
  message,
  isSelf = false,
}: {
  message: DmMessage
  isSelf?: boolean
}) {
  const store = useAppStore()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const invite = message.invite
  if (!invite) return null
  const sent = Boolean(invite.sent) || message.kind === 'invite_sent'
  const roomName =
    invite.roomName ||
    store.rooms.find((room) => room.id === invite.roomId)?.name ||
    'a room'
  const alreadyMember = Boolean(
    invite.roomId && store.rooms.some((room) => room.id === invite.roomId),
  )
  const canAccept = !sent && !alreadyMember && Boolean(invite.code) && !busy

  const handleAccept = async () => {
    if (!invite.code || busy) return
    setBusy(true)
    const roomId = await store.acceptInvitationCode(invite.code)
    setBusy(false)
    if (!roomId) return
    store.selectRoom(roomId)
    store.setMobileView('chat')
    toast.success(`Joined ${roomName}`)
    void navigate({ to: '/room/$roomId', params: { roomId } })
  }

  return (
    <div
      data-testid={sent ? 'dm-sent-invite-card' : 'dm-invite-card'}
      className={cn(
        'max-w-[78%] rounded-2xl border p-3 text-sm text-text',
        isSelf ? 'border-bubble-self/50 bg-accent-soft' : 'border-border bg-surface',
      )}
    >
      <div className="flex items-start gap-2">
        <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-link">
          <EnvelopeSimpleIcon className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="font-medium">
            {sent ? `Invitation sent to ${roomName}` : `Invitation to ${roomName}`}
          </p>
          {invite.personalMessage ? (
            <p className="mt-1 whitespace-pre-wrap break-words text-sm text-text-secondary">
              {invite.personalMessage}
            </p>
          ) : null}
          {!sent && !invite.code ? (
            <p className="mt-2 inline-flex items-center gap-1 text-xs text-danger-text">
              <WarningCircleIcon className="size-3.5" aria-hidden="true" />
              This invitation is missing its code.
            </p>
          ) : null}
        </div>
      </div>
      {!sent ? (
        <div className="mt-3">
          {alreadyMember ? (
            <p className="text-xs text-text-muted">Already a member</p>
          ) : (
            <Button
              type="button"
              size="sm"
              className="gap-1.5"
              disabled={!canAccept}
              data-testid="dm-invite-accept"
              onClick={() => void handleAccept()}
            >
              <CheckIcon className="size-3.5" aria-hidden="true" />
              {busy ? 'Joining…' : 'Accept invitation'}
            </Button>
          )}
        </div>
      ) : null}
    </div>
  )
}
