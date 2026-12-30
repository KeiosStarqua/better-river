import { useCallback, useEffect, useRef, useState } from 'react'
import { useIntersectionObserver, useIsomorphicLayoutEffect } from 'usehooks-ts'

/**
 * Keeps a scrollable message list pinned to the bottom on mount / key change and
 * when new messages arrive while the user is at the bottom (or sent a message).
 * Bottom detection uses a sentinel + useIntersectionObserver (usehooks.com).
 */
export function useStickyScroll(
  resetKey: string,
  messageCount: number,
  lastFromSelf: boolean,
  lastMessageId: string | null,
  initialAnchorId?: string | null,
) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [atBottom, setAtBottom] = useState(true)
  const atBottomRef = useRef(true)
  const prevKeyRef = useRef<string | null>(null)
  const prevCountRef = useRef(messageCount)
  const prevLastIdRef = useRef<string | null>(lastMessageId)
  const savedScrollTopRef = useRef(0)
  const hiddenRef = useRef(false)
  const handledAnchorRef = useRef<string | null>(null)

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'auto') => {
    const el = scrollRef.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior })
    atBottomRef.current = true
    setAtBottom(true)
  }, [])

  // The sentinel sits after the last row; intersecting means the user is at
  // (or within 96px of) the latest message.
  const [bottomRef] = useIntersectionObserver({
    root: scrollRef.current,
    rootMargin: '0px 0px 96px 0px',
    threshold: 0,
    onChange: (isIntersecting) => {
      const el = scrollRef.current
      if (!el || hiddenRef.current || el.clientHeight === 0) return
      atBottomRef.current = isIntersecting
      setAtBottom(isIntersecting)
    },
  })

  useIsomorphicLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    let shouldPin = false
    let reset = false
    if (prevKeyRef.current !== resetKey) {
      prevKeyRef.current = resetKey
      prevCountRef.current = messageCount
      prevLastIdRef.current = lastMessageId
      shouldPin = true
      reset = true
    } else if (messageCount !== prevCountRef.current) {
      const grew = messageCount > prevCountRef.current
      prevCountRef.current = messageCount
      const lastChanged = lastMessageId !== prevLastIdRef.current
      prevLastIdRef.current = lastMessageId
      // Require the last message itself to be new so an incoming message sorted
      // before an older self message cannot yank a scrolled-up reader to the bottom.
      if (grew && (atBottomRef.current || (lastFromSelf && lastChanged))) shouldPin = true
    } else {
      prevLastIdRef.current = lastMessageId
    }

    const anchor = initialAnchorId ? document.getElementById(initialAnchorId) : null
    const anchorKey = initialAnchorId ? `${resetKey}:${initialAnchorId}` : null
    if (anchor && anchorKey && handledAnchorRef.current !== anchorKey) {
      handledAnchorRef.current = anchorKey
      anchor.scrollIntoView({ block: 'center' })
      const near = el.scrollHeight - el.scrollTop - el.clientHeight < 96
      atBottomRef.current = near
      savedScrollTopRef.current = el.scrollTop
      setAtBottom(near)
      return
    }
    if (!shouldPin) return
    if (!reset) {
      scrollToBottom('auto')
      return
    }
    // A freshly opened room is bottom-aligned by CSS while its tail fits the
    // viewport; wait for the switch paint before forcing a layout read.
    let frame = 0
    const firstFrame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => scrollToBottom('auto'))
    })
    const timer = window.setTimeout(() => scrollToBottom('auto'), 120)
    return () => {
      cancelAnimationFrame(firstFrame)
      cancelAnimationFrame(frame)
      window.clearTimeout(timer)
    }
  }, [
    resetKey,
    messageCount,
    lastFromSelf,
    lastMessageId,
    initialAnchorId,
    scrollToBottom,
  ])

  const hasMessages = messageCount > 0
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const pin = () => {
      if (!atBottomRef.current) return
      if (el.scrollHeight - el.scrollTop - el.clientHeight > 1) {
        el.scrollTop = el.scrollHeight
      }
    }
    const observer = new ResizeObserver(() => {
      // Mobile hides the conversation with display:none (Rooms tab), which
      // resets scrollTop to 0; restore the position when it becomes visible.
      if (el.clientHeight === 0) {
        hiddenRef.current = true
        return
      }
      if (hiddenRef.current) {
        hiddenRef.current = false
        if (atBottomRef.current) el.scrollTop = el.scrollHeight
        else el.scrollTop = savedScrollTopRef.current
      }
      pin()
    })
    observer.observe(el)
    if (el.firstElementChild) observer.observe(el.firstElementChild)
    const frame = requestAnimationFrame(pin)
    const timer = window.setTimeout(pin, 60)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      window.clearTimeout(timer)
    }
    // Re-run only on mount/room/message-presence changes; a jump highlight re-render must not re-pin to the bottom.
  }, [resetKey, hasMessages])

  const handleScroll = useCallback(() => {
    const el = scrollRef.current
    if (!el || el.clientHeight === 0 || hiddenRef.current) return
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 96
    atBottomRef.current = near
    savedScrollTopRef.current = el.scrollTop
    setAtBottom(near)
  }, [])

  return { scrollRef, bottomRef, atBottom, handleScroll, scrollToBottom }
}
