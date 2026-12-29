import { normalizeLanguageTag } from '../languages'
import type { DetectedLanguage, LanguageDetectionProvider } from '../types'

const MIN_CONFIDENCE = 0.7

function hasLanguageDetector(): boolean {
  return typeof globalThis !== 'undefined' && 'LanguageDetector' in globalThis
}

export class NativeDetector implements LanguageDetectionProvider {
  readonly id = 'native'
  private detectorPromise: Promise<LanguageDetector> | null = null

  isSupported(): boolean {
    return hasLanguageDetector()
  }

  async prepare(): Promise<void> {
    await this.getDetector()
  }

  private getDetector(): Promise<LanguageDetector> {
    if (!hasLanguageDetector()) {
      return Promise.reject(new Error('LanguageDetector is not available'))
    }
    if (!this.detectorPromise) {
      this.detectorPromise = LanguageDetector.create().catch((error) => {
        this.detectorPromise = null
        throw error
      })
    }
    return this.detectorPromise
  }

  async detect(text: string): Promise<DetectedLanguage | null> {
    const detector = await this.getDetector()
    const results = await detector.detect(text)
    const best = [...(results ?? [])].sort(
      (a, b) => (b.confidence ?? 0) - (a.confidence ?? 0),
    )[0]
    if (!best?.detectedLanguage) return null
    if (
      typeof best.confidence === 'number' &&
      best.confidence < MIN_CONFIDENCE
    ) {
      return null
    }
    const language = normalizeLanguageTag(best.detectedLanguage)
    if (!language) return null
    return { language, confidence: best.confidence }
  }

  dispose(): void {
    const pending = this.detectorPromise
    this.detectorPromise = null
    void pending?.then((detector) => detector.destroy()).catch(() => {})
  }
}
