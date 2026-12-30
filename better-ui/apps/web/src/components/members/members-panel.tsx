import { memo, useEffect, useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  ArrowLeftIcon,
  ChatCircleIcon,
  CrownIcon,
  InfoIcon,
  MagnifyingGlassIcon,
  UserPlusIcon,
  UsersIcon,
  XIcon,
} from '@phosphor-icons/react'
import { StatusDot } from '@better-river/ui/components/arc/status-dot/status-dot'
import { Button } from '@better-river/ui/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@better-river/ui/components/dropdown-menu'
import { Input } from '@better-river/ui/components/input'
import { cn } from '@better-river/ui/lib/utils'
import { compactNumber } from '#/lib/format'
import {
  IMPERSONATION_WARNING_GLYPH,
  impersonationWarnings,
  type ImpersonationWarning,
} from '#/lib/confusable'
import {
  sponsorContext,
  sponsorModeFor,
  nearlyFullTooltip,
  type SponsorContext,
  type SponsorMode,
  type SponsorPending,
  type SponsorPhase,
} from '#/lib/sponsor'
import type { AppStore } from '#/lib/store'
import { useAppStore } from '#/lib/store'
import { useLongPress } from '#/lib/use-long-press'
import type { Member } from '#/lib/types'
import { MemberAvatar } from './member-avatar'
import { NewcomerMarker } from './newcomer-marker'
import { NewcomersWaiting, type WaitingRow } from './newcomers-waiting'

const PRESENCE_RANK: Record<Member['presence'], number> = {
  online: 0,
  away: 1,
  offline: 2,
}

// Large public rooms can carry hundreds of members; reveal the list in idle
// batches so opening a room does not mount every row in one frame.
const MEMBER_INITIAL_ROWS = 12
const MEMBER_BATCH_ROWS = 16

function sortMembers(members: Member[]): Member[] {
  return [...members].sort((a, b) => {
    if (a.isOwner !== b.isOwner) return a.isOwner ? -1 : 1
    const rank = PRESENCE_RANK[a.presence] - PRESENCE_RANK[b.presence]
    if (rank !== 0) return rank
    return a.displayName.localeCompare(b.displayName)
  })
}

interface MemberActions {
  updateUi: AppStore['updateUi']
  sponsorNewcomer: AppStore['sponsorNewcomer']
  selectDm: AppStore['selectDm']
  setMobileView: AppStore['setMobileView']
}

