import { useCallback, useSyncExternalStore } from 'react'
import type { Draft } from './types'

const EMPTY_DRAFT: Draft = { text: '', replyTo: null }

const drafts = new Map<string, Draft>()
const listeners = new Map<string, Set<() => void>>()

function notify(key: string) {
  listeners.get(key)?.forEach((listener) => listener())
}

function subscribeDraft(key: string, listener: () => void): () => void {
  let set = listeners.get(key)
  if (!set) {
    set = new Set()
    listeners.set(key, set)
  }
  set.add(listener)
  return () => {
    set.delete(listener)
    if (set.size === 0) listeners.delete(key)
  }
}

export function readDraft(key: string): Draft {
  return drafts.get(key) ?? EMPTY_DRAFT
}

export function updateDraft(key: string, updater: (current: Draft) => Draft | null): void {
  const current = readDraft(key)
  const updated = updater(current) ?? EMPTY_DRAFT
  if (updated.text === current.text && updated.replyTo === current.replyTo) return
  if (updated.text === '' && updated.replyTo === null) drafts.delete(key)
  else drafts.set(key, updated)
  notify(key)
}

export function clearDraftsForRoom(roomId: string): void {
  const prefix = `${roomId}:`
  for (const key of Array.from(drafts.keys())) {
    if (!key.startsWith(prefix)) continue
    drafts.delete(key)
    notify(key)
  }
}

export function useDraft(key: string): Draft {
  const subscribe = useCallback((listener: () => void) => subscribeDraft(key, listener), [key])
  const getSnapshot = useCallback(() => readDraft(key), [key])
  return useSyncExternalStore(subscribe, getSnapshot)
}
