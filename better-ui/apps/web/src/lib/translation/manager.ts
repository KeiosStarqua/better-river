import { translationCacheKey } from './cache'
import {
  isSupportedTargetLanguage,
  normalizeLanguageTag,
} from './languages'
import { FrancDetector } from './providers/franc'
import { NativeDetector } from './providers/native-detector'
import {
  NeedsActivationError,
  NativeTranslatorProvider,
} from './providers/native-translator'
import { TransformersProvider } from './providers/transformers'
import type {
  DetectedLanguage,
  TranslationCapabilities,
  TranslationEntry,
  TranslationSettings,
} from './types'

const STORAGE_KEY = 'better-river-translation-settings'
const DEFAULT_SETTINGS: TranslationSettings = {
  enabled: false,
  targetLanguage: 'en',
}
const MAX_CACHED_ENTRIES = 1000

type Listener = () => void

function loadSettings(): TranslationSettings | null {
  if (typeof window === 'undefined') return null
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY)
    if (!stored) return null
    const parsed = JSON.parse(stored) as Partial<TranslationSettings>
    const targetLanguage =
      typeof parsed.targetLanguage === 'string' &&
      isSupportedTargetLanguage(parsed.targetLanguage)
        ? parsed.targetLanguage
        : DEFAULT_SETTINGS.targetLanguage
    return { enabled: parsed.enabled === true, targetLanguage }
  } catch {
    // Sandboxed Freenet iframes may have no usable localStorage.
    return null
  }
}

function saveSettings(settings: TranslationSettings): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
  } catch {
    // Keep the in-memory preference when storage is unavailable.
  }
}

function browserTargetLanguage(): string | null {
  if (typeof navigator === 'undefined') return null
  const candidate = normalizeLanguageTag(navigator.language)
  return candidate && isSupportedTargetLanguage(candidate) ? candidate : null
}

export function getTranslationCapabilities(): TranslationCapabilities {
  if (typeof window === 'undefined') {
    return {
      secureContext: false,
      inIframe: false,
      nativeTranslator: false,
      nativeDetector: false,
      wasm: false,
    }
  }
  return {
    secureContext: window.isSecureContext,
    inIframe: window.self !== window.top,
    nativeTranslator:
      typeof globalThis !== 'undefined' && 'Translator' in globalThis,
    nativeDetector:
      typeof globalThis !== 'undefined' && 'LanguageDetector' in globalThis,
    wasm: typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined',
  }
}

export class TranslationManager {
  private settings: TranslationSettings = DEFAULT_SETTINGS
  private hydrated = false
  private entries = new Map<string, TranslationEntry>()
  private detectionCache = new Map<string, DetectedLanguage | null>()
  private listeners = new Set<Listener>()
  private queue: Promise<void> = Promise.resolve()
  private activeKey: string | null = null
  private nativeDetector = new NativeDetector()
  private francDetector = new FrancDetector()
  private nativeProvider = new NativeTranslatorProvider((progress) =>
    this.handleProgress(progress),
  )
  private wasmProvider = new TransformersProvider((progress) =>
    this.handleProgress(progress),
  )

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSettings = (): TranslationSettings => this.settings

  hydrate = (): void => {
    if (this.hydrated || typeof window === 'undefined') return
    this.hydrated = true
    const stored = loadSettings()
    if (stored) {
      this.settings = stored
    } else {
      const browserTarget = browserTargetLanguage()
      if (browserTarget && browserTarget !== this.settings.targetLanguage) {
        this.settings = { ...this.settings, targetLanguage: browserTarget }
      } else {
        return
      }
    }
    this.emit()
  }

  setEnabled = (enabled: boolean): void => {
    if (this.settings.enabled === enabled) return
    this.settings = { ...this.settings, enabled }
    saveSettings(this.settings)
    this.emit()
    if (enabled && this.nativeDetector.isSupported()) {
      // Enabling is a user gesture: warm the detector while activation is valid.
      void this.nativeDetector.prepare().catch(() => {})
    }
  }

  setTargetLanguage = (targetLanguage: string): void => {
    if (
      targetLanguage === this.settings.targetLanguage ||
      !isSupportedTargetLanguage(targetLanguage)
    ) {
      return
    }
    this.settings = { ...this.settings, targetLanguage }
    saveSettings(this.settings)
    this.emit()
  }

  getEntry = (key: string, targetLanguage: string): TranslationEntry => {
    let entry = this.entries.get(key)
    if (!entry) {
      entry = { key, targetLanguage, status: 'idle' }
      this.entries.set(key, entry)
      this.trimEntries()
    }
    return entry
  }

  requestTranslation = (
    text: string,
    targetLanguage: string,
    userInitiated = false,
  ): Promise<void> => {
    if (!text.trim() || !/\p{L}/u.test(text)) return Promise.resolve()
    const key = translationCacheKey(text, targetLanguage)
    const entry = this.getEntry(key, targetLanguage)
    if (entry.status === 'done' || entry.status === 'skipped') {
      return Promise.resolve()
    }
    if (
      !userInitiated &&
      (entry.status === 'error' || entry.status === 'needs-activation')
    ) {
      return Promise.resolve()
    }
    if (
      entry.status === 'queued' ||
      entry.status === 'detecting' ||
      entry.status === 'translating' ||
      entry.status === 'downloading'
    ) {
      return Promise.resolve()
    }
    this.updateEntry(key, {
      status: 'queued',
      targetLanguage,
      translated: undefined,
      sourceLanguage: undefined,
      provider: undefined,
      progress: undefined,
      error: undefined,
    })
    this.queue = this.queue.then(
      () => this.runTranslation(key, text, targetLanguage),
      () => this.runTranslation(key, text, targetLanguage),
    )
    return this.queue
  }

