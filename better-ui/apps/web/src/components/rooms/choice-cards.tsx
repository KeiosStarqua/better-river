import type { ReactNode } from 'react'
import { cn } from '@better-river/ui/lib/utils'

export interface ChoiceOption<T extends string> {
  value: T
  label: string
  description: string
  testId?: string
  icon?: ReactNode
}

interface ChoiceCardsProps<T extends string> {
  name: string
  label: string
  value: T
  options: ChoiceOption<T>[]
  onChange: (value: T) => void
  /** Side-by-side columns from the sm breakpoint up. Defaults to one. */
  columns?: 1 | 2 | 3
}

const COLUMN_CLASSES: Record<1 | 2 | 3, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-1 sm:grid-cols-2',
  3: 'grid-cols-1 sm:grid-cols-3',
}

export function ChoiceCards<T extends string>({
  name,
  label,
  value,
  options,
  onChange,
  columns = 1,
}: ChoiceCardsProps<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn('grid gap-2', COLUMN_CLASSES[columns])}
    >
      {options.map((option) => {
        const selected = option.value === value
        return (
          <label
            key={option.value}
            className={cn(
              'group flex cursor-pointer flex-col gap-1.5 rounded-lg border p-2.5 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
              selected
                ? 'border-link/50 bg-accent-soft'
                : 'border-border hover:border-border-hover hover:bg-surface-hover',
            )}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={selected}
              onChange={() => onChange(option.value)}
              data-testid={option.testId}
              className="sr-only"
            />
            <span className="flex items-center gap-1.5">
              {option.icon ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    'grid size-5 shrink-0 place-items-center rounded-md transition-colors',
                    selected
                      ? 'bg-link/15 text-link'
                      : 'bg-surface text-text-muted group-hover:text-text-secondary',
                  )}
                >
                  {option.icon}
                </span>
              ) : null}
              <span className="min-w-0 flex-1 text-sm leading-tight font-medium text-text">
                {option.label}
              </span>
              <span
                aria-hidden="true"
                className={cn(
                  'grid size-4 shrink-0 place-items-center rounded-full border transition-colors',
                  selected ? 'border-link' : 'border-border-hover',
                )}
              >
                {selected ? <span className="size-2 rounded-full bg-link" /> : null}
              </span>
            </span>
            <span
              className={cn(
                'block text-xs leading-snug',
                selected ? 'text-text-secondary' : 'text-text-muted',
              )}
            >
              {option.description}
            </span>
          </label>
        )
      })}
    </div>
  )
}
