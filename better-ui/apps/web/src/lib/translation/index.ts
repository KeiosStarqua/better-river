export {
  getTranslationCapabilities,
  TranslationManager,
  translationManager,
} from './manager'
export {
  isSupportedTargetLanguage,
  languageName,
  normalizeLanguageTag,
  TARGET_LANGUAGES,
} from './languages'
export { useMessageTranslation } from './use-message-translation'
export type {
  DetectedLanguage,
  LanguageDetectionProvider,
  TranslationCapabilities,
  TranslationEntry,
  TranslationProvider,
  TranslationSettings,
  TranslationStatus,
  TranslatorAvailability,
} from './types'
