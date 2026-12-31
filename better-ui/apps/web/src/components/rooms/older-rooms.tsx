import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@better-river/ui/components/button'
import { useAppStore } from '#/lib/store'

function statusLine(status: string, error: string | null): string | null {
  switch (status) {
    case 'looking':
      return 'Looking for rooms from older versions…'
    case 'found':
      return 'An older version of Better River left data on this node. Any rooms in it are added to your list.'
    case 'nothing':
      return 'No older version of Better River has data on this node.'
    case 'failed':
      return error || 'The look did not finish. Try again in a moment.'
    default:
      return null
  }
}

function offerLine(oldName: string, roomName: string, currentName?: string | null): string {
  const old = oldName
    ? `You were “${oldName}” in ${roomName} before.`
    : `You had another identity in ${roomName} before.`
  return currentName ? `${old} You are “${currentName}” now.` : old
}

export function OlderRooms({ offerButton = true }: { offerButton?: boolean }) {
  const store = useAppStore()
  const { status, offers, error } = store.archivedRooms
  const [busy, setBusy] = useState<string | null>(null)
  const line = statusLine(status, error)
  if (!offerButton && !line && offers.length === 0) return null

  const handleSwitch = async (roomId: string, identityId: string, oldName: string) => {
    setBusy(identityId)
    const ok = await store.switchIdentityForRoom(roomId, identityId)
    setBusy(null)
    if (!ok) return
    store.dismissOlderOffer(roomId, identityId)
    toast.success(`Switched to ${oldName}`)
  }

  return (
    <div
      data-testid="older-rooms"
      className="mt-2 flex shrink-0 flex-col gap-2 px-2 pb-2"
    >
      {offers.map((offer) => (
        <div
          key={`${offer.roomId}:${offer.identityId}`}
          data-testid="older-identity-offer"
          className="rounded-lg border border-border bg-panel p-2.5 text-xs text-text"
        >
          <p>{offerLine(offer.oldName, offer.roomName, offer.currentName)}</p>
          <p className="mt-1 text-text-muted">
            If you switch, Better River keeps your current identity, with the
            direct messages you sent under it. To switch back, look for rooms
            from older versions again. Close Better River in other tabs, and
            the River desktop app, first.
          </p>
          <div className="mt-2 flex gap-2">
            <Button
              type="button"
              size="xs"
              data-testid="older-identity-switch"
              disabled={busy !== null}
              onClick={() =>
                void handleSwitch(offer.roomId, offer.identityId, offer.oldName)
              }
            >
              Use the old identity
            </Button>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              data-testid="older-identity-decline"
              disabled={busy !== null}
              onClick={() => store.dismissOlderOffer(offer.roomId, offer.identityId)}
            >
              Keep the current one
            </Button>
          </div>
        </div>
      ))}
      {line ? (
        <p
          data-testid="older-rooms-status"
          role="status"
          className="px-1 text-center text-xs text-text-muted"
        >
          {line}
        </p>
      ) : null}
      {offerButton ? (
        <button
          type="button"
          data-testid="older-rooms-button"
          disabled={status === 'looking'}
          onClick={() => store.lookOlderRooms()}
          className="inline-flex min-h-11 w-full items-center justify-center rounded-lg px-3 py-1 text-xs text-text-muted transition-colors hover:text-text disabled:opacity-50 md:min-h-0"
        >
          Look for rooms from older versions
        </button>
      ) : null}
    </div>
  )
}
