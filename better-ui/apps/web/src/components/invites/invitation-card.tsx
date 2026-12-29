import { useNavigate } from '@tanstack/react-router'
import { toast } from 'sonner'
import { CheckIcon, ClockIcon, CopyIcon, UsersIcon } from '@phosphor-icons/react'
import { Button } from '@better-river/ui/components/button'
import { useAppStore } from '#/lib/store'
import type { Invitation } from '#/lib/types'
import { avatarStyle, compactNumber, formatRelative, initials } from '#/lib/format'
import { copyText } from './clipboard'

export function PendingInvitationCard({ invitation }: { invitation: Invitation }) {
  const store = useAppStore()
  const navigate = useNavigate()

  async function handleAccept() {
    const roomId = await store.acceptInvitation(invitation.id)
    if (!roomId) return
    store.selectRoom(roomId)
    store.setMobileView('chat')
    toast.success(`Joined ${invitation.roomName}`)
    navigate({ to: '/room/$roomId', params: { roomId } })
  }

  function handleDecline() {
    store.declineInvitation(invitation.id)
    toast('Invitation declined')
  }

  return (
    <article
      className="flex flex-col gap-3 rounded-xl border border-border bg-panel p-4"
      data-testid={`invitation-card-${invitation.id}`}
    >
      <div className="flex items-start gap-3">
        <div
          className="grid size-10 shrink-0 place-items-center rounded-full text-sm font-semibold"
          style={avatarStyle(invitation.inviterHue)}
          aria-hidden="true"
        >
          {initials(invitation.inviterName)}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-text-muted">
            <span className="font-medium text-text">{invitation.inviterName}</span> invited you to
          </p>
          <h3 className="mt-0.5 truncate text-base font-semibold text-text">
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

      <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface/50 py-1.5 pr-1.5 pl-3">
        <code className="truncate font-mono text-xs text-text-muted">{invitation.code}</code>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Copy invite code"
          title="Copy invite code"
          data-testid={`invitation-copy-${invitation.id}`}
          onClick={() => copyText(invitation.code, 'Invite code copied')}
        >
          <CopyIcon />
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" onClick={handleAccept} data-testid={`invitation-accept-${invitation.id}`}>
          <CheckIcon />
          Accept
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={handleDecline}
          data-testid={`invitation-decline-${invitation.id}`}
        >
          Decline
        </Button>
      </div>
    </article>
  )
}

export function HistoryInvitationCard({ invitation }: { invitation: Invitation }) {
  const accepted = invitation.status === 'accepted'
  return (
    <article
      className="flex items-center gap-3 rounded-xl border border-border bg-panel p-3.5"
      data-testid={`invitation-history-${invitation.id}`}
    >
      <div
        className="grid size-9 shrink-0 place-items-center rounded-full text-xs font-semibold"
        style={avatarStyle(invitation.inviterHue)}
        aria-hidden="true"
      >
        {initials(invitation.inviterName)}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-text">{invitation.roomName}</p>
        <p className="truncate text-xs text-text-muted">
          Invited by {invitation.inviterName} · {formatRelative(invitation.timestamp)}
        </p>
      </div>
      <span
        className={[
          'inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-medium',
          accepted
            ? 'bg-success-bg text-success-text'
            : 'bg-surface text-text-muted',
        ].join(' ')}
      >
        {accepted ? 'Accepted' : 'Declined'}
      </span>
    </article>
  )
}
