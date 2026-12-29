import { CodeIcon, InfoIcon } from '@phosphor-icons/react'
import { Badge } from '@better-river/ui/components/badge'
import { SectionCard } from './section-card'

export function AboutSection() {
  return (
    <SectionCard id="about" title="About" icon={<InfoIcon className="size-4" />}>
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm font-medium text-text">Better River</p>
        <Badge variant="secondary" className="font-mono">
          v0.1.0
        </Badge>
        <span className="text-xs text-text-muted">Freenet</span>
      </div>

      <p className="text-sm text-text-muted">
        A decentralized group chat on Freenet. Rooms are contracts on the
        network; there is no server.
      </p>

      <dl className="space-y-1.5 rounded-lg border border-border bg-surface/30 px-3 py-2.5 text-sm">
        <div className="flex items-center justify-between gap-3">
          <dt className="text-text-muted">Version</dt>
          <dd className="font-mono text-xs text-text">0.1.0</dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="shrink-0 text-text-muted">Built with</dt>
          <dd className="text-right text-text-secondary">
            TanStack Start, Tailwind CSS, shadcn/ui and Arc UI
          </dd>
        </div>
      </dl>

      <p className="text-sm text-text-muted">
        Learn more at{' '}
        <a
          href="https://freenet.org"
          target="_blank"
          rel="noreferrer"
          className="text-link underline-offset-2 hover:text-link-hover hover:underline"
        >
          freenet.org
        </a>{' '}
        or explore the project on{' '}
        <a
          href="https://github.com/freenet/river"
          target="_blank"
          rel="noreferrer"
          className="text-link underline-offset-2 hover:text-link-hover hover:underline"
        >
          GitHub
        </a>
        .
      </p>

      <a
        href="https://tangled.org/taquangkhoi.tngl.sh/better-river"
        target="_blank"
        rel="noreferrer"
        className="inline-flex w-fit items-center gap-1.5 rounded py-1 text-sm text-link underline-offset-2 outline-none hover:text-link-hover hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        data-testid="about-source-link"
      >
        <CodeIcon className="size-4" aria-hidden="true" />
        Source code on Tangled
      </a>
    </SectionCard>
  )
}
