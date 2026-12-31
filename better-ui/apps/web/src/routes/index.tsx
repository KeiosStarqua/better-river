import { useEffect, useMemo, useRef, useState } from 'react'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { HashIcon, PlusIcon, CompassIcon } from '@phosphor-icons/react'
import { toast } from 'sonner'
import { Button } from '@better-river/ui/components/button'
import { useAppStore } from '#/lib/store'
import { extractRoomKey, extractRoomReference } from '#/components/invites/invite-code'
import { BetterRiverRoomButton } from '#/components/rooms/better-river-room-button'

export const Route = createFileRoute('/')({
  component: HomePage,
})

function HomePage() {
  const store = useAppStore()
  const navigate = useNavigate()
  const [roomOpenFailed, setRoomOpenFailed] = useState(false)
  const roomJoinAttempted = useRef(false)
  const targetId = store.rooms[0]?.id ?? null
  const inviteCode = useMemo(() => {
    if (typeof window === 'undefined') return null
    const params = new URLSearchParams(window.location.search)
    return params.get('invitation') ?? params.get('code')
  }, [])
  // A Freenet share link (`freenet.org/open#<contract>/?room=<owner key>`)
  // puts the room address in the web app's URL/query; opened on Better River's
  // origin it opens or joins that public room.
  const roomLinkRef = useMemo(() => {
    if (typeof window === 'undefined') return null
    return extractRoomReference(window.location.href)
  }, [])
  const [roomLinkKey, setRoomLinkKey] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null
    return extractRoomKey(window.location.href)
  })
  const [roomLinkResolving, setRoomLinkResolving] = useState(
    Boolean(roomLinkRef && !roomLinkKey),
  )
  const { resolveRoomInput } = store
  useEffect(() => {
    if (!roomLinkResolving || !roomLinkRef || roomLinkKey) return
    let cancelled = false
    void resolveRoomInput(roomLinkRef).then((resolved) => {
      if (cancelled) return
      setRoomLinkResolving(false)
      if (resolved) setRoomLinkKey(resolved)
      else setRoomOpenFailed(true)
    })
    return () => {
      cancelled = true
    }
  }, [roomLinkRef, roomLinkResolving, roomLinkKey, resolveRoomInput])
  const linkedRoom = roomLinkKey
    ? store.rooms.find((room) => room.id === roomLinkKey)
    : null

  useEffect(() => {
    if (inviteCode) {
      navigate({ to: '/invites', replace: true })
      return
    }
    if (roomLinkKey) {
      if (linkedRoom) {
        store.selectRoom(linkedRoom.id)
        navigate({ to: '/room/$roomId', params: { roomId: linkedRoom.id }, replace: true })
        return
      }
      if (!store.loaded || roomJoinAttempted.current) return
      roomJoinAttempted.current = true
      void store.joinRoom(roomLinkKey).then((roomId) => {
        if (!roomId) {
          setRoomOpenFailed(true)
          return
        }
        store.selectRoom(roomId)
        store.setMobileView('chat')
        toast.success('Joined room')
        navigate({ to: '/room/$roomId', params: { roomId }, replace: true })
      })
      return
    }
    if (targetId) {
      navigate({ to: '/room/$roomId', params: { roomId: targetId }, replace: true })
    }
  }, [inviteCode, roomLinkKey, linkedRoom, targetId, store, navigate])

  if (
    targetId ||
    roomLinkResolving ||
    (roomLinkKey && !roomOpenFailed && !linkedRoom)
  ) {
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
            New here? Join the Better River room to meet the community, or
            create your own room and invite people with a code.
          </p>
          <div className="mt-1 flex w-full max-w-sm flex-col items-center gap-2 rounded-xl border border-border bg-surface/50 px-4 py-4">
            <p className="text-sm font-semibold text-text">Better River room</p>
            <p className="text-sm text-text-muted">
              Chat with other Better River users and see how rooms work.
            </p>
            <BetterRiverRoomButton
              testId="home-join-better-river-room"
              className="mt-1"
            />
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
            <Button
              type="button"
              variant="outline"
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
    </div>
  )
}
