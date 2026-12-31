import { useEffect, useState } from 'react'
import { SpinnerGapIcon, WarningCircleIcon } from '@phosphor-icons/react'
import { loadRoomImage, roomMediaErrorMessage } from '#/lib/room-media'

interface RoomImageProps {
  token: string
  reference: Record<string, unknown>
  alt: string
  roomId: string
  authorId: string
}

export function RoomImage({ token, reference, alt, roomId, authorId }: RoomImageProps) {
  const [state, setState] = useState<
    | { status: 'loading' }
    | { status: 'ready'; url: string; width: number | null; height: number | null }
    | { status: 'error'; message: string }
  >({ status: 'loading' })

  useEffect(() => {
    const controller = new AbortController()
    let url: string | null = null
    let cancelled = false
    setState({ status: 'loading' })
    void loadRoomImage(
      reference,
      { conversationId: roomId, authorId, epoch: 0 },
      controller.signal,
    )
      .then((out) => {
        if (cancelled) return
        url = URL.createObjectURL(new Blob([out.bytes as BlobPart], { type: out.mime }))
        setState({ status: 'ready', url, width: out.width, height: out.height })
      })
      .catch((error) => {
        if (cancelled || controller.signal.aborted) return
        setState({ status: 'error', message: roomMediaErrorMessage(error) })
      })
    return () => {
      cancelled = true
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
    // token identifies the immutable reference; do not refetch on re-render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, roomId, authorId])

  if (state.status === 'loading') {
    return (
      <span
        role="status"
        data-testid="room-image-loading"
        className="my-1 inline-flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs text-text-muted"
      >
        <SpinnerGapIcon className="size-3.5 animate-spin" aria-hidden="true" />
        Loading image…
      </span>
    )
  }
  if (state.status === 'error') {
    return (
      <span
        role="note"
        data-testid="room-image-error"
        title={state.message}
        className="my-1 inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-text-muted"
      >
        <WarningCircleIcon className="size-3.5 shrink-0" aria-hidden="true" />
        Image unavailable
      </span>
    )
  }
  return (
    <img
      src={state.url}
      alt={alt || 'Shared image'}
      data-testid="room-image"
      loading="lazy"
      decoding="async"
      width={state.width ?? undefined}
      height={state.height ?? undefined}
      className="my-1 block max-h-[420px] max-w-full rounded-lg border border-border bg-surface object-contain"
    />
  )
}
