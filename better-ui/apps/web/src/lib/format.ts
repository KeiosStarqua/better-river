import type { CSSProperties } from 'react'
import type { AdmissionPolicy, PrivacyMode } from './types'

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase()
}

export function hueForName(name: string): number {
  let hash = 0
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0
  }
  return Math.abs(hash) % 360
}

export function avatarStyle(hue: number): CSSProperties {
  return {
    backgroundColor: `oklch(var(--avatar-l) var(--avatar-c) ${hue})`,
    color: `oklch(var(--avatar-text-l) var(--avatar-c) ${hue})`,
  }
}

const pad = (n: number) => String(n).padStart(2, '0')

export function formatTime(ts: number): string {
  const date = new Date(ts)
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function formatDateTime(ts: number): string {
  const date = new Date(ts)
  return `${date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })} ${formatTime(ts)}`
}

export function formatMessageTime(ts: number, clamped?: boolean): string {
  const time = formatTime(ts)
  return clamped ? `~${time}` : time
}

export function formatMessageDateTime(ts: number, clamped?: boolean): string {
  const full = formatDateTime(ts)
  return clamped
    ? `${full} (sender's clock may be ahead of yours — showing arrival time)`
    : full
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

export function dayKey(ts: number): string {
  const date = new Date(ts)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function formatDayLabel(ts: number, now = Date.now()): string {
  const day = startOfDay(new Date(ts))
  const today = startOfDay(new Date(now))
  const diff = Math.round((today - day) / 86_400_000)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Yesterday'
  const date = new Date(ts)
  if (Math.abs(today - day) < 6 * 86_400_000) {
    return date.toLocaleDateString(undefined, { weekday: 'long' })
  }
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric',
  })
}

export function formatRelative(ts: number, now = Date.now()): string {
  const diff = Math.max(0, now - ts)
  const minutes = Math.floor(diff / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d ago`
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

export function formatShortDate(ts: number): string {
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

export function privacyLabel(privacy: PrivacyMode): string {
  return privacy === 'private' ? 'Private' : 'Public'
}

export function admissionLabel(admission: AdmissionPolicy): string {
  switch (admission) {
    case 'open':
      return 'Open'
    case 'invite_only':
      return 'Invite only'
    case 'proof_of_work':
      return 'Proof of work'
  }
}

export function compactNumber(value: number): string {
  return new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(
    value,
  )
}

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}
