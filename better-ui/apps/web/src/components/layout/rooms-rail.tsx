import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { Link, useNavigate, useRouterState } from '@tanstack/react-router'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  ArchiveIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  AtIcon,
  BellIcon,
  CheckCircleIcon,
  CompassIcon,
  DesktopIcon,
  DotsThreeVerticalIcon,
  DotsSixVerticalIcon,
  GearIcon,
  IdentificationCardIcon,
  LockIcon,
  MagnifyingGlassIcon,
  MoonIcon,
  PencilSimpleIcon,
  PlusIcon,
  PushPinIcon,
  SignOutIcon,
  SunIcon,
  TrayIcon,
  XIcon,
} from '@phosphor-icons/react'
import { Button } from '@better-river/ui/components/button'
import { Input } from '@better-river/ui/components/input'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@better-river/ui/components/popover'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@better-river/ui/components/dropdown-menu'
import { StatusDot } from '@better-river/ui/components/arc/status-dot/status-dot'
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@better-river/ui/components/tabs'
import { DragDropProvider } from '@dnd-kit/react'
import { isSortable, useSortable } from '@dnd-kit/react/sortable'
import { cn } from '@better-river/ui/lib/utils'
import { toast } from 'sonner'
import { OlderRooms } from '#/components/rooms/older-rooms'
import { NAME_TAG_SEPARATOR } from '#/lib/name-collision'
import { BetterRiverRoomButton } from '#/components/rooms/better-river-room-button'
import { useAppStore } from '#/lib/store'
import { useLongPress } from '#/lib/use-long-press'
import type { DmThread, Member, Room, SyncStatus, ThemeMode } from '#/lib/types'
import { extractRoomKey, extractRoomReference } from '#/components/invites/invite-code'
import { avatarStyle, formatRelative, hueForName, initials } from '#/lib/format'

const CONNECTION_META: Record<
  SyncStatus,
  {
    label: string
    tone: 'success' | 'warning' | 'neutral' | 'danger'
    shape: 'dot' | 'ring' | 'diamond'
    pulse: boolean
  }
> = {
  connected: { label: 'Connected', tone: 'success', shape: 'dot', pulse: true },
  connecting: { label: 'Connecting', tone: 'warning', shape: 'ring', pulse: true },
  disconnected: { label: 'Disconnected', tone: 'neutral', shape: 'ring', pulse: false },
  error: { label: 'Error', tone: 'danger', shape: 'diamond', pulse: false },
}

const THEME_ORDER: ThemeMode[] = ['auto', 'light', 'dark']

const THEME_META: Record<ThemeMode, { label: string; Icon: typeof SunIcon }> = {
  auto: { label: 'Auto', Icon: DesktopIcon },
  light: { label: 'Light', Icon: SunIcon },
  dark: { label: 'Dark', Icon: MoonIcon },
}

