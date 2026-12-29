export type TranslatorAvailability =
  | 'available'
  | 'downloadable'
  | 'downloading'
  | 'unavailable'

export interface DetectedLanguage {
  language: string
  confidence?: number
}

export interface LanguageDetectionProvider {
  readonly id: string
  detect(text: string): Promise<DetectedLanguage | null>
  dispose(): void
}

export interface TranslationProvider {
  readonly id: 'native' | 'wasm'
  isAvailable(source: string, target: string): Promise<boolean>
  prepare(source: string, target: string): Promise<void>
  translate(text: string, source: string, target: string): Promise<string>
  dispose(): Promise<void>
}

export interface TranslationSettings {
  enabled: boolean
  targetLanguage: string
}

export type TranslationStatus =
  | 'idle'
  | 'queued'
  | 'detecting'
  | 'translating'
  | 'downloading'
  | 'done'
  | 'skipped'
  | 'needs-activation'
  | 'error'

export interface TranslationEntry {
  key: string
  targetLanguage: string
  status: TranslationStatus
  translated?: string
  sourceLanguage?: string
  provider?: 'native' | 'wasm'
  progress?: number
  error?: string
}

export interface TranslationCapabilities {
  secureContext: boolean
  inIframe: boolean
  nativeTranslator: boolean
  nativeDetector: boolean
  wasm: boolean
}
