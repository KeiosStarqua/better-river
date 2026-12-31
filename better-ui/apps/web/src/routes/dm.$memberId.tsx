import { useEffect, useMemo } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowLeftIcon, ChatsCircleIcon, LockIcon } from '@phosphor-icons/react'
import { ConversationLoading } from '#/components/conversation/conversation-loading'
import { DmComposer } from '#/components/conversation/dm-composer'
import { DmHeader } from '#/components/conversation/dm-header'
import { DmMessageList } from '#/components/conversation/dm-message-list'
import { useAppStore } from '#/lib/store'
import type { Identity, Member } from '#/lib/types'

export const Route = createFileRoute('/dm/$memberId')({
  component: DmPage,
})

function buildMemberMap(
  membersByRoom: Record<string, Member[]>,
  identity: Identity,
): Map<string, Member> {
  const map = new Map<string, Member>()
  for (const list of Object.values(membersByRoom)) {
    for (const member of list) {
      if (!map.has(member.id)) map.set(member.id, member)
    }
  }
  if (!map.has(identity.id)) {
    map.set(identity.id, {
      id: identity.id,
      displayName: identity.displayName,
      shortHandle: identity.shortHandle,
      avatarHue: identity.avatarHue,
      isOwner: identity.isOwner ?? false,
      isSelf: true,
      presence: 'online',
      joinedAt: 0,
    })
  }
  return map
}

function DmNotFound({ backRoomId }: { backRoomId: string | null }) {
  return (
    <div
      data-testid="dm-not-found"
      className="flex h-full min-h-0 flex-col items-center justify-center gap-2 bg-panel p-6 text-center"
    >
      <div className="flex size-12 items-center justify-center rounded-2xl bg-surface text-text-muted">
        <ChatsCircleIcon className="size-6" aria-hidden="true" />
      </div>
      <h1 className="text-base font-semibold text-text">Conversation not found</h1>
      <p className="max-w-sm text-sm text-text-muted">
        You can’t message this member right now.
      </p>
      {backRoomId ? (
        <Link
          to="/room/$roomId"
          params={{ roomId: backRoomId }}
          data-testid="dm-not-found-back"
          className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-3 py-1.5 text-sm font-medium text-text transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <ArrowLeftIcon className="size-4" aria-hidden="true" />
          Back to chat
        </Link>
      ) : (
        <Link
          to="/"
          data-testid="dm-not-found-back"
          className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-3 py-1.5 text-sm font-medium text-text transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <ArrowLeftIcon className="size-4" aria-hidden="true" />
          Back to chat
        </Link>
      )}
    </div>
  )
}

function DmPage() {
  const { memberId } = Route.useParams()
  const store = useAppStore()
  const { selectDm, markDmRead, membersByRoom, rooms, identity, dmThreads, activeRoomId, loaded } =
    store

  useEffect(() => {
    selectDm(memberId)
  }, [memberId, selectDm])

  const memberMap = useMemo(
    () => buildMemberMap(membersByRoom, identity),
    [membersByRoom, identity],
  )
  const member = memberMap.get(memberId)
  const thread = dmThreads.find((item) => item.memberId === memberId)
  const messages = thread?.messages ?? []
  const memberRoomId =
    (activeRoomId && membersByRoom[activeRoomId]?.some((item) => item.id === memberId)
      ? activeRoomId
      : null) ??
    Object.entries(membersByRoom).find(([, list]) =>
      list.some((item) => item.id === memberId),
    )?.[0] ??
    null
  const backRoomId = memberRoomId ?? activeRoomId ?? null
  const threadRoomId = thread?.roomId ?? memberRoomId
  // The thread belongs to its own source room, whose current identity may
  // differ from the active room's identity.
  const threadSelfId = rooms.find((room) => room.id === threadRoomId)?.selfMemberId ?? identity.id
  const messageCount = messages.length

  useEffect(() => {
    if (!threadRoomId) return
    if (document.visibilityState !== 'visible') return
    markDmRead(threadRoomId, memberId)
  }, [threadRoomId, memberId, messageCount, markDmRead])

  if (!member) {
    if (!loaded) {
      return <ConversationLoading variant="dm" label="Loading conversation…" />
    }
    return <DmNotFound backRoomId={backRoomId} />
  }

  return (
    <div key={member.id} className="flex h-full min-h-0 flex-col bg-panel">
      <div className="room-enter flex min-h-0 flex-1 flex-col">
        <DmHeader member={member} backRoomId={backRoomId} />
        <DmMessageList member={member} messages={messages} identityId={threadSelfId} />
        <div className="shrink-0 border-t border-border bg-panel px-3 py-3 sm:px-4">
          <p
            data-testid="dm-encryption-note"
            className="mb-2 flex items-center justify-center gap-1.5 text-center text-[12px] text-text-muted"
          >
            <LockIcon className="size-3 shrink-0" aria-hidden="true" />
            <span>
              Messages are end-to-end encrypted. Only you and {member.displayName} can read
              them.
            </span>
          </p>
          <DmComposer memberId={member.id} memberName={member.displayName} />
        </div>
      </div>
    </div>
  )
}