const MemberRow = memo(function MemberRow({
  member,
  isSelf: isSelfProp,
  warning,
  actions,
  sponsorMode,
  sponsorPhase,
  nearlyFullTooltipText,
}: {
  member: Member
  isSelf: boolean
  warning: ImpersonationWarning | null
  actions: MemberActions
  sponsorMode: SponsorMode
  sponsorPhase: SponsorPhase | null
  nearlyFullTooltipText: string | null
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const { updateUi, sponsorNewcomer, selectDm, setMobileView } = actions
  const isSelf = member.isSelf || isSelfProp
  const isBanned = Boolean(member.isBanned)
  const longPress = useLongPress({ onLongPress: () => setMenuOpen(true) })

  return (
    <div className="group relative flex items-center gap-1 pr-1">
      <div
        role="button"
        tabIndex={0}
        data-testid={`member-item-${member.id}`}
        {...longPress}
        onClick={() => updateUi({ memberInfoId: member.id })}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            updateUi({ memberInfoId: member.id })
          }
        }}
        className={cn(
          'flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors [-webkit-touch-callout:none] hover:bg-row-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
          isBanned && 'opacity-60',
        )}
      >
        <MemberAvatar
          name={member.displayName}
          hue={member.avatarHue}
          presence={member.presence}
          size="md"
        />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span
              className={cn(
                'truncate text-sm font-medium text-text',
                isBanned && 'line-through',
              )}
            >
              {member.displayName}
            </span>
            {member.isOwner ? (
              <CrownIcon
                className="size-3.5 shrink-0 text-warning-text"
                weight="fill"
                aria-label="Owner"
              />
            ) : null}
            {member.isDeputy ? (
              <span
                className="shrink-0 rounded-full border border-border bg-surface px-1.5 py-px text-[11px] font-medium text-text-secondary"
                title="Deputy"
                data-testid={`member-deputy-${member.id}`}
              >
                Deputy
              </span>
            ) : null}
            {member.isNewcomer ? (
              <NewcomerMarker
                testId={`member-new-${member.id}`}
                name={member.displayName}
                mode={sponsorMode}
                phase={sponsorPhase}
                nearlyFullTooltipText={nearlyFullTooltipText}
                onSponsor={() => void sponsorNewcomer(member.id)}
              />
            ) : null}
            {warning ? (
              <span
                role="img"
                title={warning.tooltip}
                aria-label={warning.tooltip}
                data-testid={`member-impersonation-${member.id}`}
                className="shrink-0 text-xs text-warning-text"
              >
                {IMPERSONATION_WARNING_GLYPH}
              </span>
            ) : null}
            {isSelf ? (
              <span className="shrink-0 rounded-full bg-accent-soft px-1.5 py-px text-[11px] font-semibold uppercase tracking-wide text-link">
                you
              </span>
            ) : null}
          </span>
          <span className="block truncate text-xs text-text-muted">
            @{member.shortHandle}
          </span>
        </span>
      </div>
      {menuOpen ? (
        <DropdownMenu open onOpenChange={setMenuOpen}>
          <DropdownMenuTrigger asChild>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-2 top-1/2 size-px -translate-y-1/2"
            />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem
              data-testid={`member-menu-view-${member.id}`}
              onSelect={() => updateUi({ memberInfoId: member.id })}
            >
              <InfoIcon className="size-4" aria-hidden="true" />
              View profile
            </DropdownMenuItem>
            {!isSelf && !isBanned ? (
              <DropdownMenuItem asChild>
                <Link
                  to="/dm/$memberId"
                  params={{ memberId: member.id }}
                  onClick={() => {
                    selectDm(member.id)
                    setMobileView('chat')
                  }}
                  data-testid={`member-menu-message-${member.id}`}
                >
                  <ChatCircleIcon className="size-4" aria-hidden="true" />
                  Message
                </Link>
              </DropdownMenuItem>
            ) : null}
            {!isSelf &&
            !isBanned &&
            member.isNewcomer &&
            (sponsorMode === 'sponsor' || sponsorPhase !== null) ? (
              <DropdownMenuItem
                data-testid={`member-menu-sponsor-${member.id}`}
                disabled={sponsorPhase === 'sending'}
                onSelect={() => void sponsorNewcomer(member.id)}
              >
                <UserPlusIcon className="size-4" aria-hidden="true" />
                {sponsorPhase === 'retry' ? 'Retry' : 'Sponsor'}
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {!isSelf && !isBanned ? (
        <Link
          to="/dm/$memberId"
          params={{ memberId: member.id }}
          aria-label={`Message ${member.displayName}`}
          data-testid={`member-message-${member.id}`}
          onClick={() => {
            selectDm(member.id)
            setMobileView('chat')
          }}
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-text-muted opacity-100 transition hover:bg-surface hover:text-text focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
        >
          <ChatCircleIcon className="size-4" aria-hidden="true" />
        </Link>
      ) : null}
    </div>
  )
})

function MemberRows({
  members,
  warnings,
  selfId,
  actions,
  sponsorCtx,
  pending,
}: {
  members: Member[]
  warnings: Map<string, ImpersonationWarning>
  selfId: string
  actions: MemberActions
  sponsorCtx: SponsorContext
  pending: Record<string, SponsorPending> | undefined
}) {
  const [limit, setLimit] = useState(MEMBER_INITIAL_ROWS)
  const nearlyFullTooltipText = sponsorCtx.nearlyFull
    ? nearlyFullTooltip(sponsorCtx.nearlyFull.held, sponsorCtx.nearlyFull.max)
    : null
  const hidden = members.length - Math.min(members.length, limit)
  useEffect(() => {
    if (hidden <= 0) return
    let cancelled = false
    const grow = () => {
      if (!cancelled) setLimit((current) => current + MEMBER_BATCH_ROWS)
    }
    let cancel: () => void
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(grow, { timeout: 120 })
      cancel = () => window.cancelIdleCallback(id)
    } else {
      const id = window.setTimeout(grow, 16)
      cancel = () => window.clearTimeout(id)
    }
    return () => {
      cancelled = true
      cancel()
    }
  }, [hidden])
  return (
    <div className="space-y-0.5">
      {members.slice(0, limit).map((member) => (
        <MemberRow
          key={member.id}
          member={member}
          isSelf={member.id === selfId}
          warning={warnings.get(member.id) ?? null}
          actions={actions}
          sponsorMode={sponsorModeFor(sponsorCtx, member.id)}
          sponsorPhase={pending?.[member.id]?.phase ?? null}
          nearlyFullTooltipText={nearlyFullTooltipText}
        />
      ))}
    </div>
  )
}

export function MembersPanel() {
  const store = useAppStore()
  const [query, setQuery] = useState('')

  const activeRoom = store.rooms.find((room) => room.id === store.activeRoomId) ?? null
  const activeDmMemberId = store.activeDmMemberId

  const membersById = useMemo(() => {
    const map = new Map<string, Member>()
    for (const list of Object.values(store.membersByRoom)) {
      for (const member of list) {
        if (!map.has(member.id)) map.set(member.id, member)
      }
    }
    return map
  }, [store.membersByRoom])

  const roomMembers = activeRoom ? (store.membersByRoom[activeRoom.id] ?? []) : []
  const selfId = store.identity.id
  const sponsorCtx = useMemo(
    () => sponsorContext(activeRoom?.sponsorOffer),
    [activeRoom?.sponsorOffer],
  )
  const sponsorPending = activeRoom ? store.sponsorings[activeRoom.id] : undefined
  const normalizedQuery = query.trim().toLowerCase()
  const filtered = useMemo(
    () =>
      normalizedQuery
        ? roomMembers.filter(
            (member) =>
              member.displayName.toLowerCase().includes(normalizedQuery) ||
              member.shortHandle.toLowerCase().includes(normalizedQuery) ||
              (member.nickname?.toLowerCase().includes(normalizedQuery) ?? false),
          )
        : roomMembers,
    [roomMembers, normalizedQuery],
  )
  const activeMembers = useMemo(
    () =>
      sortMembers(
        filtered.filter((member) => !member.isBanned && !member.isNewcomer),
      ),
    [filtered],
  )
  const newcomers = useMemo(
    () =>
      filtered
        .filter((member) => !member.isBanned && member.isNewcomer)
        .sort((a, b) => Number(b.id === selfId) - Number(a.id === selfId)),
    [filtered, selfId],
  )
  const bannedMembers = useMemo(
    () => sortMembers(filtered.filter((member) => member.isBanned)),
    [filtered],
  )
  const allNewcomers = useMemo(
    () => roomMembers.filter((member) => !member.isBanned && member.isNewcomer),
    [roomMembers],
  )
  const waitingRows = useMemo<WaitingRow[]>(
    () =>
      allNewcomers
        .filter((member) => !member.isSelf && member.id !== selfId)
        .map((member) => ({
          id: member.id,
          name: member.displayName,
          mode: sponsorModeFor(sponsorCtx, member.id),
        }))
        .filter((row) => row.mode !== 'inert'),
    [allNewcomers, selfId, sponsorCtx],
  )
  const roomMessages = activeRoom
    ? (store.messagesByRoom[activeRoom.id] ?? [])
    : []
  const latestByAuthor = useMemo(() => {
    const map = new Map<string, string>()
    for (const message of roomMessages) {
      if (
        message.kind === 'message' &&
        message.state !== 'sending' &&
        message.state !== 'failed'
      ) {
        map.set(message.authorId, message.id)
      }
    }
    return map
  }, [roomMessages])
  const warnings = useMemo(() => impersonationWarnings(roomMembers), [roomMembers])
  const {
    updateUi,
    sponsorNewcomer,
    selectDm,
    setMobileView,
  } = store
  const actions = useMemo<MemberActions>(
    () => ({ updateUi, sponsorNewcomer, selectDm, setMobileView }),
    [updateUi, sponsorNewcomer, selectDm, setMobileView],
  )
  const rowsKey = `${activeRoom?.id ?? ''}:${normalizedQuery}`

  const jumpToNewcomerMessage = (messageId: string) => {
    if (!activeRoom) return
    const roomId = activeRoom.id
    setMobileView('chat')
    // Let the chat view become visible before the list scrolls to the message.
    window.requestAnimationFrame(() => {
      window.dispatchEvent(
        new CustomEvent('better-river:jump-message', {
          detail: { roomId, messageId },
        }),
      )
    })
  }

  const closePanel = () => {
    store.setMembersPanelOpen(false)
    store.setMobileView('chat')
  }

  if (activeDmMemberId) {
    const dmMember = membersById.get(activeDmMemberId) ?? null
    return (
      <aside
        data-testid="members-panel"
        className="flex h-full min-h-0 w-full flex-col bg-panel text-text"
      >
        <header className="flex h-18 shrink-0 items-center gap-2 border-b border-border px-4">
          <Button
            variant="ghost"
            size="icon-sm"
            className="-ml-1.5"
            aria-label="Back to conversation"
            data-testid="members-panel-back"
            onClick={closePanel}
          >
            <ArrowLeftIcon className="size-4" />
          </Button>
          <ChatCircleIcon className="size-4 text-text-muted" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-text">Direct message</h2>
        </header>

        <div className="flex-1 overflow-y-auto">
          <div className="p-4">
            {dmMember ? (
              <div className="flex flex-col items-center gap-2.5 rounded-xl border border-border bg-surface/40 p-4 text-center">
                <MemberAvatar
                  name={dmMember.displayName}
                  hue={dmMember.avatarHue}
                  size="xl"
                />
                <div className="min-w-0">
                  <p className="truncate text-base font-semibold text-text">
                    {dmMember.displayName}
                  </p>
                  <p className="truncate text-xs text-text-muted">
                    @{dmMember.shortHandle}
                  </p>
                </div>
                <StatusDot status={dmMember.presence} size="sm" showLabel />
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-1 w-full"
                  data-testid="dm-view-profile"
                  onClick={() => store.updateUi({ memberInfoId: dmMember.id })}
                >
                  View profile
                </Button>
              </div>
            ) : (
              <p className="text-sm text-text-muted">
                Member details are unavailable.
              </p>
            )}
          </div>

          {activeRoom ? (
            <section
              aria-label={`Members of ${activeRoom.name}`}
              className="border-t border-border p-2"
            >
              <h3 className="truncate px-2 pb-1 pt-1 text-xs font-semibold uppercase tracking-wide text-text-muted">
                Members of {activeRoom.name}
              </h3>
              {roomMembers.length === 0 ? (
                <p className="px-2 py-3 text-xs text-text-muted">
                  No members loaded for this room yet.
                </p>
              ) : (
                <MemberRows
                  key={`dm-${rowsKey}`}
                  members={sortMembers(
                    roomMembers.filter((member) => !member.isBanned),
                  )}
                  warnings={warnings}
                  selfId={selfId}
                  actions={actions}
                  sponsorCtx={sponsorCtx}
                  pending={sponsorPending}
                />
              )}
            </section>
          ) : null}
        </div>
      </aside>
    )
  }

  return (
    <aside
      data-testid="members-panel"
      className="flex h-full min-h-0 w-full flex-col bg-panel text-text"
    >
      <header className="flex h-18 shrink-0 items-center gap-2 border-b border-border px-4">
        <UsersIcon className="size-4 text-text-muted" aria-hidden="true" />
        <h2 className="text-sm font-semibold text-text">Members</h2>
        <span
          className="rounded-full bg-surface px-2 py-0.5 text-xs font-medium tabular-nums text-text-muted"
          title={`${activeRoom ? activeRoom.memberCount : 0} members`}
        >
          {compactNumber(activeRoom ? activeRoom.memberCount : 0)}
        </span>
        <div className="ml-auto flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            className="gap-1.5 text-link hover:text-link-hover"
            data-testid="invite-member-button"
            disabled={!activeRoom}
            onClick={() => store.updateUi({ inviteMemberOpen: true })}
          >
            <UserPlusIcon className="size-3.5" aria-hidden="true" />
            <span>Invite</span>
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Close members panel"
            data-testid="members-panel-close"
            onClick={closePanel}
          >
            <XIcon className="size-4" />
          </Button>
        </div>
      </header>

      <div className="border-b border-border px-3 py-2">
        <div className="relative">
          <MagnifyingGlassIcon
            className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-text-muted"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search members"
            aria-label="Search members"
            data-testid="member-search-input"
            className="h-8 bg-surface/60 pl-8 text-sm"
          />
        </div>
      </div>

      {activeRoom ? (
        <NewcomersWaiting
          rows={waitingRows}
          pending={sponsorPending}
          nearlyFull={sponsorCtx.nearlyFull}
          latestByAuthor={latestByAuthor}
          onSponsor={(memberId) => void sponsorNewcomer(memberId)}
          onJump={jumpToNewcomerMessage}
        />
      ) : null}

      <div className="flex-1 overflow-y-auto p-2" data-testid="members-list">
        {!activeRoom ? (
          <p className="px-2 py-6 text-center text-sm text-text-muted">
            Select a room to see its members.
          </p>
        ) : roomMembers.length === 0 ? (
          <div className="px-3 py-8 text-center">
            <UsersIcon
              className="mx-auto mb-2 size-6 text-text-muted"
              aria-hidden="true"
            />
            <p className="text-sm font-medium text-text">No members yet</p>
            <p className="mt-0.5 text-xs text-text-muted">
              People who join this room will appear here.
            </p>
          </div>
        ) : activeMembers.length === 0 &&
          newcomers.length === 0 &&
          bannedMembers.length === 0 ? (
          <div className="px-3 py-8 text-center">
            <p className="text-sm font-medium text-text">No members found</p>
            <p className="mt-0.5 text-xs text-text-muted">
              No one matches “{query.trim()}”.
            </p>
            <Button
              variant="ghost"
              size="sm"
              className="mt-2"
              onClick={() => setQuery('')}
            >
              Clear search
            </Button>
          </div>
        ) : (
          <>
            {activeMembers.length > 0 ? (
              <MemberRows
                key={`active-${rowsKey}`}
                members={activeMembers}
                warnings={warnings}
                selfId={selfId}
                actions={actions}
                sponsorCtx={sponsorCtx}
                pending={sponsorPending}
              />
            ) : null}
            {newcomers.length > 0 ? (
              <section aria-label="Newcomers" className="mt-3">
                <h3
                  data-testid="newcomers-group-heading"
                  className="flex items-center gap-2 px-2 pb-1 text-xs font-semibold uppercase tracking-wide text-text-muted"
                >
                  <span>Newcomers</span>
                  <span className="font-medium tabular-nums">{newcomers.length}</span>
                </h3>
                <MemberRows
                  key={`newcomers-${rowsKey}`}
                  members={newcomers}
                  warnings={warnings}
                  selfId={selfId}
                  actions={actions}
                  sponsorCtx={sponsorCtx}
                  pending={sponsorPending}
                />
              </section>
            ) : null}
            {bannedMembers.length > 0 ? (
              <section aria-label="Banned members" className="mt-3">
                <h3 className="px-2 pb-1 text-xs font-semibold uppercase tracking-wide text-text-muted">
                  Banned ({bannedMembers.length})
                </h3>
                <MemberRows
                  key={`banned-${rowsKey}`}
                  members={bannedMembers}
                  warnings={warnings}
                  selfId={selfId}
                  actions={actions}
                  sponsorCtx={sponsorCtx}
                  pending={sponsorPending}
                />
              </section>
            ) : null}
          </>
        )}
      </div>

      {activeRoom && roomMembers.length > 0 && activeRoom.memberCount > roomMembers.length ? (
        <div className="border-t border-border px-4 py-2 text-[12px] text-text-muted">
          Showing {roomMembers.length} of {compactNumber(activeRoom.memberCount)} members
        </div>
      ) : null}
    </aside>
  )
}
