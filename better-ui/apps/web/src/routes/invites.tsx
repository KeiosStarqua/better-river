import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { toast } from 'sonner'
import {
  ArrowRightIcon,
  EnvelopeSimpleIcon,
  TicketIcon,
} from '@phosphor-icons/react'
import { Button } from '@better-river/ui/components/button'
import { Label } from '@better-river/ui/components/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@better-river/ui/components/tabs'
import { Textarea } from '@better-river/ui/components/textarea'
import { useAppStore } from '#/lib/store'
import {
  HistoryInvitationCard,
  PendingInvitationCard,
} from '#/components/invites/invitation-card'
import {
  INVALID_INVITE_MESSAGE,
  extractInviteCode,
  extractRoomKey,
  extractRoomReference,
} from '#/components/invites/invite-code'
import { QrScanDialog, qrScanSupported } from '#/components/invites/qr-scan-dialog'

export const Route = createFileRoute('/invites')({
  component: InvitesPage,
})

function InvitesPage() {
  const store = useAppStore()
  const navigate = useNavigate()
  const [tab, setTab] = useState<'pending' | 'history'>('pending')
  const [codeInput, setCodeInput] = useState('')
  const [codeError, setCodeError] = useState<string | null>(null)
  const [scanOpen, setScanOpen] = useState(false)
  const [canScan, setCanScan] = useState(false)

  useEffect(() => {
    setCanScan(qrScanSupported())
  }, [])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const fromUrl = params.get('invitation') ?? params.get('code')
    if (fromUrl) setCodeInput(fromUrl)
  }, [])

  const pending = useMemo(
    () => store.invitations.filter((invitation) => invitation.status === 'pending'),
    [store.invitations],
  )
  const history = useMemo(
    () =>
      store.invitations
        .filter((invitation) => invitation.status !== 'pending')
        .sort((a, b) => b.timestamp - a.timestamp),
    [store.invitations],
  )

  async function handleOpenInvitation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const roomKey = extractRoomKey(codeInput)
    const roomRef = roomKey ? null : extractRoomReference(codeInput)
    const code = roomKey || roomRef ? null : extractInviteCode(codeInput)
    if (!roomKey && !roomRef && !code) {
      setCodeError(INVALID_INVITE_MESSAGE)
      return
    }
    setCodeError(null)
    const resolvedKey = roomKey ?? (roomRef ? await store.resolveRoomInput(roomRef) : null)
    if (roomKey || roomRef) {
      if (!resolvedKey) {
        setCodeError('Could not resolve that room link or short handle.')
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
      : await store.acceptInvitationCode(code!)
    if (!roomId) {
      setCodeError('Could not open that room. Check the invite code, link, or room ID and try again.')
      return
    }
    setCodeInput('')
    store.selectRoom(roomId)
    store.setMobileView('chat')
    toast.success(alreadyJoined ? 'Opened room' : 'Joined room')
    navigate({ to: '/room/$roomId', params: { roomId } })
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto">
      <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="inline-flex items-center gap-1.5 text-xs font-medium tracking-wide text-link uppercase">
              <EnvelopeSimpleIcon size={14} aria-hidden="true" />
              Inbox
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight text-text">Invitations</h1>
              {pending.length > 0 ? (
                <span
                  className="inline-flex items-center rounded-full bg-accent-soft px-2 py-0.5 text-xs font-medium text-link"
                  data-testid="invites-pending-count"
                >
                  {pending.length} pending
                </span>
              ) : null}
            </div>
            <p className="mt-1 max-w-xl text-sm text-text-muted">
              Invitations to private and invite-only rooms on Freenet.
            </p>
          </div>
        </header>

        <Tabs
          value={tab}
          onValueChange={(value) => setTab(value as 'pending' | 'history')}
          className="mt-6 gap-4"
        >
          <TabsList className="w-full sm:w-auto">
            <TabsTrigger value="pending" className="flex-1 sm:flex-none sm:px-3" data-testid="invites-tab-pending">
              Pending
              {pending.length > 0 ? (
                <span className="ml-1 inline-flex min-w-4 items-center justify-center rounded-full bg-accent-soft px-1 text-[12px] font-medium text-link">
                  {pending.length}
                </span>
              ) : null}
            </TabsTrigger>
            <TabsTrigger value="history" className="flex-1 sm:flex-none sm:px-3" data-testid="invites-tab-history">
              History
            </TabsTrigger>
          </TabsList>

          <TabsContent value="pending" className="mt-0">
            {pending.length > 0 ? (
              <div className="flex flex-col gap-3">
                {pending.map((invitation) => (
                  <PendingInvitationCard key={invitation.id} invitation={invitation} />
                ))}
              </div>
            ) : (
              <div
                className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-panel px-6 py-12 text-center"
                data-testid="invites-empty"
              >
                <div className="grid size-11 place-items-center rounded-full bg-surface text-text-muted" aria-hidden="true">
                  <EnvelopeSimpleIcon size={20} />
                </div>
                <h2 className="text-sm font-semibold text-text">No pending invitations</h2>
                <p className="max-w-sm text-sm text-text-muted">
                  When someone invites you to a room it will appear here. You can also paste an
                  invite code or link below.
                </p>
              </div>
            )}
          </TabsContent>

          <TabsContent value="history" className="mt-0">
            {history.length > 0 ? (
              <div className="flex flex-col gap-2">
                {history.map((invitation) => (
                  <HistoryInvitationCard key={invitation.id} invitation={invitation} />
                ))}
              </div>
            ) : (
              <div
                className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-panel px-6 py-12 text-center"
                data-testid="invites-history-empty"
              >
                <div className="grid size-11 place-items-center rounded-full bg-surface text-text-muted" aria-hidden="true">
                  <TicketIcon size={20} />
                </div>
                <h2 className="text-sm font-semibold text-text">No invitation history yet</h2>
                <p className="max-w-sm text-sm text-text-muted">
                  Accepted and declined invitations will be listed here.
                </p>
              </div>
            )}
          </TabsContent>
        </Tabs>

        <section
          className="mt-6 rounded-xl border border-border bg-panel p-4 sm:p-5"
          aria-labelledby="invite-code-heading"
        >
          <div className="flex items-start gap-3">
            <div className="grid size-9 shrink-0 place-items-center rounded-full bg-accent-soft text-link" aria-hidden="true">
              <TicketIcon size={18} />
            </div>
            <div className="min-w-0">
              <h2 id="invite-code-heading" className="text-sm font-semibold text-text">
                Have an invite code, link, or room ID?
              </h2>
              <p className="mt-1 text-sm text-text-muted">
                Paste an invite link, a code that starts with{' '}
                <span className="font-mono text-xs">river-invite-</span>, or a room ID to open it.
              </p>
            </div>
          </div>

          <form onSubmit={handleOpenInvitation} noValidate className="mt-4 flex flex-col gap-2">
            <Label htmlFor="invite-code-input" className="sr-only">
              Invite code, link, or room ID
            </Label>
            <Textarea
              id="invite-code-input"
              value={codeInput}
              onChange={(event) => {
                setCodeInput(event.target.value)
                if (codeError) setCodeError(null)
              }}
              placeholder="river-invite-…, room link, or room ID"
              rows={2}
              className="font-mono text-sm"
              aria-invalid={Boolean(codeError)}
              aria-describedby={codeError ? 'invite-code-error' : undefined}
              data-testid="invite-code-input"
            />
            {codeError ? (
              <p id="invite-code-error" role="alert" className="text-xs text-danger-text">
                {codeError}
              </p>
            ) : null}
            <div className="flex justify-end gap-2">
              {canScan ? (
                <Button
                  type="button"
                  variant="outline"
                  data-testid="invite-code-scan-button"
                  onClick={() => setScanOpen(true)}
                >
                  Scan QR code
                </Button>
              ) : null}
              <Button type="submit" data-testid="open-invitation-button">
                Open invitation
                <ArrowRightIcon />
              </Button>
            </div>
          </form>
          <QrScanDialog
            open={scanOpen}
            onOpenChange={setScanOpen}
            onCode={(value) => {
              setCodeInput(value)
              setCodeError(null)
            }}
          />
        </section>
      </div>
    </div>
  )
}
