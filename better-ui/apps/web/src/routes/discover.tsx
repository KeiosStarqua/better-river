import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { closeDiscover, openDiscover } from '@better-river/client'
import {
  CompassIcon,
  MagnifyingGlassIcon,
  PlusIcon,
  XIcon,
} from '@phosphor-icons/react'
import { Button } from '@better-river/ui/components/button'
import { Input } from '@better-river/ui/components/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@better-river/ui/components/select'
import { useAppStore } from '#/lib/store'
import { DiscoverRoomCard } from '#/components/discover/discover-room-card'
import { extractRoomKey, extractRoomReference } from '#/components/invites/invite-code'

export const Route = createFileRoute('/discover')({
  component: DiscoverPage,
})

type SortKey = 'active' | 'members' | 'name'

const SORT_LABELS: Record<SortKey, string> = {
  active: 'Newest listing',
  members: 'Most members',
  name: 'Name A–Z',
}

function DiscoverPage() {
  const store = useAppStore()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('All')
  const [sort, setSort] = useState<SortKey>('active')
  const [openingRoom, setOpeningRoom] = useState(false)
  const roomKeyQuery = useMemo(
    () => extractRoomKey(query) ?? extractRoomReference(query),
    [query],
  )

  const connectionStatus = store.connectionStatus
  useEffect(() => {
    // The bridge drops Discover GETs sent before its WebSocket is open; without
    // this guard a direct load or reload waits the module's 20s request timeout.
    if (connectionStatus !== 'connected') return
    openDiscover().catch(() => {
      // Connection errors surface through the store's connection status.
    })
    return () => {
      closeDiscover().catch(() => {})
    }
  }, [connectionStatus])

  const categories = useMemo(() => {
    const unique = new Set<string>()
    for (const room of store.discoverRooms) {
      for (const tag of room.tags) {
        if (tag) unique.add(tag)
      }
    }
    return ['All', ...Array.from(unique).sort((a, b) => a.localeCompare(b))]
  }, [store.discoverRooms])

  const filteredRooms = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const matches = store.discoverRooms.filter((room) => {
      if (category !== 'All' && !room.tags.includes(category)) return false
      if (!needle) return true
      return (
        room.name.toLowerCase().includes(needle) ||
        room.description.toLowerCase().includes(needle) ||
        room.id.toLowerCase().includes(needle) ||
        room.tags.some((tag) => tag.toLowerCase().includes(needle))
      )
    })
    return matches.sort((a, b) => {
      if (sort === 'active') return b.lastActivityAt - a.lastActivityAt
      if (sort === 'members') {
        return b.memberCount - a.memberCount || a.name.localeCompare(b.name)
      }
      return a.name.localeCompare(b.name)
    })
  }, [store.discoverRooms, category, query, sort])

  function clearFilters() {
    setQuery('')
    setCategory('All')
  }

  async function openRoomByKey(candidate: string) {
    if (openingRoom) return
    setOpeningRoom(true)
    let roomKey = extractRoomKey(candidate)
    if (!roomKey) {
      roomKey = await store.resolveRoomInput(candidate)
    }
    if (!roomKey) {
      setOpeningRoom(false)
      return
    }
    const existing = store.rooms.find((room) => room.id === roomKey)
    if (!existing) {
      const joinedId = await store.joinRoom(roomKey)
      if (!joinedId) {
        setOpeningRoom(false)
        return
      }
      roomKey = joinedId
    }
    setOpeningRoom(false)
    store.selectRoom(roomKey)
    store.setMobileView('chat')
    void navigate({ to: '/room/$roomId', params: { roomId: roomKey } })
  }

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (roomKeyQuery) void openRoomByKey(roomKeyQuery)
  }

  const hasActiveFilters = query.trim().length > 0 || category !== 'All'
  const showOpenRoom =
    Boolean(roomKeyQuery) &&
    !filteredRooms.some((room) => room.id === roomKeyQuery)

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto">
      <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="inline-flex items-center gap-1.5 text-xs font-medium tracking-wide text-link uppercase">
              <CompassIcon size={14} aria-hidden="true" />
              Explore
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-text">
              Discover rooms
            </h1>
            <p className="mt-1 max-w-xl text-sm text-text-muted">
              Public rooms indexed by Atlas. Join a conversation that interests you, or start your
              own.
            </p>
          </div>
          <Button
            type="button"
            onClick={() => store.updateUi({ createRoomOpen: true })}
            data-testid="discover-create-room-button"
            className="self-start"
          >
            <PlusIcon />
            Create a room
          </Button>
        </header>

        <form role="search" onSubmit={handleSearchSubmit} className="relative mt-6">
          <MagnifyingGlassIcon
            size={16}
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-text-muted"
          />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            type="text"
            aria-label="Search rooms"
            placeholder="Search rooms, topics, tags, or enter a room ID…"
            className="h-10 pr-9 pl-9 text-sm"
            data-testid="discover-search-input"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute top-1/2 right-2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-text-muted transition-colors hover:bg-surface-hover hover:text-text"
              data-testid="discover-search-clear"
            >
              <XIcon size={14} aria-hidden="true" />
            </button>
          ) : null}
        </form>

        {showOpenRoom && roomKeyQuery ? (
          <button
            type="button"
            disabled={openingRoom}
            onClick={() => void openRoomByKey(roomKeyQuery)}
            className="mt-3 flex w-full items-center gap-3 rounded-xl border border-border bg-panel px-4 py-3 text-left transition-colors hover:bg-surface-hover disabled:opacity-60"
            data-testid="discover-open-room-id"
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent-soft text-link">
              <MagnifyingGlassIcon size={16} aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-text">
                {openingRoom ? 'Opening room…' : 'Open room by ID'}
              </span>
              <span className="block truncate font-mono text-xs text-text-muted">
                {roomKeyQuery}
              </span>
            </span>
          </button>
        ) : null}

        {store.discoverStatus === 'ready' ? (
          <>
            <div className="-mx-1 mt-4 flex gap-1.5 overflow-x-auto px-1 pb-1" role="group" aria-label="Filter by tag">
              {categories.map((item) => {
                const active = category === item
                return (
                  <button
                    key={item}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setCategory(item)}
                    data-testid={`discover-category-${item}`}
                    className={[
                      'shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
                      active
                        ? 'border-transparent bg-accent-soft text-link'
                        : 'border-border bg-panel text-text-muted hover:bg-surface-hover hover:text-text',
                    ].join(' ')}
                  >
                    {item}
                  </button>
                )
              })}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <p
                className="text-xs text-text-muted"
                aria-live="polite"
                data-testid="discover-results-count"
              >
                {filteredRooms.length} {filteredRooms.length === 1 ? 'room' : 'rooms'}
                {category !== 'All' ? ` tagged ${category}` : ''}
              </p>
              <div className="flex items-center gap-2">
                <span className="text-xs text-text-muted">Sort</span>
                <Select value={sort} onValueChange={(value) => setSort(value as SortKey)}>
                  <SelectTrigger
                    size="sm"
                    className="w-[140px] bg-panel"
                    aria-label="Sort rooms"
                    data-testid="discover-sort-select"
                  >
                    <SelectValue>{SORT_LABELS[sort]}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">Newest listing</SelectItem>
                    <SelectItem value="members">Most members</SelectItem>
                    <SelectItem value="name">Name A–Z</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </>
        ) : null}

        {store.discoverStatus === 'loading' ? (
          <div
            className="mt-4 flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-panel px-6 py-14 text-center"
            data-testid="discover-loading"
          >
            <h2 className="text-sm font-semibold text-text">Looking for public rooms</h2>
            <p className="text-sm text-text-muted">
              Asking the network. This can take a few seconds.
            </p>
          </div>
        ) : store.discoverStatus === 'error' ? (
          <div
            className="mt-4 flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-panel px-6 py-14 text-center"
            data-testid="discover-error"
          >
            <h2 className="text-sm font-semibold text-text">
              Discover is unavailable right now. Try again.
            </h2>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => store.retryDiscover()}
              data-testid="discover-retry"
            >
              Retry
            </Button>
          </div>
        ) : store.discoverStatus === 'empty' ? (
          <div
            className="mt-4 flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-panel px-6 py-14 text-center"
            data-testid="discover-empty-state"
          >
            <h2 className="text-sm font-semibold text-text">Public rooms will appear here soon.</h2>
            <p className="text-sm text-text-muted">
              Have a link to a room? Join with an invite code in the meantime.
            </p>
          </div>
        ) : store.discoverStatus === 'hidden' ? (
          <div
            className="mt-4 flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-panel px-6 py-14 text-center"
            data-testid="discover-hidden-state"
          >
            <h2 className="text-sm font-semibold text-text">
              All listed rooms are hidden by safe search.
            </h2>
          </div>
        ) : filteredRooms.length > 0 ? (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {filteredRooms.map((room) => (
              <DiscoverRoomCard key={room.id} room={room} />
            ))}
          </div>
        ) : (
          <div
            className="mt-4 flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-panel px-6 py-14 text-center"
            data-testid="discover-empty-state"
          >
            <div className="grid size-11 place-items-center rounded-full bg-surface text-text-muted" aria-hidden="true">
              <MagnifyingGlassIcon size={20} />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-text">No rooms found</h2>
              <p className="mt-1 text-sm text-text-muted">
                Try a different search or tag, or clear your filters to see every room.
              </p>
            </div>
            {hasActiveFilters ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={clearFilters}
                data-testid="discover-clear-filters"
              >
                Clear filters
              </Button>
            ) : null}
          </div>
        )}
      </div>
    </div>
  )
}
