import { SpinnerGapIcon, TranslateIcon } from '@phosphor-icons/react'
import { cn } from '@better-river/ui/lib/utils'
import { languageName } from '#/lib/translation'
import type { useMessageTranslation } from '#/lib/translation/use-message-translation'

type TranslationState = ReturnType<typeof useMessageTranslation>

const actionClass =
  'rounded font-medium text-link underline underline-offset-2 hover:text-link-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50'

export function MessageTranslationStatus({
  messageId,
  translation,
  testIdPrefix = 'message',
  className,
}: {
  messageId: string
  translation: TranslationState
  testIdPrefix?: string
  className?: string
}) {
  const {
    enabled,
    status,
    translated,
    sourceLanguage,
    progress,
    showOriginal,
    setShowOriginal,
    retry,
  } = translation
  if (!enabled) return null

  if (translated) {
    return (
      <div
        data-testid={`${testIdPrefix}-translation-status-${messageId}`}
        className={cn(
          'mt-1 flex flex-wrap items-center gap-1 text-[12px] text-text-muted',
          className,
        )}
      >
        <TranslateIcon className="size-3 shrink-0" aria-hidden="true" />
        <span>Translated from {languageName(sourceLanguage)}</span>
        <button
          type="button"
          data-testid={`${testIdPrefix}-translation-toggle-${messageId}`}
          onClick={() => setShowOriginal(!showOriginal)}
          className={actionClass}
        >
          {showOriginal ? 'Show translation' : 'Show original'}
        </button>
      </div>
    )
  }

  if (status === 'needs-activation') {
    return (
      <div
        data-testid={`${testIdPrefix}-translation-activation-${messageId}`}
        className={cn(
          'mt-1 flex items-center gap-1 text-[12px] text-text-muted',
          className,
        )}
      >
        <TranslateIcon className="size-3 shrink-0" aria-hidden="true" />
        <button
          type="button"
          onClick={retry}
          data-testid={`${testIdPrefix}-translation-enable-${messageId}`}
          className={actionClass}
        >
          Download language pack
        </button>
        <span>to translate</span>
      </div>
    )
  }

  if (status === 'error') {
    return (
      <div
        data-testid={`${testIdPrefix}-translation-error-${messageId}`}
        className={cn(
          'mt-1 flex items-center gap-1 text-[12px] text-text-muted',
          className,
        )}
      >
        <TranslateIcon className="size-3 shrink-0" aria-hidden="true" />
        <span>Translation unavailable</span>
        <button
          type="button"
          onClick={retry}
          data-testid={`${testIdPrefix}-translation-retry-${messageId}`}
          className={actionClass}
        >
          Retry
        </button>
      </div>
    )
  }

  if (status === 'downloading' || status === 'translating') {
    return (
      <div
        data-testid={`${testIdPrefix}-translation-progress-${messageId}`}
        className={cn(
          'mt-1 inline-flex items-center gap-1 text-[12px] text-text-muted',
          className,
        )}
      >
        <SpinnerGapIcon className="size-3 animate-spin" aria-hidden="true" />
        <span>
          {status === 'downloading'
            ? `Downloading translation model${progress !== undefined ? ` ${progress}%` : '…'}`
            : 'Translating…'}
        </span>
      </div>
    )
  }

  return null
}
