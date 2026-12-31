import { useEffect, useState } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import {
  ArrowLeftIcon,
  ArrowsClockwiseIcon,
  CopyIcon,
  GlobeIcon,
  LockIcon,
  SpinnerGapIcon,
  UserPlusIcon,
  UsersIcon,
} from '@phosphor-icons/react'
import { Button } from '@better-river/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@better-river/ui/components/dialog'
import { Input } from '@better-river/ui/components/input'
import { Label } from '@better-river/ui/components/label'
import { toast } from 'sonner'
import { MessageList } from '#/components/conversation/message-list'
import { MemberAvatar } from '#/components/members/member-avatar'
import { MemberIdTag } from '#/components/members/member-id-tag'
import { RoleBadges } from '#/components/members/role-badges'
import { NAME_TAKEN_REFUSAL, nameRefused } from '#/lib/name-collision'
import { copyToClipboard } from '#/components/members/clipboard'
import { useAppStore } from '#/lib/store'
import type { BridgeViewedStatus } from '#/lib/types'

export const Route = createFileRoute('/public-room')({
  validateSearch: (search: Record<string, unknown>) => ({
    room: typeof search.room === 'string' ? search.room : '',
  }),
  component: PublicRoomPage,
})

const NOTICES: Record<
  Exclude<BridgeViewedStatus, 'public'>,
  { title: string; body: string; retry: boolean }
> = {
  resolving: {
    title: 'Opening short link',
    body: 'Looking up this short link. This can take a few seconds.',
    retry: false,
  },
  handle_not_found: {
    title: "This short link isn't registered yet",
    body: 'The room may not have registered a short link, or the resolver has not seen it yet.',
    retry: true,
  },
  handle_transport_error: {
    title: "Couldn't look up this short link",
    body: 'The node did not answer the lookup. Check your connection and try again.',
    retry: true,
  },
  loading: {
    title: 'Loading public room',
    body: 'Fetching this room from Freenet…',
    retry: false,
  },
  not_found: {
    title: 'Room not found',
    body: 'No peer answered with this public room.',
    retry: true,
  },
  invite_only: {
    title: 'This room is invite-only',
    body: 'This room is private. Ask a member for an invitation to join.',
    retry: false,
  },
  invalid: {
    title: 'Invalid room link',
    body: 'This link does not contain a usable room key or short link.',
    retry: false,
  },
}

