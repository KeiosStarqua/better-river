import type { ReactNode } from 'react'
import { cn } from '@better-river/ui/lib/utils'

export function SectionCard({
  id,
  title,
  description,
  icon,
  children,
  className,
}: {
  id?: string
  title: string
  description?: string
  icon?: ReactNode
  children: ReactNode
  className?: string
}) {
  const headingId = id ? `${id}-heading` : undefined
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={cn('rounded-xl border border-border bg-panel p-5', className)}
    >
      <header className="mb-4 flex items-start gap-3">
        {icon ? (
          <span
            className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-link"
            aria-hidden="true"
          >
            {icon}
          </span>
        ) : null}
        <div className="min-w-0">
          <h2 id={headingId} className="text-base font-semibold text-text">
            {title}
          </h2>
          {description ? (
            <p className="mt-0.5 text-sm text-text-muted">{description}</p>
          ) : null}
        </div>
      </header>
      <div className="space-y-4">{children}</div>
    </section>
  )
}
