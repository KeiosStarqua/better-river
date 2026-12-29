import type { TranslationProvider, TranslatorAvailability } from '../types'

const MAX_CACHED_TRANSLATORS = 6

export class NeedsActivationError extends Error {
  constructor(message = 'Language pack download needs a user action') {
    super(message)
    this.name = 'NeedsActivationError'
  }
}

function errorMessage(error: unknown): string | undefined {
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message
    return typeof message === 'string' ? message : undefined
  }
  return undefined
}

function isActivationError(error: unknown): boolean {
  const message = errorMessage(error)
  return message !== undefined && /activation/i.test(message)
}

export class NativeTranslatorProvider implements TranslationProvider {
  readonly id = 'native' as const
  private translators = new Map<string, Promise<Translator>>()

  constructor(private readonly onProgress?: (progress: number | null) => void) {}

  isSupported(): boolean {
    return typeof globalThis !== 'undefined' && 'Translator' in globalThis
  }

  async availability(
    sourceLanguage: string,
    targetLanguage: string,
  ): Promise<TranslatorAvailability> {
    if (!this.isSupported()) return 'unavailable'
    try {
      return await Translator.availability({ sourceLanguage, targetLanguage })
    } catch {
      return 'unavailable'
    }
  }

  async isAvailable(sourceLanguage: string, targetLanguage: string): Promise<boolean> {
    return (await this.availability(sourceLanguage, targetLanguage)) !== 'unavailable'
  }

  async prepare(sourceLanguage: string, targetLanguage: string): Promise<void> {
    await this.getTranslator(sourceLanguage, targetLanguage)
  }

  private getTranslator(
    sourceLanguage: string,
    targetLanguage: string,
  ): Promise<Translator> {
    const pair = `${sourceLanguage}->${targetLanguage}`
    const existing = this.translators.get(pair)
    if (existing) return existing

    if (this.translators.size >= MAX_CACHED_TRANSLATORS) {
      const oldestPair = this.translators.keys().next().value
      if (oldestPair !== undefined) {
        const oldest = this.translators.get(oldestPair)
        this.translators.delete(oldestPair)
        void oldest?.then((translator) => translator.destroy()).catch(() => {})
      }
    }

    let promise: Promise<Translator>
    promise = Translator.create({
      sourceLanguage,
      targetLanguage,
      monitor: (monitor) => {
        monitor.addEventListener('downloadprogress', (event) => {
          const loaded = (event as ProgressEvent).loaded
          if (typeof loaded === 'number' && Number.isFinite(loaded)) {
            this.onProgress?.(
              Math.round(Math.min(1, Math.max(0, loaded)) * 100),
            )
          }
        })
      },
    }).then(
      (translator) => {
        this.onProgress?.(null)
        return translator
      },
      (error) => {
        if (this.translators.get(pair) === promise) {
          this.translators.delete(pair)
        }
        if (isActivationError(error)) {
          throw new NeedsActivationError(errorMessage(error))
        }
        throw error
      },
    )
    this.translators.set(pair, promise)
    return promise
  }

  async translate(
    text: string,
    sourceLanguage: string,
    targetLanguage: string,
  ): Promise<string> {
    const translator = await this.getTranslator(sourceLanguage, targetLanguage)
    return translator.translate(text)
  }

  async dispose(): Promise<void> {
    const pending = [...this.translators.values()]
    this.translators.clear()
    await Promise.allSettled(
      pending.map((promise) =>
        promise.then((translator) => translator.destroy()),
      ),
    )
  }
}
