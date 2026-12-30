import { useCallback, useMemo, useState } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import {
  IdentificationCardIcon,
  MagnifyingGlassIcon,
  XIcon,
} from '@phosphor-icons/react'
import { Button } from '@better-river/ui/components/button'
import { Input } from '@better-river/ui/components/input'
import { Skeleton } from '@better-river/ui/components/skeleton'
import { IdentityRow } from '#/components/identities/identity-row'
import {
  collectIdentities,
  filterIdentities,
  identityStats,
} from '#/lib/identities'
import { useAppStore } from '#/lib/store'

export const Route = createFileRoute('/identities')({
  component: IdentitiesPage,
})

const PAGE_SIZE = 60

function IdentitiesPage() {
  const store = useAppStore()
  const { rooms, membersByRoom, identitiesByRoom, loaded, selectRoom, setMobileView } =
    store
  const [query, setQuery] = useState('')
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)

  const identities = useMemo(
    () => collectIdentities(rooms, membersByRoom, identitiesByRoom),
    [rooms, membersByRoom, identitiesByRoom],
  )
  const stats = useMemo(() => identityStats(identities, rooms.length), [identities, rooms.length])
  const filtered = useMemo(() => filterIdentities(identities, query), [identities, query])
  const visible = filtered.slice(0, visibleCount)
  const hasQuery = query.trim().length > 0

  const handleOpenRoom = useCallback(
    (roomId: string) => {
      selectRoom(roomId)
      setMobileView('chat')
    },
    [selectRoom, setMobileView],
  )

  function changeQuery(next: string) {
    setQuery(next)
    setVisibleCount(PAGE_SIZE)
  }

  return (
    <div
      className="flex h-full min-h-0 flex-col overflow-y-auto"
      data-testid="identities-page"
    >
      <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 lg:py-8">
        <header>
          <h1 className="text-2xl font-semibold tracking-tight text-text">
            Your identities
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-text-muted">
            Every identity you hold across your joined rooms, and which rooms each
            signing key is connected to. Identities are room-scoped, so the same key in
            several rooms links those rooms.
          </p>
        </header>

        {loaded ? (
          <dl
            className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-4"
            data-testid="identities-summary"
          >
            <div className="bg-panel px-4 py-3">
              <dt className="text-xs text-text-muted">Identities</dt>
              <dd
                className="mt-0.5 text-lg font-semibold tabular-nums text-text"
                data-testid="identities-stat-total"
              >
                {stats.total}
              </dd>
            </div>
            <div className="bg-panel px-4 py-3">
              <dt className="text-xs text-text-muted">Rooms</dt>
              <dd
                className="mt-0.5 text-lg font-semibold tabular-nums text-text"
                data-testid="identities-stat-rooms"
              >
                {stats.rooms}
              </dd>
            </div>
            <div className="bg-panel px-4 py-3">
              <dt className="text-xs text-text-muted">Shared across rooms</dt>
              <dd
                className="mt-0.5 text-lg font-semibold tabular-nums text-text"
                data-testid="identities-stat-shared"
              >
                {stats.shared}
              </dd>
            </div>
            <div className="bg-panel px-4 py-3">
              <dt
                className="text-xs text-text-muted"
                title="Identities that are not your current identity in any room"
              >
                Kept only
              </dt>
              <dd
                className="mt-0.5 text-lg font-semibold tabular-nums text-text"
                data-testid="identities-stat-kept"
              >
                {stats.keptOnly}
              </dd>
            </div>
          </dl>
        ) : null}

        <div className="mt-4 flex justify-end">
          <div className="relative w-full sm:max-w-xs">
            <MagnifyingGlassIcon
              size={16}
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-text-muted"
            />
            <Input
              value={query}
              onChange={(event) => changeQuery(event.target.value)}
              type="text"
              aria-label="Search identities"
              placeholder="Search names, keys, or rooms"
              className="h-9 pr-9 pl-9 text-sm"
              data-testid="identities-search-input"
            />
            {hasQuery ? (
              <button
                type="button"
                onClick={() => changeQuery('')}
                aria-label="Clear search"
                className="absolute top-1/2 right-2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-text-muted transition-colors hover:bg-surface-hover hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                data-testid="identities-search-clear"
              >
                <XIcon size={14} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>

        {!loaded ? (
          <div
            role="status"
            className="mt-4 overflow-hidden rounded-xl border border-border bg-panel"
            data-testid="identities-loading"
          >
            <span className="sr-only">Loading identities…</span>
            <div className="divide-y divide-border">
              {[0, 1, 2, 3].map((index) => (
                <div key={index} className="flex items-center gap-3 px-4 py-4">
                  <Skeleton className="size-9 shrink-0 rounded-full" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <Skeleton className="h-4 w-40 max-w-full" />
                    <Skeleton className="h-3 w-28 max-w-full" />
                  </div>
                  <Skeleton className="hidden h-9 w-44 sm:block" />
                </div>
              ))}
            </div>
          </div>
        ) : rooms.length === 0 ? (
          <div
            className="mt-4 flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-panel px-6 py-12 text-center"
            data-testid="identities-empty"
          >
            <div
              className="grid size-11 place-items-center rounded-full bg-surface text-text-muted"
              aria-hidden="true"
            >
              <IdentificationCardIcon size={20} />
            </div>
            <h2 className="text-sm font-semibold text-text">No identities yet</h2>
            <p className="max-w-sm text-sm text-text-muted">
              Join a room and the identity you use there will appear here.
            </p>
            <Button asChild variant="outline" size="sm" className="mt-1">
              <Link
                to="/discover"
                onClick={() => setMobileView('chat')}
                data-testid="identities-empty-discover"
              >
                Discover rooms
              </Link>
            </Button>
          </div>
        ) : filtered.length === 0 ? (
          <div
            className="mt-4 flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-panel px-6 py-12 text-center"
            data-testid="identities-no-results"
          >
            <h2 className="text-sm font-semibold text-text">No identities match</h2>
            <p className="max-w-sm text-sm text-text-muted">
              Try a different name, identity key, or room name.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-1"
              onClick={() => changeQuery('')}
              data-testid="identities-clear-search"
            >
              Clear search
            </Button>
          </div>
        ) : (
          <section className="mt-4" aria-label="Your identities">
            <div
              className="overflow-hidden rounded-xl border border-border bg-panel"
              data-testid="identities-list"
            >
              {hasQuery ? (
                <p
                  className="border-b border-border px-4 py-2 text-xs text-text-muted"
                  data-testid="identities-result-count"
                >
                  Showing {filtered.length} of {stats.total}{' '}
                  {stats.total === 1 ? 'identity' : 'identities'}
                </p>
              ) : null}
              <ul className="divide-y divide-border">
                {visible.map((identity) => (
                  <IdentityRow
                    key={identity.id}
                    identity={identity}
                    onOpenRoom={handleOpenRoom}
                  />
                ))}
              </ul>
              {filtered.length > visible.length ? (
                <div className="border-t border-border p-3 text-center">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}
                    data-testid="identities-show-more"
                  >
                    Show {Math.min(PAGE_SIZE, filtered.length - visible.length)} more
                  </Button>
                </div>
              ) : null}
            </div>
            <p className="mt-3 text-xs leading-relaxed text-text-muted">
              Identities are signing keys. Select a room to open it, or copy an
              identity key to share it.
            </p>
          </section>
        )}
      </div>
    </div>
  )
}
