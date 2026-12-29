import { useEffect, useMemo } from 'react'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { HashIcon, PlusIcon, CompassIcon } from '@phosphor-icons/react'
import { Button } from '@better-river/ui/components/button'
import { useAppStore } from '#/lib/store'

export const Route = createFileRoute('/')({
  component: HomePage,
})

function HomePage() {
  const store = useAppStore()
  const navigate = useNavigate()
  const targetId = store.rooms[0]?.id ?? null
  const inviteCode = useMemo(() => {
    if (typeof window === 'undefined') return null
    const params = new URLSearchParams(window.location.search)
    return params.get('invitation') ?? params.get('code')
  }, [])
  const roomLink = useMemo(() => {
    if (typeof window === 'undefined') return null
    const params = new URLSearchParams(window.location.search)
    const fromSearch = params.get('room')
    if (fromSearch) return fromSearch
    const match = window.location.hash.match(/[?&]room=([^&#]+)/)
    if (!match?.[1]) return null
    try {
      return decodeURIComponent(match[1])
    } catch {
      return match[1]
    }
  }, [])

  useEffect(() => {
    if (roomLink) {
      navigate({ to: '/public-room', search: { room: roomLink }, replace: true })
      return
    }
    if (inviteCode) {
      navigate({ to: '/invites', replace: true })
      return
    }
    if (targetId) {
      navigate({ to: '/room/$roomId', params: { roomId: targetId }, replace: true })
    }
  }, [inviteCode, roomLink, targetId, navigate])

  if (targetId) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-text-muted">
        Opening room…
      </div>
    )
  }

  return (
    <div
      data-testid="home-empty"
      className="flex h-full min-h-0 flex-col items-center justify-center gap-3 bg-panel p-6 text-center"
    >
      <div className="flex size-12 items-center justify-center rounded-2xl bg-surface text-text-muted">
        <HashIcon className="size-6" aria-hidden="true" />
      </div>
      <h1 className="text-base font-semibold text-text">
        {store.loaded ? 'No rooms yet' : 'Loading your rooms…'}
      </h1>
      {store.loaded ? (
        <>
          <p className="max-w-sm text-sm text-text-muted">
            Create a new room or join one with an invite code. Rooms you are in
            appear here.
          </p>
          <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
            <Button
              type="button"
              onClick={() => store.updateUi({ createRoomOpen: true })}
              data-testid="home-create-room"
            >
              <PlusIcon className="size-4" aria-hidden="true" />
              New room
            </Button>
            <Button type="button" variant="outline" asChild>
              <Link to="/invites">
                <CompassIcon className="size-4" aria-hidden="true" />
                Join with invite code
              </Link>
            </Button>
          </div>
        </>
      ) : null}
      {store.connectionStatus === 'error' && store.connectionError ? (
        <p className="max-w-md text-xs text-danger-text">{store.connectionError}</p>
      ) : null}
    </div>
  )
}
