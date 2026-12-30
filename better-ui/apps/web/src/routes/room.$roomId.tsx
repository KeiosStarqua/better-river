import { useCallback, useEffect } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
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

function RoomPage() {
  const { roomId } = Route.useParams()
  const navigate = useNavigate()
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
  // Public rooms the user hasn't joined still open in the read-only viewer.
  // Skip while leaving: the room is gone before the modal redirects away.
  const leaving = store.ui.leaveRoomId === roomId
  useEffect(() => {
    if (loaded && !room && !leaving) {
      void navigate({ to: '/public-room', search: { room: roomId }, replace: true })
    }
  }, [loaded, room, roomId, leaving, navigate])
  if (!room) {
    return (
      <ConversationLoading
        variant="room"
        label={loaded ? 'Opening public room…' : 'Loading room…'}
      />
    )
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