function PublicRoomPage() {
  const { room: roomParam } = Route.useSearch()
  const navigate = useNavigate()
  const store = useAppStore()
  const {
    openPublicRoom,
    closePublicRoom,
    retryPublicRoom,
    joinRoom,
    viewedRoom,
    join,
    selectRoom,
    setMobileView,
  } = store
  const [joining, setJoining] = useState(false)
  const [nicknameOpen, setNicknameOpen] = useState(false)
  const [nickname, setNickname] = useState('')
  const [nicknameError, setNicknameError] = useState<string | null>(null)

  useEffect(() => {
    if (!roomParam) return
    let cancelled = false
    void openPublicRoom(roomParam).then((result) => {
      if (cancelled || !result.joined || !result.roomId) return
      selectRoom(result.roomId)
      setMobileView('chat')
      void navigate({ to: '/room/$roomId', params: { roomId: result.roomId }, replace: true })
    })
    return () => {
      cancelled = true
    }
  }, [roomParam, openPublicRoom, navigate, selectRoom, setMobileView])

  const close = () => {
    closePublicRoom()
    void navigate({ to: '/' })
  }

  const handleCopyLink = async () => {
    const link = `https://freenet.org/open#HY5wV8vCmrUbdsDSyyfoUA3P3eiGLi1Wwo2hVVETzQUF/?room=${roomParam}`
    const ok = await copyToClipboard(link)
    if (ok) toast.success('Public room link copied')
    if (!ok) toast.error('Could not copy link')
  }

  const status = viewedRoom?.status ?? (roomParam ? 'loading' : 'invalid')
  const room = viewedRoom?.room ?? null

  if (status === 'public' && room) {
    const canJoin =
      room.admission !== 'invite_only' &&
      Boolean(viewedRoom?.ownerId) &&
      room.privacy === 'public'

    const joinPhase =
      join && viewedRoom && join.ownerId === viewedRoom.ownerId ? join.phase : null
    const joinLabel = joinPhase === 'solving' ? 'Proving work…' : 'Joining…'

    const openJoinPrompt = () => {
      if (!viewedRoom?.ownerId) return
      const current = store.identity.displayName.trim()
      const fallback = ['You', 'Not signed in', 'unknown', 'Member'].includes(current)
        ? ''
        : current
      setNickname(fallback)
      setNicknameError(null)
      setNicknameOpen(true)
    }

    const handleJoin = async () => {
      if (joining || !viewedRoom?.ownerId) return
      const chosen = nickname.trim()
      if (chosen && nameRefused(chosen, null, room.members)) {
        setNicknameError(NAME_TAKEN_REFUSAL)
        return
      }
      setJoining(true)
      const roomId = await joinRoom(viewedRoom.ownerId, chosen)
      if (roomId) {
        setNicknameOpen(false)
        store.selectRoom(roomId)
        store.setMobileView('chat')
        toast.success(`Joined ${room.name}`)
        void navigate({ to: '/room/$roomId', params: { roomId } })
        return
      }
      setJoining(false)
      setNicknameError('Could not join this room. Try another display name or try again.')
    }

    return (
      <div
        data-testid="viewed-room"
        className="flex h-full min-h-0 flex-col bg-panel"
      >
        <header className="flex h-18 shrink-0 items-center gap-3 border-b border-border bg-panel px-3 sm:px-4">
          <div
            aria-hidden="true"
            className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-surface text-sm font-bold text-text"
          >
            {room.name.slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <h1 className="truncate text-sm font-semibold text-text">{room.name}</h1>
              <span className="inline-flex h-5 items-center gap-1 rounded-full border border-border bg-surface px-1.5 text-[12px] font-medium text-text-secondary">
                <GlobeIcon className="size-3" aria-hidden="true" />
                Public
              </span>
              <span className="inline-flex h-5 items-center gap-1 rounded-full border border-border bg-surface px-1.5 text-[12px] font-medium text-text-secondary">
                <UsersIcon className="size-3" aria-hidden="true" />
                {room.memberCount}
              </span>
            </div>
            <p className="mt-0.5 truncate text-xs text-text-muted">
              {room.description || 'Read-only public room'}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              data-testid="viewed-room-copy-link"
              onClick={() => void handleCopyLink()}
            >
              <CopyIcon className="size-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Copy link</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="viewed-room-close"
              onClick={close}
            >
              Close
            </Button>
          </div>
        </header>

        <div
          role={joining ? 'status' : undefined}
          aria-live={joining ? 'polite' : undefined}
          className="flex shrink-0 items-center justify-center gap-1.5 border-b border-border bg-surface/40 px-3 py-1.5 text-[12px] text-text-muted"
        >
          {joining ? (
            <SpinnerGapIcon className="size-3 animate-spin" aria-hidden="true" />
          ) : (
            <LockIcon className="size-3" aria-hidden="true" />
          )}
          {joining
            ? joinPhase === 'solving'
              ? 'Proving work to join this room — this can take a few seconds.'
              : 'Sending your join request to this room…'
            : 'Read-only view. Join this room to send messages and react.'}
        </div>

        <div className="flex min-h-0 flex-1 overflow-hidden">
          <div className="flex min-w-0 flex-1 flex-col">
            <MessageList
              roomId={room.id}
              messages={room.messages}
              members={room.members}
              onReply={() => {}}
              readOnly
            />
          </div>
          <aside className="hidden w-60 shrink-0 overflow-y-auto border-l border-border p-2 md:block">
            <h2 className="px-2 pb-2 pt-1 text-xs font-semibold uppercase tracking-wide text-text-muted">
              Members ({room.members.length})
            </h2>
            <ul className="space-y-1">
              {room.members.map((member) => (
                <li key={member.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5">
                  <MemberAvatar
                    name={member.displayName}
                    hue={member.avatarHue}
                    size="sm"
                  />
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-sm text-text">
                        {member.displayName}
                      </span>
                      {member.nameTag ? (
                        <MemberIdTag
                          testId="viewed-member-id-tag"
                          name={member.displayName}
                          tag={member.nameTag}
                        />
                      ) : null}
                      <RoleBadges
                        isOwner={member.isOwner}
                        isDeputy={member.isDeputy}
                        ownerTestId={`viewed-member-owner-${member.id}`}
                        deputyTestId={`viewed-member-deputy-${member.id}`}
                      />
                    </span>
                    <span className="block truncate text-[11px] text-text-muted">
                      @{member.shortHandle}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </aside>
        </div>

        <div
          data-testid="viewed-room-composer"
          className="shrink-0 border-t border-border bg-panel px-3 py-3 sm:px-4"
        >
          {canJoin ? (
            <Button
              type="button"
              className="h-10 w-full gap-2 rounded-2xl"
              disabled={joining}
              aria-busy={joining || undefined}
              data-testid="viewed-room-join"
              onClick={() => openJoinPrompt()}
            >
              {joining ? (
                <SpinnerGapIcon className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <UserPlusIcon className="size-4" aria-hidden="true" />
              )}
              {joining ? joinLabel : 'Join room'}
            </Button>
          ) : (
            <p className="flex h-10 items-center justify-center gap-2 rounded-2xl border border-border px-3 text-sm text-text-secondary">
              <LockIcon className="size-4 shrink-0" aria-hidden="true" />
              Invite-only room — ask a member for an invitation
            </p>
          )}
        </div>

        <Dialog
          open={nicknameOpen}
          onOpenChange={(next) => {
            if (!next && !joining) {
              setNicknameOpen(false)
              setNicknameError(null)
            }
          }}
        >
          <DialogContent
            className="sm:max-w-md"
            data-testid="viewed-room-nickname-modal"
          >
            <DialogHeader>
              <DialogTitle>Join {room.name}</DialogTitle>
              <DialogDescription>
                Choose the display name others will see in this room.
              </DialogDescription>
            </DialogHeader>
            <form
              className="space-y-2"
              onSubmit={(event) => {
                event.preventDefault()
                void handleJoin()
              }}
            >
              <Label htmlFor="viewed-room-nickname-input">Display name</Label>
              <Input
                id="viewed-room-nickname-input"
                data-testid="viewed-room-nickname-input"
                value={nickname}
                autoFocus
                onChange={(event) => {
                  const value = event.target.value
                  setNickname(value)
                  setNicknameError(null)
                  if (value.trim() && nameRefused(value.trim(), null, room.members)) {
                    setNicknameError(NAME_TAKEN_REFUSAL)
                  }
                }}
                aria-invalid={Boolean(nicknameError)}
                aria-describedby={nicknameError ? 'viewed-room-nickname-error' : undefined}
                placeholder="Leave blank for a generated name"
              />
              {nicknameError ? (
                <p
                  id="viewed-room-nickname-error"
                  role="alert"
                  className="text-xs text-danger-text"
                  data-testid="viewed-room-nickname-error"
                >
                  {nicknameError}
                </p>
              ) : null}
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={joining}
                  onClick={() => {
                    setNicknameOpen(false)
                    setNicknameError(null)
                  }}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={
                    joining ||
                    Boolean(
                      nickname.trim() &&
                        nameRefused(nickname.trim(), null, room.members),
                    )
                  }
                  data-testid="viewed-room-nickname-submit"
                >
                  {joining ? joinLabel : 'Join'}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>
    )
  }

  const notice = status === 'public' ? NOTICES.not_found : NOTICES[status]
  return (
    <div
      data-testid="viewed-room"
      className="flex h-full min-h-0 flex-col items-center justify-center gap-3 bg-panel p-6 text-center"
    >
      <div className="flex size-12 items-center justify-center rounded-2xl bg-surface text-text-muted">
        <GlobeIcon className="size-6" aria-hidden="true" />
      </div>
      <div data-testid={`viewed-room-${status}`}>
        <h1 className="text-base font-semibold text-text">{notice.title}</h1>
        <p className="mt-1 max-w-sm text-sm text-text-muted">
          {viewedRoom?.error || notice.body}
        </p>
      </div>
      {viewedRoom?.error && viewedRoom.error !== notice.body ? (
        <p className="max-w-sm text-xs text-danger-text">{viewedRoom.error}</p>
      ) : null}
      <div className="mt-2 flex items-center gap-2">
        {notice.retry && roomParam ? (
          <Button
            type="button"
            variant="outline"
            className="gap-1.5"
            data-testid="viewed-room-retry"
            onClick={() => {
              void retryPublicRoom()
            }}
          >
            <ArrowsClockwiseIcon className="size-4" aria-hidden="true" />
            Try again
          </Button>
        ) : null}
        <Button
          type="button"
          variant="outline"
          className="gap-1.5"
          data-testid="viewed-room-close"
          onClick={close}
        >
          <ArrowLeftIcon className="size-4" aria-hidden="true" />
          Back to chat
        </Button>
        {roomParam ? (
          <Button
            type="button"
            variant="outline"
            className="gap-1.5"
            onClick={() => void handleCopyLink()}
          >
            <CopyIcon className="size-4" aria-hidden="true" />
            Copy link
          </Button>
        ) : null}
      </div>
    </div>
  )
}
