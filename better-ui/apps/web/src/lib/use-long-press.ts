import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react'
import {
  LONG_PRESS_MS,
  canStartLongPress,
  exceedsLongPressSlop,
} from './long-press'

const INTERACTIVE_SELECTOR =
  'a, button, input, textarea, select, label, [role="button"], [data-row-actions="exclude"]'

interface UseLongPressOptions {
  onLongPress: () => void
  disabled?: boolean
  delay?: number
}

/**
 * Press-and-hold on a pointer (touch, pen, or primary mouse button) opens the
 * element's context menu. Nested controls keep their own press behavior.
 */
export function useLongPress({
  onLongPress,
  disabled = false,
  delay = LONG_PRESS_MS,
}: UseLongPressOptions) {
  const timer = useRef<number | null>(null)
  const origin = useRef({ x: 0, y: 0 })
  const pointerId = useRef<number | null>(null)
  const fired = useRef(false)
  const touch = useRef(false)
  const cleanupClick = useRef<(() => void) | null>(null)
  const callback = useRef(onLongPress)
  const disabledRef = useRef(disabled)
  const delayRef = useRef(delay)

  useEffect(() => {
    callback.current = onLongPress
    disabledRef.current = disabled
    delayRef.current = delay
  })

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current)
      cleanupClick.current?.()
    },
    [],
  )

  const clearTimer = () => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current)
      timer.current = null
    }
  }

  const suppressNextClick = () => {
    cleanupClick.current?.()
    const swallow = (event: Event) => {
      event.preventDefault()
      event.stopPropagation()
      cleanup()
    }
    const timeout = window.setTimeout(() => cleanup(), 150)
    const cleanup = () => {
      window.removeEventListener('click', swallow, true)
      window.clearTimeout(timeout)
      if (cleanupClick.current === cleanup) cleanupClick.current = null
    }
    window.addEventListener('click', swallow, true)
    cleanupClick.current = cleanup
  }

  return {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (disabledRef.current) return
      if (!canStartLongPress(event.pointerType, event.button, event.isPrimary)) {
        return
      }
      const target = event.target
      const current = event.currentTarget
      if (target instanceof Element) {
        const interactive = target.closest(INTERACTIVE_SELECTOR)
        if (interactive && interactive !== current && current.contains(interactive)) {
          return
        }
      }
      cleanupClick.current?.()
      clearTimer()
      fired.current = false
      touch.current = event.pointerType === 'touch' || event.pointerType === 'pen'
      origin.current = { x: event.clientX, y: event.clientY }
      pointerId.current = event.pointerId
      timer.current = window.setTimeout(() => {
        timer.current = null
        fired.current = true
        callback.current()
      }, delayRef.current)
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      if (timer.current === null) return
      if (pointerId.current !== event.pointerId) return
      if (exceedsLongPressSlop(origin.current, { x: event.clientX, y: event.clientY })) {
        clearTimer()
      }
    },
    onPointerUp(event: PointerEvent<HTMLElement>) {
      if (pointerId.current !== event.pointerId) return
      clearTimer()
      if (fired.current) {
        suppressNextClick()
        fired.current = false
      }
    },
    onPointerCancel(event: PointerEvent<HTMLElement>) {
      if (pointerId.current === event.pointerId) {
        clearTimer()
        fired.current = false
      }
    },
    onPointerLeave(event: PointerEvent<HTMLElement>) {
      if (pointerId.current === event.pointerId) clearTimer()
    },
    onContextMenu(event: MouseEvent<HTMLElement>) {
      // Touch browsers raise their own long-press menu around the same time.
      if (touch.current || fired.current) event.preventDefault()
    },
  }
}
