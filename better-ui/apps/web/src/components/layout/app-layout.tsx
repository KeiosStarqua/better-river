import { useEffect, useState, type ReactNode } from 'react'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import {
  ArrowsClockwiseIcon,
  ChatCircleIcon,
  ListIcon,
  UsersIcon,
  WarningCircleIcon,
} from '@phosphor-icons/react'
import { Button } from '@better-river/ui/components/button'
import { cn } from '@better-river/ui/lib/utils'
import { useAppStore } from '#/lib/store'
import { startVersionWatch } from '#/lib/version-check'
import { RoomsRail } from './rooms-rail'
import { MembersPanel } from '#/components/members/members-panel'

export function AppLayout({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const navigate = useNavigate()
  const store = useAppStore()
  const { mobileView, membersPanelOpen, setMobileView, activeRoomId, activeDmMemberId } =
    store
  const [updateAvailable, setUpdateAvailable] = useState(false)
  const unreadTotal =
    store.rooms.reduce((total, room) => total + room.unreadCount, 0) +
    store.dmThreads
      .filter((thread) => !thread.archived)
      .reduce((total, thread) => total + thread.unreadCount, 0)
  const unreadMentions = store.mentions.filter((mention) => !mention.read).length

  useEffect(
    () => startVersionWatch(() => setUpdateAvailable(true)),
    [],
  )

  const isConversation =
    pathname.startsWith('/room/') || pathname.startsWith('/dm/')
  // Full-width pages (discover, identities, invites, settings, public room)
  // belong to the Rooms section on mobile, not to the Chat tab.
  const isFullPage =
    pathname === '/discover' ||
    pathname === '/identities' ||
    pathname === '/invites' ||
    pathname === '/settings' ||
    pathname.startsWith('/public-room')
  const mobile = isConversation
    ? mobileView
    : mobileView === 'rooms'
      ? 'rooms'
      : isFullPage
        ? 'page'
        : 'chat'
  const activeTab = mobile === 'page' ? 'rooms' : mobile

  const tabs = [
    { id: 'rooms' as const, label: 'Rooms', Icon: ListIcon },
    { id: 'chat' as const, label: 'Chat', Icon: ChatCircleIcon },
    { id: 'members' as const, label: 'Members', Icon: UsersIcon },
  ]

  const openTab = (id: (typeof tabs)[number]['id']) => {
    if (id === 'chat' && isFullPage) {
      setMobileView('chat')
      if (activeDmMemberId) {
        void navigate({
          to: '/dm/$memberId',
          params: { memberId: activeDmMemberId },
        })
      } else if (activeRoomId) {
        void navigate({ to: '/room/$roomId', params: { roomId: activeRoomId } })
      } else {
        void navigate({ to: '/' })
      }
      return
    }
    setMobileView(id)
  }

  const membersVisibility =
    membersPanelOpen === true
      ? cn(mobile === 'members' ? 'flex' : 'hidden', 'md:flex')
      : membersPanelOpen === false
        ? cn(mobile === 'members' ? 'flex' : 'hidden', 'md:hidden')
        : cn(mobile === 'members' ? 'flex' : 'hidden', 'md:hidden lg:flex')

  return (
    <div className="app-root flex h-full w-full flex-col overflow-hidden bg-bg text-text">
      {store.connectionStatus === 'error' && (
        <div
          role="alert"
          data-testid="connection-error-notice"
          className="flex shrink-0 flex-wrap items-center gap-2 border-b border-error/30 bg-error-bg px-3 py-2 sm:gap-3 sm:px-4"
        >
          <WarningCircleIcon
            className="size-4 shrink-0 text-danger-text"
            aria-hidden="true"
          />
          <p className="min-w-48 flex-1 text-sm text-text">
            <span className="font-semibold">Connection error.</span> Reload the
            page to reconnect to your local Freenet node and load your rooms.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() => window.location.reload()}
            data-testid="connection-error-reload"
          >
            <ArrowsClockwiseIcon className="size-4" aria-hidden="true" />
            Reload page
          </Button>
          {store.connectionError ? (
            <p
              className="w-full truncate text-xs text-danger-text"
              title={store.connectionError}
            >
              {store.connectionError}
            </p>
          ) : null}
        </div>
      )}
      {updateAvailable && (
        <div
          role="status"
          data-testid="update-available-notice"
          className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border bg-accent-soft px-3 py-2 sm:gap-3 sm:px-4"
        >
          <p className="min-w-48 flex-1 text-sm text-text">
            <span className="font-semibold">New version available.</span>{' '}
            Reload the page to update Better River.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() => window.location.reload()}
            data-testid="update-available-reload"
          >
            <ArrowsClockwiseIcon className="size-4" aria-hidden="true" />
            Reload page
          </Button>
        </div>
      )}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <RoomsRail />

        <main
          className={cn(
            'min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-bg md:flex',
            mobile === 'chat' || mobile === 'page' ? 'flex' : 'hidden',
          )}
        >
          {children}
        </main>

        {isConversation && (
          <aside
            aria-label="Members"
            className={cn(
              'h-full min-h-0 w-full shrink-0 flex-col overflow-hidden border-border bg-panel md:w-62 md:border-l',
              membersVisibility,
            )}
          >
            <MembersPanel />
          </aside>
        )}
      </div>

      <nav
        aria-label="Primary navigation"
        className="flex h-14 shrink-0 items-stretch border-t border-border bg-panel md:hidden"
      >
        {tabs.map(({ id, label, Icon }) => {
          const active = activeTab === id
          const disabled = id === 'members' && !isConversation
          return (
            <button
              key={id}
              type="button"
              onClick={() => openTab(id)}
              disabled={disabled}
              aria-current={active ? 'page' : undefined}
              data-testid={`mobile-nav-${id}`}
              className={cn(
                'flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-40',
                active
                  ? 'bg-accent-soft text-link'
                  : 'text-text-muted hover:bg-row-hover hover:text-text',
              )}
            >
              <span className="relative inline-flex">
                <Icon className="size-5" aria-hidden="true" />
                {id === 'rooms' && (unreadTotal > 0 || unreadMentions > 0) && (
                  <span
                    data-testid="mobile-nav-rooms-unread"
                    className={cn(
                      'absolute -right-2.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[11px] font-bold leading-none',
                      unreadMentions > 0
                        ? 'bg-danger text-white'
                        : 'bg-link text-bg',
                    )}
                    aria-label={
                      unreadMentions > 0
                        ? `${unreadMentions} unread mentions, ${unreadTotal} unread`
                        : `${unreadTotal} unread`
                    }
                    title={
                      unreadMentions > 0
                        ? `${unreadMentions} unread mentions, ${unreadTotal} unread`
                        : `${unreadTotal} unread`
                    }
                  >
                    {(unreadTotal > 0
                      ? unreadTotal
                      : unreadMentions) > 99
                      ? '99+'
                      : unreadTotal > 0
                        ? unreadTotal
                        : unreadMentions}
                  </span>
                )}
              </span>
              <span className="truncate">{label}</span>
            </button>
          )
        })}
      </nav>
    </div>
  )
}
