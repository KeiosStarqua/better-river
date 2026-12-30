import { useCallback, useEffect, useMemo, useState } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { ConversationLoading } from '#/components/conversation/conversation-loading'
import { MessageInput } from '#/components/conversation/message-input'
import { MessageList } from '#/components/conversation/message-list'
import { MessageSearchBar } from '#/components/conversation/message-search-bar'
import { RoomHeader } from '#/components/conversation/room-header'
import type { ReplyTarget } from '#/components/conversation/types'
import { findSearchMatches } from '#/lib/message-search'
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
  const messages = messagesByRoom[roomId] ?? []
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchIndex, setSearchIndex] = useState(0)
  const searchMatches = useMemo(
    () => findSearchMatches(messages, searchQuery),
    [messages, searchQuery],
  )
  const activeMatchIndex =
    searchMatches.length > 0
      ? Math.min(searchIndex, searchMatches.length - 1)
      : 0
  const activeSearchId =
    searchOpen && searchMatches.length > 0
      ? searchMatches[activeMatchIndex]
      : null
  const searchMatchIds = useMemo(
    () => (searchOpen && searchMatches.length > 0 ? new Set(searchMatches) : null),
    [searchOpen, searchMatches],
  )

  const closeSearch = useCallback(() => {
    setSearchOpen(false)
    setSearchQuery('')
    setSearchIndex(0)
  }, [])
  const toggleSearch = useCallback(() => {
    if (searchOpen) {
      setSearchOpen(false)
      setSearchQuery('')
      setSearchIndex(0)
    } else {
      setSearchOpen(true)
    }
  }, [searchOpen])
  const stepSearchMatch = useCallback(
    (delta: number) => {
      if (searchMatches.length === 0) return
      setSearchIndex(
        (activeMatchIndex + delta + searchMatches.length) %
          searchMatches.length,
      )
    },
    [activeMatchIndex, searchMatches.length],
  )

  useEffect(() => {
    selectRoom(roomId)
  }, [roomId, selectRoom])

  useEffect(() => {
    setSearchOpen(false)
    setSearchQuery('')
    setSearchIndex(0)
  }, [roomId])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        !(event.ctrlKey || event.metaKey) ||
        event.altKey ||
        event.key.toLowerCase() !== 'f'
      ) {
        return
      }
      event.preventDefault()
      setSearchOpen(true)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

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

  const members = membersByRoom[roomId] ?? collectMembers(membersByRoom)

  return (
    <div key={room.id} className="flex h-full min-h-0 flex-col bg-panel">
      <div className="room-enter flex min-h-0 flex-1 flex-col">
        <RoomHeader
          room={room}
          searchOpen={searchOpen}
          onToggleSearch={toggleSearch}
        />
        {searchOpen ? (
          <MessageSearchBar
            query={searchQuery}
            onQueryChange={(next) => {
              setSearchQuery(next)
              setSearchIndex(0)
            }}
            matchCount={searchMatches.length}
            activeIndex={activeMatchIndex}
            onPrev={() => stepSearchMatch(-1)}
            onNext={() => stepSearchMatch(1)}
            onClose={closeSearch}
          />
        ) : null}
        <MessageList
          roomId={room.id}
          messages={messages}
          members={members}
          onReply={handleReply}
          searchMatchIds={searchMatchIds}
          activeSearchId={activeSearchId}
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
