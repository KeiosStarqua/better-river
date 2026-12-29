import { useEffect, useState } from 'react'
import {
  CheckIcon,
  DesktopIcon,
  MoonIcon,
  PaletteIcon,
  SunIcon,
} from '@phosphor-icons/react'
import { cn } from '@better-river/ui/lib/utils'
import { useAppStore } from '#/lib/store'
import type { ThemeMode } from '#/lib/types'
import { SectionCard } from './section-card'

const THEME_OPTIONS: { mode: ThemeMode; label: string; icon: typeof SunIcon }[] = [
  { mode: 'auto', label: 'Auto', icon: DesktopIcon },
  { mode: 'light', label: 'Light', icon: SunIcon },
  { mode: 'dark', label: 'Dark', icon: MoonIcon },
]

const ACCENTS = [
  { name: 'blue', label: 'Blue', color: 'oklch(0.54 0.2 259)' },
  { name: 'violet', label: 'Violet', color: '#7747ff' },
  { name: 'green', label: 'Green', color: '#0db879' },
  { name: 'amber', label: 'Amber', color: '#f3ad20' },
] as const

type AccentName = (typeof ACCENTS)[number]['name']

const ACCENT_STORAGE_KEY = 'river-accent'

function isAccentName(value: string | null): value is AccentName {
  return ACCENTS.some((accent) => accent.name === value)
}

export function AppearanceSection() {
  const store = useAppStore()
  const [accent, setAccent] = useState<AccentName>('blue')

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(ACCENT_STORAGE_KEY)
      if (isAccentName(stored)) setAccent(stored)
    } catch {
      // Storage may be unavailable; keep the default accent.
    }
  }, [])

  useEffect(() => {
    const root = document.documentElement
    const apply = () => root.setAttribute('data-accent', accent)
    apply()
    // The store resets data-accent when the theme changes; re-apply after it settles.
    const frame = window.requestAnimationFrame(apply)
    return () => window.cancelAnimationFrame(frame)
  }, [accent, store.theme])

  const handleTheme = (mode: ThemeMode) => {
    try {
      window.localStorage.setItem('theme', mode)
    } catch {
      // Storage may be unavailable; the in-memory theme still applies.
    }
    store.setTheme(mode)
    const root = document.documentElement
    const resolved =
      mode === 'auto'
        ? window.matchMedia('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light'
        : mode
    root.classList.remove('light', 'dark')
    root.classList.add(resolved)
    root.setAttribute('data-theme', resolved)
    root.style.colorScheme = resolved
  }

  const handleAccent = (name: AccentName) => {
    setAccent(name)
    try {
      window.localStorage.setItem(ACCENT_STORAGE_KEY, name)
    } catch {
      // Storage may be unavailable; the accent still applies for this session.
    }
    document.documentElement.setAttribute('data-accent', name)
  }

  return (
    <SectionCard
      id="appearance"
      title="Appearance"
      description="Choose how Better River looks on this device."
      icon={<PaletteIcon className="size-4" />}
    >
      <div className="space-y-2">
        <p className="text-xs font-medium text-text-muted">Theme</p>
        <div
          role="group"
          aria-label="Theme"
          className="grid grid-cols-3 gap-2 sm:max-w-md"
        >
          {THEME_OPTIONS.map((option) => {
            const OptionIcon = option.icon
            const active = store.theme === option.mode
            return (
              <button
                key={option.mode}
                type="button"
                aria-pressed={active}
                data-testid={`theme-option-${option.mode}`}
                onClick={() => handleTheme(option.mode)}
                className={cn(
                  'flex flex-col items-center justify-center gap-1.5 rounded-lg border px-3 py-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60',
                  active
                    ? 'border-link bg-accent-soft text-link'
                    : 'border-border bg-surface/40 text-text-secondary hover:bg-surface hover:text-text',
                )}
              >
                <OptionIcon className="size-5" aria-hidden="true" />
                <span>{option.label}</span>
              </button>
            )
          })}
        </div>
        <p className="text-xs text-text-muted">
          Auto follows your system preference.
        </p>
      </div>

      <div className="space-y-2">
        <p className="text-xs font-medium text-text-muted">Accent color</p>
        <div
          role="group"
          aria-label="Accent color"
          className="flex flex-wrap items-center gap-2"
        >
          {ACCENTS.map((option) => {
            const active = accent === option.name
            return (
              <button
                key={option.name}
                type="button"
                aria-pressed={active}
                aria-label={`${option.label} accent`}
                data-testid={`accent-option-${option.name}`}
                onClick={() => handleAccent(option.name)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border py-1 pl-1 pr-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60',
                  active
                    ? 'border-link bg-accent-soft text-link'
                    : 'border-border bg-surface/40 text-text-secondary hover:bg-surface hover:text-text',
                )}
              >
                <span
                  className="flex size-5 items-center justify-center rounded-full"
                  style={{ backgroundColor: option.color }}
                  aria-hidden="true"
                >
                  {active ? (
                    <CheckIcon className="size-3 text-white" weight="bold" />
                  ) : null}
                </span>
                {option.label}
              </button>
            )
          })}
        </div>
      </div>
    </SectionCard>
  )
}
