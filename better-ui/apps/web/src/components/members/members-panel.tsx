import { useMemo, useState } from 'react'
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
import { IMPERSONATION_WARNING_GLYPH, warningForMember } from '#/lib/confusable'
import { useAppStore } from '#/lib/store'
import { useLongPress } from '#/lib/use-long-press'
import type { Member } from '#/lib/types'
import { MemberAvatar } from './member-avatar'

const PRESENCE_RANK: Record<Member['presence'], number> = {
  online: 0,
  away: 1,
  offline: 2,
}

function sortMembers(members: Member[]): Member[] {
  return [...members].sort((a, b) => {
    if (a.isOwner !== b.isOwner) return a.isOwner ? -1 : 1
    const rank = PRESENCE_RANK[a.presence] - PRESENCE_RANK[b.presence]
    if (rank !== 0) return rank
    return a.displayName.localeCompare(b.displayName)
  })
}

function MemberRow({ member, allMembers }: { member: Member; allMembers: Member[] }) {
  const store = useAppStore()
  const [menuOpen, setMenuOpen] = useState(false)
  const isSelf = member.isSelf || member.id === store.identity.id
  const isBanned = Boolean(member.isBanned)
  const warning = warningForMember(member, allMembers)
  const longPress = useLongPress({ onLongPress: () => setMenuOpen(true) })

  return (
    <div className="group relative flex items-center gap-1 pr-1">
      <button
        type="button"
        data-testid={`member-item-${member.id}`}
        {...longPress}
        onClick={() => store.updateUi({ memberInfoId: member.id })}
        className={cn(
          'flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors [-webkit-touch-callout:none] hover:bg-row-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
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
              <span
                className="shrink-0 rounded-full bg-warning-bg px-1.5 py-px text-[11px] font-semibold uppercase tracking-wide text-warning-text"
                title="New member: joined without an invitation, so they're limited until a member sponsors them."
                data-testid={`member-new-${member.id}`}
              >
                new
              </span>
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
      </button>
      {!isSelf && !isBanned && member.isNewcomer ? (
        <button
          type="button"
          onClick={() => void store.sponsorNewcomer(member.id)}
          className="inline-flex h-7 shrink-0 items-center rounded-lg border border-border px-2 text-[12px] font-medium text-text transition hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          data-testid={`member-sponsor-${member.id}`}
          title={`Sponsor ${member.displayName} as a full member`}
        >
          Sponsor
        </button>
      ) : null}
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger asChild>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-2 top-1/2 size-px -translate-y-1/2"
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem
            data-testid={`member-menu-view-${member.id}`}
            onSelect={() => store.updateUi({ memberInfoId: member.id })}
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
                  store.selectDm(member.id)
                  store.setMobileView('chat')
                }}
                data-testid={`member-menu-message-${member.id}`}
              >
                <ChatCircleIcon className="size-4" aria-hidden="true" />
                Message
              </Link>
            </DropdownMenuItem>
          ) : null}
          {!isSelf && !isBanned && member.isNewcomer ? (
            <DropdownMenuItem
              data-testid={`member-menu-sponsor-${member.id}`}
              onSelect={() => void store.sponsorNewcomer(member.id)}
            >
              <UserPlusIcon className="size-4" aria-hidden="true" />
              Sponsor
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {!isSelf && !isBanned ? (
        <Link
          to="/dm/$memberId"
          params={{ memberId: member.id }}
          aria-label={`Message ${member.displayName}`}
          data-testid={`member-message-${member.id}`}
          onClick={() => {
            store.selectDm(member.id)
            store.setMobileView('chat')
          }}
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-text-muted opacity-100 transition hover:bg-surface hover:text-text focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
        >
          <ChatCircleIcon className="size-4" aria-hidden="true" />
        </Link>
      ) : null}
    </div>
  )
}

function MemberRows({ members, allMembers }: { members: Member[]; allMembers: Member[] }) {
  return (
    <div className="space-y-0.5">
      {members.map((member) => (
        <MemberRow key={member.id} member={member} allMembers={allMembers} />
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
  const normalizedQuery = query.trim().toLowerCase()
  const filtered = normalizedQuery
    ? roomMembers.filter(
        (member) =>
          member.displayName.toLowerCase().includes(normalizedQuery) ||
          member.shortHandle.toLowerCase().includes(normalizedQuery) ||
          (member.nickname?.toLowerCase().includes(normalizedQuery) ?? false),
      )
    : roomMembers
  const activeMembers = sortMembers(filtered.filter((member) => !member.isBanned))
  const bannedMembers = sortMembers(filtered.filter((member) => member.isBanned))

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
                  members={sortMembers(
                    roomMembers.filter((member) => !member.isBanned),
                  )}
                  allMembers={roomMembers}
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
        ) : activeMembers.length === 0 && bannedMembers.length === 0 ? (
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
              <MemberRows members={activeMembers} allMembers={roomMembers} />
            ) : null}
            {bannedMembers.length > 0 ? (
              <section aria-label="Banned members" className="mt-3">
                <h3 className="px-2 pb-1 text-xs font-semibold uppercase tracking-wide text-text-muted">
                  Banned ({bannedMembers.length})
                </h3>
                <MemberRows members={bannedMembers} allMembers={roomMembers} />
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
