import { useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { UsersThreeIcon } from '@phosphor-icons/react'
import { toast } from 'sonner'
import { Button } from '@better-river/ui/components/button'
import { useAppStore } from '#/lib/store'

/** Better River's own public room, offered from the empty states. */
export const BETTER_RIVER_ROOM_ID = '5dkxT5HWk7JnuKvGq4P7oTXoV4jNr5esS9VU6AqvEhgJ'

export function BetterRiverRoomButton({
  size = 'default',
  variant = 'default',
  className,
  testId,
}: {
  size?: 'default' | 'sm' | 'lg'
  variant?: 'default' | 'outline'
  className?: string
  testId: string
}) {
  const store = useAppStore()
  const navigate = useNavigate()
  const [joining, setJoining] = useState(false)
  const phase =
    store.join?.ownerId === BETTER_RIVER_ROOM_ID ? store.join.phase : null
  const busy = joining || phase !== null

  async function handleJoin() {
    const existing = store.rooms.find((room) => room.id === BETTER_RIVER_ROOM_ID)
    if (existing) {
      store.selectRoom(existing.id)
      store.setMobileView('chat')
      void navigate({ to: '/room/$roomId', params: { roomId: existing.id } })
      return
    }
    if (busy) return
    setJoining(true)
    const roomId = await store.joinRoom(BETTER_RIVER_ROOM_ID)
    if (!roomId) {
      setJoining(false)
      return
    }
    store.selectRoom(roomId)
    store.setMobileView('chat')
    toast.success('Joined the Better River room')
    void navigate({ to: '/room/$roomId', params: { roomId } })
  }

  return (
    <Button
      type="button"
      size={size}
      variant={variant}
      className={className}
      disabled={busy}
      onClick={() => void handleJoin()}
      data-testid={testId}
    >
      <UsersThreeIcon className="size-4" aria-hidden="true" />
      {busy
        ? phase === 'solving'
          ? 'Proving work…'
          : 'Joining…'
        : 'Join Better River room'}
    </Button>
  )
}
