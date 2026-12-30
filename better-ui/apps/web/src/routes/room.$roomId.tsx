import { useCallback, useEffect } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowLeftIcon, HashIcon } from '@phosphor-icons/react'
import { ConversationLoading } from '#/components/conversation/conversation-loading'
import { MessageInput } from '#/components/conversation/message-input'
import { MessageList } from '#/components/conversation/message-list'
import { RoomHeader } from '#/components/conversation/room-header'
import type { ReplyTarget } from '#/components/conversation/types'
import { useAppStore } from '#/lib/store'
import type { Member } from '#/lib/types'

export const Route = createFileRoute('/room/$roomId')({
  component: RoomPage,
})

function collectMembers(membersByRoom: Record<string, Member[]>): Member[] {
  const map = new Map<string, Member>()
  for (const list of Object.values(membersByRoom)) {
    for (const member of list) {
      if (!map.has(member.id)) map.set(member.id, member)
    }
  }
  return [...map.values()]
}

function RoomNotFound() {
  return (
    <div
      data-testid="room-not-found"
      className="flex h-full min-h-0 flex-col items-center justify-center gap-2 bg-panel p-6 text-center"
    >
      <div className="flex size-12 items-center justify-center rounded-2xl bg-surface text-text-muted">
        <HashIcon className="size-6" aria-hidden="true" />
      </div>
      <h1 className="text-base font-semibold text-text">Room not found</h1>
      <p className="max-w-sm text-sm text-text-muted">
        This room doesn’t exist on this node or you haven’t joined it yet.
      </p>
      <Link
        to="/discover"
        data-testid="room-not-found-back"
        className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-3 py-1.5 text-sm font-medium text-text transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <ArrowLeftIcon className="size-4" aria-hidden="true" />
        Browse rooms
      </Link>
    </div>
  )
}

function RoomPage() {
  const { roomId } = Route.useParams()
  const store = useAppStore()
  const {
    selectRoom,
    markRoomRead,
    setDraftReply,
    rooms,
    loaded,
    messagesByRoom,
    membersByRoom,
  } = store

  useEffect(() => {
    selectRoom(roomId)
  }, [roomId, selectRoom])

  const latestMessageId = messagesByRoom[roomId]?.at(-1)?.id ?? null
  useEffect(() => {
    if (roomId && document.visibilityState === 'visible') {
      markRoomRead(roomId)
    }
  }, [roomId, latestMessageId, markRoomRead])

  const handleReply = useCallback(
    (target: ReplyTarget) => {
      setDraftReply(roomId, target)
    },
    [roomId, setDraftReply],
  )

  const room = rooms.find((item) => item.id === roomId)
  if (!room) {
    if (!loaded) return <ConversationLoading variant="room" label="Loading room…" />
    return <RoomNotFound />
  }

  const messages = messagesByRoom[roomId] ?? []
  const members = membersByRoom[roomId] ?? collectMembers(membersByRoom)

  return (
    <div key={room.id} className="flex h-full min-h-0 flex-col bg-panel">
      <div className="room-enter flex min-h-0 flex-1 flex-col">
        <RoomHeader room={room} />
        <MessageList
          roomId={room.id}
          messages={messages}
          members={members}
          onReply={handleReply}
        />
        <MessageInput
          roomId={room.id}
          members={members}
          placeholder={`Message ${room.name}`}
        />
      </div>
    </div>
  )
}
