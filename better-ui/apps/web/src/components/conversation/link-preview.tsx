import { useEffect, useMemo, useState } from 'react'
import {
  ArrowUpRightIcon,
  GlobeSimpleIcon,
  SpinnerGapIcon,
} from '@phosphor-icons/react'
import { cn } from '@better-river/ui/lib/utils'
import {
  cachedFreenetPreview,
  fetchFreenetPreview,
  findFreenetPreviewTarget,
  type LinkPreviewData,
} from '#/lib/link-preview'

interface PreviewResult {
  key: string
  data: LinkPreviewData | null
}

export function LinkPreview({ text, className }: { text: string; className?: string }) {
  const target = useMemo(() => findFreenetPreviewTarget(text), [text])
  const [result, setResult] = useState<PreviewResult | null>(() => {
    if (!target) return null
    const cached = cachedFreenetPreview(target)
    return cached === undefined
      ? null
      : { key: target.fetchPath, data: cached }
  })

  useEffect(() => {
    if (!target) return
    let cancelled = false
    void fetchFreenetPreview(target).then((data) => {
      if (!cancelled) setResult({ key: target.fetchPath, data })
    })
    return () => {
      cancelled = true
    }
  }, [target])

  if (!target) return null

  if (result?.key !== target.fetchPath) {
    return (
      <div
        role="status"
        aria-busy="true"
        data-testid="link-preview-loading"
        data-contract-id={target.contractId}
        className={cn(
          'mt-2 flex w-full max-w-md items-start gap-2.5 rounded-xl border border-border bg-surface/60 px-3 py-2.5',
          className,
        )}
      >
        <SpinnerGapIcon
          className="mt-0.5 size-4 shrink-0 animate-spin text-text-muted"
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm leading-snug font-medium text-text-muted">
            Loading preview…
          </span>
          <span
            aria-hidden="true"
            className="mt-1.5 block h-2.5 w-4/5 rounded-md bg-border motion-safe:animate-pulse"
          />
          <span
            aria-hidden="true"
            className="mt-1 block h-2.5 w-1/2 rounded-md bg-border motion-safe:animate-pulse"
          />
        </span>
      </div>
    )
  }

  const preview = result.data
  if (!preview) return null
  const heading = preview.title ?? `freenet:${preview.contractId.slice(0, 8)}…`
  const internal = preview.href.startsWith('#')

  return (
    <a
      href={preview.href}
      {...(internal
        ? { 'data-freenet-no-intercept': 'true' }
        : { target: '_blank', rel: 'noopener noreferrer' })}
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
