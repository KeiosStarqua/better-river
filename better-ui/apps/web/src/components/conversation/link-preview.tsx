import { useEffect, useMemo, useState } from 'react'
import { ArrowUpRightIcon, GlobeSimpleIcon } from '@phosphor-icons/react'
import { cn } from '@better-river/ui/lib/utils'
import {
  fetchFreenetPreview,
  findFreenetPreviewTarget,
  type LinkPreviewData,
} from '#/lib/link-preview'

export function LinkPreview({ text, className }: { text: string; className?: string }) {
  const target = useMemo(() => findFreenetPreviewTarget(text), [text])
  const [preview, setPreview] = useState<LinkPreviewData | null>(null)

  useEffect(() => {
    setPreview(null)
    if (!target) return
    let cancelled = false
    void fetchFreenetPreview(target).then((data) => {
      if (!cancelled) setPreview(data)
    })
    return () => {
      cancelled = true
    }
  }, [target])

  if (!preview) return null
  const heading = preview.title ?? `freenet:${preview.contractId.slice(0, 8)}…`

  return (
    <a
      href={preview.href}
      target="_blank"
      rel="noopener noreferrer"
      data-testid="link-preview"
      data-contract-id={preview.contractId}
      className={cn(
        'group mt-2 flex w-full max-w-md items-start gap-2.5 rounded-xl border border-border bg-surface/60 px-3 py-2.5 text-left transition-colors hover:border-border-hover hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
        className,
      )}
    >
      <GlobeSimpleIcon
        className="mt-0.5 size-4 shrink-0 text-text-secondary transition-colors group-hover:text-text"
        aria-hidden="true"
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm leading-snug font-medium text-text">
          {heading}
        </span>
        {preview.description ? (
          <span className="mt-0.5 line-clamp-2 block text-xs leading-snug text-text-muted">
            {preview.description}
          </span>
        ) : null}
        <span className="mt-1 block truncate text-[12px] leading-tight text-text-muted">
          freenet:{preview.contractId.slice(0, 8)}…
        </span>
      </span>
      <ArrowUpRightIcon
        className="mt-0.5 size-3.5 shrink-0 text-text-muted transition-colors group-hover:text-link"
        aria-hidden="true"
      />
    </a>
  )
}