  dispose = (): void => {
    this.nativeDetector.dispose()
    this.francDetector.dispose()
    void this.nativeProvider.dispose().catch(() => {})
    void this.wasmProvider.dispose().catch(() => {})
  }

  private emit(): void {
    for (const listener of this.listeners) listener()
  }

  private updateEntry(key: string, patch: Partial<TranslationEntry>): void {
    const current = this.entries.get(key)
    if (!current) return
    this.entries.set(key, { ...current, ...patch, key })
    this.emit()
  }

  private trimEntries(): void {
    if (this.entries.size <= MAX_CACHED_ENTRIES) return
    for (const [key, entry] of this.entries) {
      if (this.entries.size <= MAX_CACHED_ENTRIES) break
      if (key === this.activeKey) continue
      if (
        entry.status === 'done' ||
        entry.status === 'skipped' ||
        entry.status === 'error'
      ) {
        this.entries.delete(key)
      }
    }
  }

  private handleProgress(progress: number | null): void {
    const key = this.activeKey
    if (!key) return
    const entry = this.entries.get(key)
    if (
      !entry ||
      entry.status === 'done' ||
      entry.status === 'skipped' ||
      entry.status === 'error'
    ) {
      return
    }
    if (progress === null) {
      if (entry.status === 'translating' && entry.progress === undefined) return
      this.updateEntry(key, { status: 'translating', progress: undefined })
      return
    }
    const rounded = Math.max(0, Math.min(100, Math.round(progress)))
    if (entry.status === 'downloading' && entry.progress === rounded) return
    this.updateEntry(key, { status: 'downloading', progress: rounded })
  }

  private async detectLanguage(text: string): Promise<DetectedLanguage | null> {
    const cacheKey = translationCacheKey(text, 'detect')
    if (this.detectionCache.has(cacheKey)) {
      return this.detectionCache.get(cacheKey) ?? null
    }
    let detected: DetectedLanguage | null = null
    if (this.nativeDetector.isSupported()) {
      try {
        detected = await this.nativeDetector.detect(text)
      } catch {
        detected = null
      }
    }
    if (!detected) {
      try {
        detected = await this.francDetector.detect(text)
      } catch {
        detected = null
      }
    }
    if (this.detectionCache.size >= MAX_CACHED_ENTRIES) {
      const oldest = this.detectionCache.keys().next().value
      if (oldest !== undefined) this.detectionCache.delete(oldest)
    }
    this.detectionCache.set(cacheKey, detected)
    return detected
  }

  private async runTranslation(
    key: string,
    text: string,
    targetLanguage: string,
  ): Promise<void> {
    this.activeKey = key
    try {
      this.updateEntry(key, { status: 'detecting' })
      const detected = await this.detectLanguage(text)
      const sourceLanguage = normalizeLanguageTag(detected?.language)
      if (!sourceLanguage || sourceLanguage === targetLanguage) {
        this.updateEntry(key, { status: 'skipped' })
        return
      }

      let translated: string | null = null
      let provider: 'native' | 'wasm' = 'native'

      if (this.nativeProvider.isSupported()) {
        const availability = await this.nativeProvider.availability(
          sourceLanguage,
          targetLanguage,
        )
        if (availability !== 'unavailable') {
          try {
            this.updateEntry(key, {
              status: 'translating',
              sourceLanguage,
              provider: 'native',
              progress: undefined,
              error: undefined,
            })
            translated = await this.nativeProvider.translate(
              text,
              sourceLanguage,
              targetLanguage,
            )
          } catch (error) {
            if (error instanceof NeedsActivationError) {
              this.updateEntry(key, {
                status: 'needs-activation',
                sourceLanguage,
                provider: 'native',
                progress: undefined,
                error: error.message,
              })
              return
            }
            // Native API unavailable for this pair or blocked: fall back to WASM.
            translated = null
          }
        }
      }

      if (translated === null) {
        if (!(await this.wasmProvider.isAvailable(sourceLanguage, targetLanguage))) {
          this.updateEntry(key, { status: 'skipped' })
          return
        }
        provider = 'wasm'
        this.updateEntry(key, {
          status: 'translating',
          sourceLanguage,
          provider: 'wasm',
          progress: undefined,
          error: undefined,
        })
        translated = await this.wasmProvider.translate(
          text,
          sourceLanguage,
          targetLanguage,
        )
      }

      const result = translated.trim()
      if (!result || result === text.trim()) {
        this.updateEntry(key, { status: 'skipped', sourceLanguage, provider })
        return
      }
      this.updateEntry(key, {
        status: 'done',
        translated: result,
        sourceLanguage,
        provider,
        progress: undefined,
        error: undefined,
      })
    } catch (error) {
      this.updateEntry(key, {
        status: 'error',
        progress: undefined,
        error: error instanceof Error ? error.message : String(error),
      })
    } finally {
      if (this.activeKey === key) this.activeKey = null
    }
  }
}

export const translationManager = new TranslationManager()
