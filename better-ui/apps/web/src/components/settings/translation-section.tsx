import { useEffect, useState, useSyncExternalStore } from 'react'
import { TranslateIcon } from '@phosphor-icons/react'
import { Label } from '@better-river/ui/components/label'
import { Switch } from '@better-river/ui/components/switch'
import {
  getTranslationCapabilities,
  TARGET_LANGUAGES,
  translationManager,
  type TranslationCapabilities,
} from '#/lib/translation'
import { SectionCard } from './section-card'

export function TranslationSection() {
  const settings = useSyncExternalStore(
    translationManager.subscribe,
    translationManager.getSettings,
    translationManager.getSettings,
  )
  const [capabilities, setCapabilities] =
    useState<TranslationCapabilities | null>(null)

  useEffect(() => {
    setCapabilities(getTranslationCapabilities())
  }, [])

  const engineLabel = !capabilities
    ? 'Checking…'
    : capabilities.nativeTranslator
      ? 'Browser Translator API (on-device)'
      : capabilities.wasm
        ? 'Transformers.js WASM fallback (on-device)'
        : 'Unavailable in this browser'

  return (
    <SectionCard
      id="translation"
      title="Translation"
      description="Translate chat messages on your device without changing the original message."
      icon={<TranslateIcon className="size-4" />}
    >
      <div className="divide-y divide-border rounded-lg border border-border bg-surface/30">
        <div className="flex items-center justify-between gap-4 px-3 py-2.5">
          <div className="min-w-0">
            <Label
              htmlFor="settings-translation-enabled"
              className="text-sm font-medium text-text"
            >
              Automatic translation
            </Label>
            <p className="mt-0.5 text-xs text-text-muted">
              Show messages in your language. Originals are kept and can be
              shown at any time.
            </p>
          </div>
          <Switch
            id="settings-translation-enabled"
            checked={settings.enabled}
            onCheckedChange={translationManager.setEnabled}
            data-testid="settings-translation-enabled"
          />
        </div>
        <div className="flex items-center justify-between gap-4 px-3 py-2.5">
          <div className="min-w-0">
            <Label
              htmlFor="settings-translation-target"
              className="text-sm font-medium text-text"
            >
              Translate to
            </Label>
            <p className="mt-0.5 text-xs text-text-muted">
              Messages already in this language are left untouched.
            </p>
          </div>
          <select
            id="settings-translation-target"
            data-testid="settings-translation-target"
            value={settings.targetLanguage}
            onChange={(event) =>
              translationManager.setTargetLanguage(event.target.value)
            }
            className="h-8 rounded-lg border border-border bg-panel px-2.5 text-sm text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
          >
            {TARGET_LANGUAGES.map((language) => (
              <option key={language.code} value={language.code}>
                {language.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="space-y-1 text-xs text-text-muted">
        <p data-testid="settings-translation-engine">
          <span className="font-medium text-text-secondary">Engine:</span>{' '}
          {engineLabel}
        </p>
        {capabilities?.inIframe &&
        !capabilities.nativeTranslator &&
        capabilities.wasm ? (
          <p data-testid="settings-translation-iframe-note">
            This page is embedded in an iframe without native translator
            permission, so the on-device WASM fallback is used.
          </p>
        ) : null}
        {capabilities && !capabilities.secureContext ? (
          <p data-testid="settings-translation-insecure-note">
            Translation APIs need a secure context (HTTPS or localhost).
          </p>
        ) : null}
        <p>
          Translation happens on this device. Nothing is sent to a translation
          server; the first use may download a language model. Better River
          never modifies or uploads the original messages.
        </p>
      </div>
    </SectionCard>
  )
}
