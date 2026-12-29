export interface NotificationSettings {
  mentions: boolean
  directMessages: boolean
  roomInvites: boolean
  desktop: boolean
}

export type NotificationPermissionState =
  | 'unsupported'
  | 'default'
  | 'granted'
  | 'denied'
  | 'dismissed'
  | 'undecided'
  | 'undeliverable'

const SETTINGS_KEY = 'better-river-notification-settings'
const STATUS_KEY = 'better-river-notification-status'

const DEFAULT_SETTINGS: NotificationSettings = {
  mentions: true,
  directMessages: true,
  roomInvites: true,
  desktop: false,
}

export function loadNotificationSettings(): NotificationSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY)
    if (!raw) return { ...DEFAULT_SETTINGS }
    const parsed = JSON.parse(raw) as Partial<NotificationSettings>
    return {
      mentions: parsed.mentions ?? true,
      directMessages: parsed.directMessages ?? true,
      roomInvites: parsed.roomInvites ?? true,
      desktop: parsed.desktop ?? false,
    }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function saveNotificationSettings(settings: NotificationSettings): void {
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
  } catch {
    // Sandboxed iframe storage may be unavailable.
  }
}

export function loadRoomNotificationPrefs(): Record<
  string,
  { level: 'all' | 'mentions' | 'none' }
> {
  try {
    const raw = window.localStorage.getItem('better-river-room-notifications')
    return raw ? (JSON.parse(raw) as Record<string, { level: 'all' | 'mentions' | 'none' }>) : {}
  } catch {
    return {}
  }
}

export function saveRoomNotificationPrefs(
  prefs: Record<string, { level: 'all' | 'mentions' | 'none' }>,
): void {
  try {
    window.localStorage.setItem(
      'better-river-room-notifications',
      JSON.stringify(prefs),
    )
  } catch {
    // ignore
  }
}

export function isInShell(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.parent !== window
  } catch {
    return true
  }
}

function hasNotificationApi(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window
}

export function currentPermissionState(): NotificationPermissionState {
  if (isInShell()) {
    try {
      const stored = window.localStorage.getItem(STATUS_KEY)
      if (stored) return stored as NotificationPermissionState
    } catch {
      // ignore
    }
    return 'default'
  }
  if (!hasNotificationApi()) return 'unsupported'
  switch (Notification.permission) {
    case 'granted':
      return 'granted'
    case 'denied':
      return 'denied'
    default:
      return 'default'
  }
}

function postToShell(message: Record<string, unknown>): void {
  try {
    window.parent.postMessage({ __freenet_shell__: true, ...message }, '*')
  } catch {
    // ignore
  }
}

const statusListeners = new Set<(status: NotificationPermissionState) => void>()

export function subscribeNotificationStatus(
  listener: (status: NotificationPermissionState) => void,
): () => void {
  statusListeners.add(listener)
  return () => statusListeners.delete(listener)
}

function setStatus(status: NotificationPermissionState): void {
  try {
    window.localStorage.setItem(STATUS_KEY, status)
  } catch {
    // ignore
  }
  for (const listener of statusListeners) listener(status)
}

export async function requestNotificationPermission(): Promise<NotificationPermissionState> {
  if (isInShell()) {
    postToShell({ type: 'notification_enable_prompt' })
    return currentPermissionState()
  }
  if (!hasNotificationApi()) {
    setStatus('unsupported')
    return 'unsupported'
  }
  try {
    const result = await Notification.requestPermission()
    const status: NotificationPermissionState =
      result === 'granted' ? 'granted' : result === 'denied' ? 'denied' : 'undecided'
    setStatus(status)
    return status
  } catch {
    setStatus('undecided')
    return 'undecided'
  }
}

export function showDesktopNotification({
  title,
  body,
  tag,
}: {
  title: string
  body: string
  tag: string
}): void {
  if (isInShell()) {
    postToShell({ type: 'notification', title, body, tag })
    return
  }
  if (!hasNotificationApi() || Notification.permission !== 'granted') return
  try {
    const notification = new Notification(title, { body, tag })
    notification.onclick = () => {
      window.focus()
      routeNotificationTag(tag)
      notification.close()
    }
  } catch {
    // ignore browser display failures
  }
}

export function routeNotificationTag(tag: string): void {
  if (tag.startsWith('dm:')) {
    const memberId = tag.slice(3)
    window.location.hash = `#/dm/${encodeURIComponent(memberId)}`
  } else if (tag.startsWith('room:')) {
    const roomId = tag.slice(5)
    window.location.hash = `#/room/${encodeURIComponent(roomId)}`
  }
}

export function installNotificationBridge(): () => void {
  if (typeof window === 'undefined') return () => {}
  const listener = (event: MessageEvent) => {
    const data = event.data as {
      __freenet_shell__?: boolean
      type?: string
      status?: string
      tag?: string
    } | null
    if (!data || data.__freenet_shell__ !== true) return
    if (isInShell() && event.source !== window.parent) return
    if (data.type === 'notification_status' && data.status) {
      const status = data.status as NotificationPermissionState
      if (
        [
          'granted',
          'denied',
          'dismissed',
          'undecided',
          'undeliverable',
          'unsupported',
        ].includes(status)
      ) {
        setStatus(status)
      }
    } else if (data.type === 'notification_click' && typeof data.tag === 'string') {
      routeNotificationTag(data.tag)
    }
  }
  window.addEventListener('message', listener)
  return () => window.removeEventListener('message', listener)
}

export function permissionNoticeText(status: NotificationPermissionState): string {
  switch (status) {
    case 'granted':
      return 'Desktop notifications are enabled.'
    case 'denied':
      return "Your browser is blocking notifications for this site. Turn them back on in the browser's site settings — Better River can't ask again once they're blocked."
    case 'dismissed':
      return 'You chose not to enable notifications. You can ask again, though the prompt may not reappear straight away.'
    case 'undecided':
      return 'The notification prompt closed without an answer, so nothing is enabled yet.'
    case 'undeliverable':
      return "This browser granted permission but couldn't display a notification. Unread badges and the tab title still work."
    case 'unsupported':
      return "This browser doesn't support desktop notifications. Unread badges and the tab title still work."
    default:
      return 'Desktop notifications are not set up yet for this browser.'
  }
}
