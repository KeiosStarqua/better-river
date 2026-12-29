import { normalizeLanguageTag } from '../languages'
import type { DetectedLanguage, LanguageDetectionProvider } from '../types'

export class FrancDetector implements LanguageDetectionProvider {
  readonly id = 'franc'

  async detect(text: string): Promise<DetectedLanguage | null> {
    const trimmed = text.trim()
    if (trimmed.length < 2) return null
    const { franc } = await import('franc')
    const code = franc(trimmed.slice(0, 2048), { minLength: 4 })
    const language = normalizeLanguageTag(code)
    if (!language) return null
    return { language }
  }

  dispose(): void {}
}
