import type { ReactNode } from 'react'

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
}

export function ChoiceCards<T extends string>({
  name,
  label,
  value,
  options,
  onChange,
}: ChoiceCardsProps<T>) {
  return (
    <div role="radiogroup" aria-label={label} className="grid gap-2">
      {options.map((option) => {
        const selected = option.value === value
        return (
          <label
            key={option.value}
            className={[
              'flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring/50',
              selected
                ? 'border-link bg-accent-soft'
                : 'border-border bg-transparent hover:border-border-hover hover:bg-surface-hover',
            ].join(' ')}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={selected}
              onChange={() => onChange(option.value)}
              data-testid={option.testId}
              className="mt-0.5 size-4 shrink-0 accent-[var(--river-link)]"
            />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5 text-sm font-medium text-text">
                {option.icon}
                {option.label}
              </span>
              <span className="mt-0.5 block text-xs leading-relaxed text-text-muted">
                {option.description}
              </span>
            </span>
          </label>
        )
      })}
    </div>
  )
}