function plainText(body: string): string {
  return body
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[`*_~>#]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function AvatarDisc({
  name,
  hue,
  size = 'md',
}: {
  name: string
  hue: number
  size?: 'sm' | 'md'
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex shrink-0 items-center justify-center rounded-lg font-bold',
        size === 'md' ? 'h-8 w-8 text-xs' : 'h-6 w-6 text-[11px]',
      )}
      style={avatarStyle(hue)}
    >
      {initials(name)}
    </span>
  )
}

function SortableRoom({
  id,
  index,
  disabled,
  children,
}: {
  id: string
  index: number
  disabled: boolean
  children: ReactNode
}) {
  const { ref, handleRef, isDragSource } = useSortable({ id, index, disabled })
  return (
    <div
      ref={ref}
      className={cn('group relative', isDragSource && 'z-10 opacity-60')}
    >
      <button
        ref={handleRef}
        type="button"
        disabled={disabled}
        tabIndex={-1}
        aria-label="Drag to reorder room"
        title="Drag to reorder"
        className="absolute left-0 top-1/2 z-10 flex size-6 -translate-y-1/2 cursor-grab touch-none items-center justify-center rounded text-text-muted opacity-0 transition-opacity hover:bg-surface hover:text-text focus-visible:opacity-100 disabled:cursor-default disabled:opacity-0 group-hover:opacity-100"
        data-testid={`room-drag-handle-${id}`}
      >
        <DotsSixVerticalIcon className="size-3.5" aria-hidden="true" />
      </button>
      {children}
    </div>
  )
}

function RoomRow({
  room,
  filteredIndex,
  roomIndex,
  active,
  dragDisabled,
  tabbable,
  onOpened,
  onRowKeyDown,
}: {
  room: Room
  filteredIndex: number
  roomIndex: number
  active: boolean
  dragDisabled: boolean
  tabbable: boolean
  onOpened: () => void
  onRowKeyDown: (event: ReactKeyboardEvent<HTMLAnchorElement>) => void
}) {
  const store = useAppStore()
  const [menuOpen, setMenuOpen] = useState(false)
  const longPress = useLongPress({ onLongPress: () => setMenuOpen(true) })
  const messages = store.messagesByRoom[room.id]
  const lastMessage = messages?.[messages.length - 1]
  const fromSelf = lastMessage?.authorId === store.identity.id
  const snippet = !lastMessage
    ? room.description
    : lastMessage.kind === 'join'
      ? `${fromSelf ? 'You' : lastMessage.authorName} joined`
      : plainText(lastMessage.body)
        ? `${fromSelf ? 'You' : lastMessage.authorName}: ${plainText(lastMessage.body)}`
        : room.description

  return (
    <SortableRoom
      id={room.id}
      index={filteredIndex}
      disabled={dragDisabled}
    >
      <Link
        to="/room/$roomId"
        params={{ roomId: room.id }}
        {...longPress}
        tabIndex={tabbable ? 0 : -1}
        onKeyDown={onRowKeyDown}
        onClick={() => {
          onOpened()
          store.selectRoom(room.id)
          store.setMobileView('chat')
        }}
        aria-current={active ? 'page' : undefined}
        className={cn(
          'flex items-start gap-2.5 rounded-lg py-2 pl-6 pr-12 outline-none transition-colors [-webkit-touch-callout:none] focus-visible:ring-2 focus-visible:ring-ring md:pr-8',
          active
            ? 'bg-accent-soft text-link'
            : 'text-text hover:bg-row-hover',
        )}
        data-testid={`room-item-${room.id}`}
      >
        <AvatarDisc name={room.name} hue={room.avatarHue} />
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-1.5">
            <span
              className={cn(
                'min-w-0 flex-1 truncate text-sm font-semibold',
                active && 'text-link',
              )}
            >
              {room.name}
            </span>
            <span className="flex shrink-0 items-center gap-1">
              {room.pinned && (
                <PushPinIcon
                  className={cn(
                    'size-3 shrink-0',
                    active ? 'text-link' : 'text-text-muted',
                  )}
                  aria-label="Pinned"
                  role="img"
                />
              )}
              {room.privacy === 'private' && (
                <LockIcon
                  className={cn(
                    'size-3 shrink-0',
                    active ? 'text-link' : 'text-text-muted',
                  )}
                  aria-label="Private room"
                  role="img"
                />
              )}
              <span
                className={cn(
                  'shrink-0 text-[12px] tabular-nums',
                  active ? 'text-link' : 'text-text-muted',
                )}
              >
                {formatRelative(room.lastActivityAt)}
              </span>
            </span>
          </span>
          <span className="mt-0.5 flex min-w-0 items-center gap-1.5">
            <span
              title={snippet}
              className={cn(
                'min-w-0 flex-1 truncate text-xs',
                active ? 'text-link' : 'text-text-muted',
              )}
            >
              {snippet}
            </span>
            {room.mentionCount > 0 && (
              <span
                className="shrink-0 rounded-full bg-danger px-1.5 py-px text-[11px] font-bold leading-tight text-white"
                aria-label={`${room.mentionCount} mentions`}
              >
                @{room.mentionCount}
              </span>
            )}
            {room.unreadCount > 0 && (
              <span
                className="min-w-4 shrink-0 rounded-full bg-link px-1 py-px text-center text-[11px] font-bold leading-tight text-bg"
                aria-label={`${room.unreadCount} unread`}
              >
                {room.unreadCount}
              </span>
            )}
          </span>
        </span>
      </Link>
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="absolute right-0 top-1/2 size-11 -translate-y-1/2 text-text-muted opacity-60 transition-opacity hover:bg-surface hover:text-text focus-visible:opacity-100 data-[state=open]:opacity-100 md:right-1 md:size-6 md:opacity-0 md:group-hover:opacity-100"
            aria-label={`Actions for ${room.name}`}
            title="Room actions"
            data-testid={`room-actions-${room.id}`}
          >
            <DotsThreeVerticalIcon
              className="size-4"
              aria-hidden="true"
            />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem
            onSelect={() => store.updateUi({ editRoomId: room.id })}
          >
            <PencilSimpleIcon className="size-4" aria-hidden="true" />
            {room.isOwner ? 'Edit room' : 'Edit topic'}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => store.updateUi({ notificationRoomId: room.id })}
          >
            <BellIcon className="size-4" aria-hidden="true" />
            Notifications
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => store.updateRoom(room.id, { pinned: !room.pinned })}
          >
            <PushPinIcon className="size-4" aria-hidden="true" />
            {room.pinned ? 'Unpin' : 'Pin'}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            disabled={roomIndex <= 0}
            onSelect={() => store.reorderRoom(room.id, 'up')}
          >
            <ArrowUpIcon className="size-4" aria-hidden="true" />
            Move up
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={roomIndex >= store.rooms.length - 1}
            onSelect={() => store.reorderRoom(room.id, 'down')}
          >
            <ArrowDownIcon className="size-4" aria-hidden="true" />
            Move down
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            disabled={room.unreadCount === 0 && room.mentionCount === 0}
            onSelect={() =>
              store.updateRoom(room.id, {
                unreadCount: 0,
                mentionCount: 0,
              })
            }
          >
            <CheckCircleIcon className="size-4" aria-hidden="true" />
            Mark read
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onSelect={() => store.updateUi({ leaveRoomId: room.id })}
            data-testid={`leave-room-action-${room.id}`}
          >
            <SignOutIcon className="size-4" aria-hidden="true" />
            Leave room
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </SortableRoom>
  )
}

function DmRow({
  thread,
  name,
  hue,
  active,
  tabbable,
  onOpened,
}: {
  thread: DmThread
  name: string
  hue: number
  active: boolean
  tabbable: boolean
  onOpened: () => void
}) {
  const store = useAppStore()
  const [menuOpen, setMenuOpen] = useState(false)
  const longPress = useLongPress({ onLongPress: () => setMenuOpen(true) })
  const lastMessage = thread.messages[thread.messages.length - 1]
  const preview = lastMessage
    ? `${lastMessage.senderId === store.identity.id ? 'You: ' : ''}${plainText(lastMessage.body)}`
    : 'No messages yet'

  return (
    <div className="group relative">
      <Link
        to="/dm/$memberId"
        params={{ memberId: thread.memberId }}
        {...longPress}
        tabIndex={tabbable ? 0 : -1}
        onClick={() => {
          onOpened()
          store.selectDm(thread.memberId)
          store.setMobileView('chat')
        }}
        aria-current={active ? 'page' : undefined}
        className={cn(
          'flex items-center gap-2.5 rounded-lg py-2 pl-2 pr-12 outline-none transition-colors [-webkit-touch-callout:none] focus-visible:ring-2 focus-visible:ring-ring sm:pr-8',
          active
            ? 'bg-accent-soft text-link'
            : 'text-text hover:bg-row-hover',
        )}
        data-testid={`dm-item-${thread.memberId}`}
      >
        <AvatarDisc name={name} hue={hue} />
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-1.5">
            <span
              className={cn(
                'min-w-0 flex-1 truncate text-sm font-semibold',
                active && 'text-link',
              )}
            >
              {name}
            </span>
            <span
              className={cn(
                'shrink-0 text-[12px] tabular-nums',
                active ? 'text-link' : 'text-text-muted',
              )}
            >
              {formatRelative(thread.lastActivityAt)}
            </span>
          </span>
          <span className="mt-0.5 flex min-w-0 items-center gap-1.5">
            <span
              title={preview}
              className={cn(
                'min-w-0 flex-1 truncate text-xs',
                active ? 'text-link' : 'text-text-muted',
              )}
            >
              {preview}
            </span>
            {thread.unreadCount > 0 && (
              <span
                className="min-w-4 shrink-0 rounded-full bg-link px-1 py-px text-center text-[11px] font-bold leading-tight text-bg"
                aria-label={`${thread.unreadCount} unread`}
              >
                {thread.unreadCount}
              </span>
            )}
          </span>
        </span>
      </Link>
      <button
        type="button"
        aria-label={`Archive conversation with ${name}`}
        title="Archive this conversation. It will return if either of you sends a new DM."
        data-testid={`dm-archive-${thread.memberId}`}
        onClick={(event) => {
          event.preventDefault()
          store.archiveDmThread(thread.roomId, thread.memberId)
          toast('Conversation archived', {
            description: 'It returns if either of you sends a new DM.',
            duration: 8000,
            action: {
              label: 'Undo',
              onClick: () =>
                store.unarchiveDmThread(thread.roomId, thread.memberId),
            },
          })
        }}
        className="absolute right-0 top-1/2 inline-flex size-11 -translate-y-1/2 items-center justify-center rounded text-text-muted opacity-100 transition hover:bg-surface hover:text-danger sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 md:right-1 md:size-6"
      >
        <ArchiveIcon className="size-3.5" aria-hidden="true" />
      </button>
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger asChild>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-2 top-1/2 size-px -translate-y-1/2"
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem
            data-testid={`dm-archive-menu-${thread.memberId}`}
            onSelect={() => {
              store.archiveDmThread(thread.roomId, thread.memberId)
              toast('Conversation archived', {
                description: 'It returns if either of you sends a new DM.',
                duration: 8000,
                action: {
                  label: 'Undo',
                  onClick: () =>
                    store.unarchiveDmThread(thread.roomId, thread.memberId),
                },
              })
            }}
          >
            <ArchiveIcon className="size-4" aria-hidden="true" />
            Archive conversation
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

export function RoomsRail() {
  const store = useAppStore()
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const navigate = useNavigate()
  const [roomQuery, setRoomQuery] = useState('')
  const [dmQuery, setDmQuery] = useState('')
  const [openingRoom, setOpeningRoom] = useState(false)
  const [openError, setOpenError] = useState<string | null>(null)
  const [mentionsOpen, setMentionsOpen] = useState(false)
  const [archivedDmsOpen, setArchivedDmsOpen] = useState(false)
  const [draggingRoom, setDraggingRoom] = useState(false)
  const [dmPickerOpen, setDmPickerOpen] = useState(false)
  const [dmPickerQuery, setDmPickerQuery] = useState('')
  const [railTab, setRailTab] = useState<'rooms' | 'dms'>(() =>
    pathname.startsWith('/dm/') ? 'dms' : 'rooms',
  )
  const roomListRef = useRef<HTMLDivElement>(null)
  const [roomListEl, setRoomListEl] = useState<HTMLDivElement | null>(null)
  const setRoomListRef = useCallback((node: HTMLDivElement | null) => {
    roomListRef.current = node
    setRoomListEl(node)
  }, [])
  const searchInputRef = useRef<HTMLInputElement>(null)
  const query = railTab === 'rooms' ? roomQuery : dmQuery
  const setQuery = (next: string) => {
    if (railTab === 'rooms') setRoomQuery(next)
    else setDmQuery(next)
  }

  // Keep the rail on the section of the conversation that was opened from
  // elsewhere (avatar menu, mobile Chat tab, deep link).
  useEffect(() => {
    if (pathname.startsWith('/dm/')) setRailTab('dms')
    else if (pathname.startsWith('/room/')) setRailTab('rooms')
  }, [pathname])

  // "/" or Ctrl/Cmd+K focuses rail search while the rail is visible.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const typing =
        !!target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      const slash =
        event.key === '/' && !event.metaKey && !event.ctrlKey && !event.altKey
      const cmdK =
        (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k'
      if (typing || (!slash && !cmdK)) return
      const input = searchInputRef.current
      if (!input || input.offsetParent === null) return
      event.preventDefault()
      input.focus()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  // Sync the store's theme state with the preference the root script applied.
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem('theme')
      if (stored === 'auto' || stored === 'light' || stored === 'dark') {
        store.setTheme(stored)
      }
    } catch {
      // localStorage unavailable; keep the in-memory theme.
    }
    // Runs once on mount: the stored preference was applied by the root init script.
  }, [])

  const unreadMentions = useMemo(
    () =>
      store.mentions
        .filter((mention) => !mention.read)
        .sort((a, b) => b.timestamp - a.timestamp),
    [store.mentions],
  )
  const sortedMentions = useMemo(
    () =>
      [...store.mentions].sort(
        (a, b) => Number(a.read) - Number(b.read) || b.timestamp - a.timestamp,
      ),
    [store.mentions],
  )

  const pendingInvites = useMemo(
    () => store.invitations.filter((invite) => invite.status === 'pending').length,
    [store.invitations],
  )

  const fullRoomKey = useMemo(() => extractRoomKey(query), [query])
  const roomKeyQuery = useMemo(
    () => fullRoomKey ?? extractRoomReference(query),
    [fullRoomKey, query],
  )
  const roomKeyJoined = fullRoomKey
    ? store.rooms.some((room) => room.id === fullRoomKey)
    : false

  const filteredRooms = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return store.rooms
    return store.rooms.filter(
      (room) =>
        room.name.toLowerCase().includes(q) ||
        room.description.toLowerCase().includes(q) ||
        room.id.toLowerCase().includes(q),
    )
  }, [query, store.rooms])

  const roomVirtualizer = useVirtualizer({
    count: filteredRooms.length,
    getScrollElement: () => roomListEl,
    estimateSize: () => 64,
    // Mount every row during drag so dnd-kit keeps all sortable targets registered.
    overscan: draggingRoom ? filteredRooms.length : 6,
    getItemKey: (index) => filteredRooms[index].id,
  })

  async function openRoomByKey(candidate: string) {
    if (openingRoom) return
    setOpeningRoom(true)
    setOpenError(null)
    let roomKey = extractRoomKey(candidate)
    if (!roomKey) {
      roomKey = await store.resolveRoomInput(candidate)
    }
    setOpeningRoom(false)
    if (!roomKey) {
      setOpenError('Could not find a room for that link or ID.')
      return
    }
    const existing = store.rooms.find((room) => room.id === roomKey)
    if (!existing) {
      // Unjoined keys open the read-only preview, which shows room details and
      // handles Join (proof-of-work progress and retry live there).
      setQuery('')
      store.setMobileView('chat')
      void navigate({ to: '/public-room', search: { room: roomKey } })
      return
    }
    setQuery('')
    store.selectRoom(roomKey)
    store.setMobileView('chat')
    void navigate({ to: '/room/$roomId', params: { roomId: roomKey } })
  }

  const { membersById, otherMembers } = useMemo(() => {
    const byId = new Map<string, Member>()
    for (const members of Object.values(store.membersByRoom)) {
      for (const member of members) {
        if (!byId.has(member.id)) byId.set(member.id, member)
      }
    }
    const roomsByMember = new Map<string, string[]>()
    const roomNameById = new Map(store.rooms.map((room) => [room.id, room.name]))
    for (const [roomId, members] of Object.entries(store.membersByRoom)) {
      const roomName = roomNameById.get(roomId)
      if (!roomName) continue
      for (const member of members) {
        if (
          member.isSelf ||
          member.isBanned ||
          member.id === store.identity.id
        ) {
          continue
        }
        const names = roomsByMember.get(member.id) ?? []
        if (!names.includes(roomName)) names.push(roomName)
        roomsByMember.set(member.id, names)
      }
    }
    const others = [...byId.values()]
      .filter(
        (member) =>
          !member.isSelf &&
          member.id !== store.identity.id &&
          !member.isBanned,
      )
      .sort((a, b) => a.displayName.localeCompare(b.displayName))
      .map((member) => ({
        member,
        roomNames: roomsByMember.get(member.id) ?? [],
      }))
    return { membersById: byId, otherMembers: others }
  }, [store.rooms, store.membersByRoom, store.identity.id])

  const filteredOtherMembers = useMemo(() => {
    const q = dmPickerQuery.trim().toLowerCase()
    if (!q) return otherMembers
    return otherMembers.filter(
      ({ member, roomNames }) =>
        member.displayName.toLowerCase().includes(q) ||
        (member.nameTag ?? '').toLowerCase().includes(q) ||
        roomNames.some((roomName) => roomName.toLowerCase().includes(q)),
    )
  }, [otherMembers, dmPickerQuery])

  const sortedDmThreads = useMemo(
    () => [...store.dmThreads].sort((a, b) => b.lastActivityAt - a.lastActivityAt),
    [store.dmThreads],
  )
  const activeDmThreads = useMemo(
    () => sortedDmThreads.filter((thread) => !thread.archived),
    [sortedDmThreads],
  )
  const archivedDmThreads = useMemo(
    () => sortedDmThreads.filter((thread) => thread.archived),
    [sortedDmThreads],
  )
  const filteredDmThreads = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return activeDmThreads
    return activeDmThreads.filter((thread) => {
      const member = membersById.get(thread.memberId)
      const name = member?.displayName ?? thread.memberId
      const lastMessage = thread.messages[thread.messages.length - 1]
      return (
        name.toLowerCase().includes(q) ||
        (lastMessage?.body.toLowerCase().includes(q) ?? false)
      )
    })
  }, [query, activeDmThreads, membersById])

  const unreadRooms = useMemo(
    () => store.rooms.reduce((total, room) => total + room.unreadCount, 0),
    [store.rooms],
  )
  const unreadDms = useMemo(
    () => activeDmThreads.reduce((total, thread) => total + thread.unreadCount, 0),
    [activeDmThreads],
  )

  function handleRoomKeyDown(
    event: ReactKeyboardEvent<HTMLAnchorElement>,
    index: number,
  ) {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const last = filteredRooms.length - 1
    if (last < 0) return
    const next =
      event.key === 'ArrowDown'
        ? Math.min(index + 1, last)
        : event.key === 'ArrowUp'
          ? Math.max(index - 1, 0)
          : event.key === 'Home'
            ? 0
            : last
    const room = filteredRooms[next]
    if (!room) return
    roomVirtualizer.scrollToIndex(next)
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        roomListRef.current
          ?.querySelector<HTMLElement>(`[data-testid="room-item-${room.id}"]`)
          ?.focus()
      })
    })
  }

  function handleDmKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    const links = [
      ...event.currentTarget.querySelectorAll<HTMLElement>(
        '[data-testid^="dm-item-"]',
      ),
    ]
    const target = (event.target as HTMLElement).closest<HTMLElement>(
      '[data-testid^="dm-item-"]',
    )
    const index = target ? links.indexOf(target) : -1
    if (index < 0) return
    event.preventDefault()
    const last = links.length - 1
    const next =
      event.key === 'ArrowDown'
        ? Math.min(index + 1, last)
        : event.key === 'ArrowUp'
          ? Math.max(index - 1, 0)
          : event.key === 'Home'
            ? 0
            : last
    links[next]?.focus()
  }

  const connection = CONNECTION_META[store.connectionStatus]

  const themeMeta = THEME_META[store.theme]
  const cycleTheme = () => {
    const index = THEME_ORDER.indexOf(store.theme)
    const next = THEME_ORDER[(index + 1) % THEME_ORDER.length]
    try {
      window.localStorage.setItem('theme', next)
    } catch {
      // localStorage unavailable; the in-memory theme still updates.
    }
    store.setTheme(next)
  }

  const openMention = (mentionId: string, roomId: string, messageId: string) => {
    store.markMentionRead(mentionId)
    store.selectRoom(roomId)
    store.setMobileView('chat')
    setMentionsOpen(false)
    // Route hash drives the deep-link jump/highlight in MessageList.
    void navigate({
      to: '/room/$roomId',
      params: { roomId },
      hash: messageId || undefined,
    })
  }

  const ThemeIcon = themeMeta.Icon

  return (
    <aside
      data-testid="rooms-rail"
      aria-label="Rooms and direct messages"
      className={cn(
        'flex h-full min-h-0 w-full flex-col border-border bg-rail md:w-64 md:shrink-0 md:border-r',
        store.mobileView === 'rooms' ? 'flex' : 'hidden md:flex',
      )}
    >
      <header className="flex h-18 shrink-0 flex-col justify-center gap-1 border-b border-border px-3 py-2">
        <div className="flex items-center gap-2">
          <Link
            to="/"
            onClick={() => store.setMobileView('chat')}
            aria-label="Better River home"
            title="Better River home"
            className="flex min-w-0 items-center gap-2 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <img
              src={`${import.meta.env.BASE_URL}river_logo.svg`}
              alt=""
              className="h-7 w-7 shrink-0"
            />
            <span className="min-w-0 truncate text-lg font-black tracking-tight text-text">
              Better River
            </span>
          </Link>
          {store.connectionStatus === 'connected' && (
            <span
              role="status"
              className="inline-flex shrink-0 items-center"
              aria-label={`Network status: ${connection.label}`}
              title={`Network: ${connection.label}`}
              data-testid="connection-status"
            >
              <StatusDot
                status={store.connectionStatus}
                label={connection.label}
                tone={connection.tone}
                shape={connection.shape}
                pulse={connection.pulse}
                size="sm"
                showLabel={false}
              />
            </span>
          )}
          <div className="ml-auto flex shrink-0 items-center gap-1">
            <span className="sr-only" aria-live="polite">
              Theme: {themeMeta.label}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="size-11 md:size-7"
              onClick={cycleTheme}
              aria-label={`Theme: ${themeMeta.label}. Click to change theme.`}
              title={`Theme: ${themeMeta.label}`}
              data-testid="theme-toggle"
            >
              <ThemeIcon className="size-4" aria-hidden="true" />
            </Button>
            <Popover open={mentionsOpen} onOpenChange={setMentionsOpen}>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="relative size-11 md:size-7"
                  aria-label={
                    unreadMentions.length > 0
                      ? `Mentions, ${unreadMentions.length} unread`
                      : 'Mentions'
                  }
                  title="Mentions"
                  data-testid="mentions-inbox-button"
                >
                  <AtIcon className="size-4" aria-hidden="true" />
                  {unreadMentions.length > 0 && (
                    <span
                      className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[11px] font-bold leading-none text-white"
                      aria-hidden="true"
                    >
                      {unreadMentions.length > 9 ? '9+' : unreadMentions.length}
                    </span>
                  )}
                </Button>
              </PopoverTrigger>
              <PopoverContent
                align="start"
                side="right"
                sideOffset={8}
                className="w-80 max-w-[calc(100vw-1rem)] p-0"
              >
                <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
                  <span className="text-sm font-semibold text-text">Mentions</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    disabled={unreadMentions.length === 0}
                    onClick={() => store.markAllMentionsRead()}
                    data-testid="mentions-mark-all-read"
                  >
                    Mark all read
                  </Button>
                </div>
                {sortedMentions.length === 0 ? (
                  <p className="px-3 py-6 text-center text-xs text-text-muted">
                    No mentions yet. You will see them here when someone @mentions
                    you.
                  </p>
                ) : (
                  <ul className="max-h-80 overflow-y-auto">
                    {sortedMentions.map((mention) => (
                      <li key={mention.id} className="border-b border-border last:border-b-0">
                        <button
                          type="button"
                          onClick={() =>
                            openMention(mention.id, mention.roomId, mention.messageId)
                          }
                          className={cn(
                            'flex w-full items-start gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-row-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                            !mention.read && 'bg-accent-soft',
                          )}
                          data-testid={`mention-item-${mention.id}`}
                        >
                          <AvatarDisc
                            name={mention.authorName}
                            hue={mention.authorHue}
                            size="sm"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="flex items-baseline gap-2">
                              <span className="truncate text-xs font-semibold text-text">
                                {mention.authorName}
                              </span>
                              <span className="truncate text-[12px] text-text-muted">
                                {mention.roomName}
                              </span>
                              <span className="ml-auto shrink-0 text-[12px] tabular-nums text-text-muted">
                                {formatRelative(mention.timestamp)}
                              </span>
                            </span>
                            <span className="mt-0.5 line-clamp-2 block text-xs leading-snug text-text-secondary">
                              {mention.preview}
                            </span>
                          </span>
                          {!mention.read && (
                            <span
                              className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-link"
                              aria-label="Unread"
                            />
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </PopoverContent>
            </Popover>
          </div>
        </div>
        {store.connectionStatus !== 'connected' && (
          <div
            role="status"
            className="inline-flex w-fit items-center gap-1 rounded-full border border-border bg-panel px-2 py-0.5 text-xs"
            aria-label={`Network status: ${connection.label}`}
            title={`Network: ${connection.label}`}
            data-testid="connection-status"
          >
            <StatusDot
              status={store.connectionStatus}
              label={connection.label}
              tone={connection.tone}
              shape={connection.shape}
              pulse={connection.pulse}
              size="sm"
            />
          </div>
        )}
      </header>

      <Tabs
        value={railTab}
        onValueChange={(value) => {
          setRailTab(value as 'rooms' | 'dms')
        }}
        className="flex min-h-0 flex-1 flex-col gap-0"
      >
        <TabsList className="mx-3 mb-2 grid w-auto shrink-0 grid-cols-2 group-data-horizontal/tabs:h-[52px] md:group-data-horizontal/tabs:h-8">
          <TabsTrigger
            value="rooms"
            data-testid="rail-tab-rooms"
            className="data-[state=inactive]:text-text-secondary dark:data-[state=inactive]:text-text-secondary"
          >
            Rooms
            {unreadRooms > 0 ? (
              <span
                role="img"
                className="size-2 shrink-0 rounded-full bg-link"
                aria-label={`${unreadRooms} unread`}
                title={`${unreadRooms} unread`}
              />
            ) : null}
          </TabsTrigger>
          <TabsTrigger
            value="dms"
            data-testid="rail-tab-dms"
            className="data-[state=inactive]:text-text-secondary dark:data-[state=inactive]:text-text-secondary"
          >
            DMs
            {unreadDms > 0 ? (
              <span
                role="img"
                className="size-2 shrink-0 rounded-full bg-link"
                aria-label={`${unreadDms} unread`}
                title={`${unreadDms} unread`}
              />
            ) : null}
          </TabsTrigger>
        </TabsList>

        <div className="flex shrink-0 items-center gap-2 px-3 pb-2">
          <div className="relative min-w-0 flex-1">
            <MagnifyingGlassIcon
              className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-text-muted"
              aria-hidden="true"
            />
            <Input
              ref={searchInputRef}
              type="search"
              value={query}
              onChange={(event) => {
                setOpenError(null)
                setQuery(event.target.value)
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && query) {
                  event.preventDefault()
                  setQuery('')
                  return
                }
                if (
                  railTab === 'rooms' &&
                  event.key === 'Enter' &&
                  roomKeyQuery
                ) {
                  event.preventDefault()
                  void openRoomByKey(roomKeyQuery)
                }
              }}
              placeholder={railTab === 'rooms' ? 'Search rooms' : 'Search DMs'}
              aria-label={
                railTab === 'rooms'
                  ? 'Search rooms or enter a room ID'
                  : 'Search direct messages'
              }
              aria-keyshortcuts="/ Control+K Meta+K"
              title={
                railTab === 'rooms'
                  ? 'Search rooms (press /)'
                  : 'Search DMs (press /)'
              }
              className="h-11 bg-panel pl-7 pr-11 text-xs md:h-8 md:pr-7 md:text-xs"
              data-testid="room-search-input"
            />
            {query.length > 0 && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-0 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-md text-text-muted hover:bg-surface hover:text-text md:size-6"
                aria-label={
                  railTab === 'rooms'
                    ? 'Clear room search'
                    : 'Clear direct message search'
                }
              >
                <XIcon className="size-3" aria-hidden="true" />
              </button>
            )}
          </div>
          {railTab === 'rooms' ? (
            <>
              <Button
                type="button"
                size="icon"
                className="size-11 md:size-8"
                onClick={() => store.updateUi({ createRoomOpen: true })}
                aria-label="New room"
                title="New room"
                data-testid="create-room-button"
              >
                <PlusIcon className="size-4" aria-hidden="true" />
              </Button>
              <Button
                asChild
                variant="outline"
                size="icon"
                className="size-11 md:size-8"
              >
                <Link
                  to="/discover"
                  onClick={() => store.setMobileView('chat')}
                  aria-label="Discover rooms"
                  title="Discover rooms"
                  data-testid="discover-rooms-button"
                >
                  <CompassIcon className="size-4" aria-hidden="true" />
                </Link>
              </Button>
            </>
          ) : (
            <Popover
              open={dmPickerOpen}
              onOpenChange={(open) => {
                setDmPickerOpen(open)
                if (!open) setDmPickerQuery('')
              }}
            >
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="size-11 md:size-8"
                  aria-label="New message"
                  title="New message"
                  data-testid="new-dm-button"
                >
                  <PlusIcon className="size-4" aria-hidden="true" />
                </Button>
              </PopoverTrigger>
              <PopoverContent
                align="end"
                sideOffset={6}
                className="w-64 max-w-[calc(100vw-1rem)] p-0"
              >
                <div className="border-b border-border p-2">
                  <div className="relative">
                    <MagnifyingGlassIcon
                      className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-text-muted"
                      aria-hidden="true"
                    />
                    <Input
                      type="search"
                      autoFocus
                      value={dmPickerQuery}
                      onChange={(event) => setDmPickerQuery(event.target.value)}
                      placeholder="Find a member"
                      aria-label="Find a member to message"
                      className="h-9 bg-panel pl-7 pr-2 text-xs md:text-xs"
                      data-testid="new-dm-search-input"
                    />
                  </div>
                </div>
                <div className="max-h-72 overflow-y-auto p-1">
                  {otherMembers.length === 0 ? (
                    <p className="px-1.5 py-2 text-xs text-text-muted">
                      No members to message yet.
                    </p>
                  ) : filteredOtherMembers.length === 0 ? (
                    <p className="px-1.5 py-2 text-xs text-text-muted">
                      No members match your search
                    </p>
                  ) : (
                    filteredOtherMembers.map(({ member, roomNames }) => (
                      <Link
                        key={member.id}
                        to="/dm/$memberId"
                        params={{ memberId: member.id }}
                        onClick={() => {
                          setDmPickerOpen(false)
                          setDmPickerQuery('')
                          store.selectDm(member.id)
                          store.setMobileView('chat')
                        }}
                        data-testid={`new-dm-item-${member.id}`}
                        className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-text outline-none transition-colors hover:bg-row-hover focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <AvatarDisc
                          name={member.displayName}
                          hue={member.avatarHue}
                          size="sm"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate">
                            {member.displayName}
                            {member.nameTag ? (
                              <span className="ml-1 font-mono text-[11px] font-normal text-text-muted">
                                {NAME_TAG_SEPARATOR}
                                {member.nameTag}
                              </span>
                            ) : null}
                          </span>
                          {roomNames.length > 0 ? (
                            <span className="block truncate text-[11px] text-text-muted">
                              {roomNames.slice(0, 2).join(', ')}
                              {roomNames.length > 2
                                ? ` +${roomNames.length - 2}`
                                : ''}
                            </span>
                          ) : null}
                        </span>
                      </Link>
                    ))
                  )}
                </div>
              </PopoverContent>
            </Popover>
          )}
        </div>

      <TabsContent
        value="rooms"
        data-testid="rail-panel-rooms"
        className="flex min-h-0 flex-1 flex-col overflow-hidden px-2 pb-3"
      >
        <div data-testid="room-list" className="flex min-h-0 flex-1 flex-col">
          {roomKeyQuery && !roomKeyJoined ? (
            <div
              className="mx-1 mb-0.5 shrink-0 rounded-lg border border-border bg-panel px-3 py-2 text-xs text-text"
              data-testid="room-search-open-room-card"
            >
              <button
                type="button"
                disabled={openingRoom}
                onClick={() => void openRoomByKey(roomKeyQuery)}
                className="flex w-full items-center gap-2 rounded-md text-left transition-colors hover:text-link focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                data-testid="room-search-open-room"
              >
                <AvatarDisc
                  name={roomKeyQuery.slice(0, 2)}
                  hue={hueForName(roomKeyQuery)}
                  size="sm"
                />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">
                    {openingRoom ? 'Resolving room…' : 'Preview room'}
                  </span>
                  <span className="block truncate font-mono text-[11px] text-text-muted">
                    {roomKeyQuery}
                  </span>
                </span>
              </button>
              <p className="mt-1 text-[11px] text-text-muted">
                Opens a read-only preview with a Join button.
              </p>
              {openError ? (
                <p role="alert" className="mt-1 text-[11px] text-danger-text">
                  {openError} Tap to try again.
                </p>
              ) : null}
            </div>
          ) : null}
          {store.rooms.length === 0 && !roomKeyQuery ? (
            <div className="mx-1 rounded-lg border border-dashed border-border px-3 py-5 text-center">
              <p className="text-sm font-semibold text-text">No rooms yet</p>
              <p className="mt-1 text-xs text-text-muted">
                Create a room, join the Better River room, or discover public
                rooms on Freenet.
              </p>
              <div className="mt-3 flex flex-col items-center gap-1.5">
                <Button asChild variant="outline" size="sm">
                  <Link
                    to="/discover"
                    onClick={() => store.setMobileView('chat')}
                  >
                    <CompassIcon className="size-3.5" aria-hidden="true" />
                    Discover rooms
                  </Link>
                </Button>
                <BetterRiverRoomButton
                  variant="outline"
                  size="sm"
                  testId="rail-join-better-river-room"
                />
              </div>
            </div>
          ) : filteredRooms.length === 0 && !roomKeyQuery ? (
            <div className="mx-1 rounded-lg px-3 py-5 text-center">
              <p className="text-xs text-text-muted">
                No rooms match your search
              </p>
              <p className="mt-1 text-xs text-text-muted">
                Or paste a room link or ID to open it.
              </p>
              <button
                type="button"
                onClick={() => {
                  const q = roomQuery
                  setRailTab('dms')
                  setDmQuery(q)
                }}
                className="mt-1 block w-full text-xs font-medium text-link hover:text-link-hover"
              >
                Search DMs instead
              </button>
              <button
                type="button"
                onClick={() => setQuery('')}
                className="mt-2 text-xs font-medium text-link hover:text-link-hover"
              >
                Clear search
              </button>
            </div>
          ) : filteredRooms.length > 0 ? (
            <div ref={setRoomListRef} className="min-h-0 flex-1 overflow-y-auto">
              <div
                className="relative w-full"
                style={{ height: roomVirtualizer.getTotalSize() }}
              >
                <DragDropProvider
                  onDragStart={() => setDraggingRoom(true)}
                  onDragEnd={(event) => {
                    setDraggingRoom(false)
                    if (event.canceled) return
                    const { source } = event.operation
                    if (!isSortable(source)) return
                    if (source.initialIndex !== source.index) {
                      store.moveRoom(String(source.id), source.index)
                    }
                  }}
                >
                  {roomVirtualizer.getVirtualItems().map((virtualRow) => {
                    const room = filteredRooms[virtualRow.index]
                    const active = pathname === `/room/${room.id}`
                    const roomIndex = store.rooms.findIndex(
                      (item) => item.id === room.id,
                    )
                    return (
                      <div
                        key={virtualRow.key}
                        ref={roomVirtualizer.measureElement}
                        data-index={virtualRow.index}
                        className="absolute left-0 top-0 w-full pb-0.5"
                        style={{
                          transform: `translateY(${virtualRow.start}px)`,
                        }}
                      >
                        <RoomRow
                          room={room}
                          filteredIndex={virtualRow.index}
                          roomIndex={roomIndex}
                          active={active}
                          dragDisabled={query.trim().length > 0}
                          tabbable={active || virtualRow.index === 0}
                          onOpened={() => setRoomQuery('')}
                          onRowKeyDown={(event) =>
                            handleRoomKeyDown(event, virtualRow.index)
                          }
                        />
                      </div>
                    )
                  })}
                </DragDropProvider>
              </div>
            </div>
          ) : null}
        </div>

        <OlderRooms offerButton={false} />
      </TabsContent>

      <TabsContent
        value="dms"
        data-testid="rail-panel-dms"
        className="min-h-0 flex-1 overflow-y-auto px-2 pb-3"
      >
        <div
          className="flex flex-col gap-0.5"
          data-testid="dm-list"
          onKeyDown={handleDmKeyDown}
        >
          {activeDmThreads.length === 0 ? (
            <p className="px-2 py-6 text-center text-xs text-text-muted">
              No direct messages yet. Use New message to start an encrypted
              chat with a member.
            </p>
          ) : filteredDmThreads.length === 0 ? (
            <div className="mx-1 rounded-lg px-3 py-5 text-center">
              <p className="text-xs text-text-muted">
                No direct messages match your search
              </p>
              <button
                type="button"
                onClick={() => {
                  const q = dmQuery
                  setRailTab('rooms')
                  setRoomQuery(q)
                }}
                className="mt-1 block w-full text-xs font-medium text-link hover:text-link-hover"
              >
                Search rooms instead
              </button>
              <button
                type="button"
                onClick={() => setQuery('')}
                className="mt-2 text-xs font-medium text-link hover:text-link-hover"
              >
                Clear search
              </button>
            </div>
          ) : (
            filteredDmThreads.map((thread, index) => {
              const member = membersById.get(thread.memberId)
              const active = pathname === `/dm/${thread.memberId}`
              return (
                <DmRow
                  key={`${thread.roomId}:${thread.memberId}`}
                  thread={thread}
                  name={member?.displayName ?? thread.memberId}
                  hue={member?.avatarHue ?? hueForName(thread.memberId)}
                  active={active}
                  tabbable={active || index === 0}
                  onOpened={() => setDmQuery('')}
                />
              )
            })
          )}
          {archivedDmThreads.length > 0 ? (
            <div className="px-2 pt-1">
              <button
                type="button"
                data-testid="dm-archived-toggle"
                aria-expanded={archivedDmsOpen}
                onClick={() => setArchivedDmsOpen((open) => !open)}
                className="text-xs text-text-muted underline-offset-2 transition-colors hover:text-text hover:underline"
              >
                Archived ({archivedDmThreads.length})
              </button>
              {archivedDmsOpen ? (
                <div className="mt-1 flex flex-col gap-0.5" data-testid="dm-archived-list">
                  {archivedDmThreads.map((thread) => {
                    const member = membersById.get(thread.memberId)
                    const name = member?.displayName ?? thread.memberId
                    return (
                      <div
                        key={`${thread.roomId}:${thread.memberId}`}
                        className="flex items-center gap-1 rounded-lg px-1 py-1 text-xs"
                      >
                        <Link
                          to="/dm/$memberId"
                          params={{ memberId: thread.memberId }}
                          onClick={() => {
                            store.selectDm(thread.memberId)
                            store.setMobileView('chat')
                          }}
                          className="min-w-0 flex-1 truncate rounded px-1 py-0.5 text-text-secondary hover:bg-row-hover hover:text-text"
                          data-testid={`dm-archived-item-${thread.memberId}`}
                        >
                          {name}
                        </Link>
                        <button
                          type="button"
                          data-testid={`dm-unarchive-${thread.memberId}`}
                          onClick={() => store.unarchiveDmThread(thread.roomId, thread.memberId)}
                          className="shrink-0 rounded px-1.5 py-0.5 text-[11px] text-text-muted hover:bg-surface hover:text-text"
                        >
                          Un-archive
                        </button>
                      </div>
                    )
                  })}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </TabsContent>
      </Tabs>

      <footer className="flex shrink-0 items-center gap-1 border-t border-border p-2">
        <Link
          to="/identities"
          onClick={() => store.setMobileView('chat')}
          aria-current={pathname === '/identities' ? 'page' : undefined}
          aria-label="Your identities"
          title="Your identities (one per room)"
          className={cn(
            'flex h-11 flex-1 items-center justify-center rounded-lg outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring md:h-10',
            pathname === '/identities'
              ? 'bg-accent-soft text-link'
              : 'text-text-muted hover:bg-row-hover hover:text-text',
          )}
          data-testid="rail-identities-link"
        >
          <IdentificationCardIcon className="size-5 shrink-0" aria-hidden="true" />
        </Link>
        <Link
          to="/invites"
          onClick={() => store.setMobileView('chat')}
          aria-current={pathname === '/invites' ? 'page' : undefined}
          aria-label={
            pendingInvites > 0 ? `Invites, ${pendingInvites} pending` : 'Invites'
          }
          title="Invites"
          className={cn(
            'flex h-11 flex-1 items-center justify-center rounded-lg outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring md:h-10',
            pathname === '/invites'
              ? 'bg-accent-soft text-link'
              : 'text-text-muted hover:bg-row-hover hover:text-text',
          )}
          data-testid="rail-invites-link"
        >
          <span className="relative inline-flex">
            <TrayIcon className="size-5 shrink-0" aria-hidden="true" />
            {pendingInvites > 0 && (
              <span
                className="absolute -right-2 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-link px-1 text-[11px] font-bold leading-none text-bg"
                aria-label={`${pendingInvites} pending`}
              >
                {pendingInvites}
              </span>
            )}
          </span>
        </Link>
        <Link
          to="/settings"
          onClick={() => store.setMobileView('chat')}
          aria-current={pathname === '/settings' ? 'page' : undefined}
          aria-label="Settings"
          title="Settings"
          className={cn(
            'flex h-11 flex-1 items-center justify-center rounded-lg outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring md:h-10',
            pathname === '/settings'
              ? 'bg-accent-soft text-link'
              : 'text-text-muted hover:bg-row-hover hover:text-text',
          )}
          data-testid="rail-settings-link"
        >
          <GearIcon className="size-5 shrink-0" aria-hidden="true" />
        </Link>
      </footer>
    </aside>
  )
}
