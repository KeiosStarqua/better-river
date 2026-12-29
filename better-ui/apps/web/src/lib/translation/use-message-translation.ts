import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { translationCacheKey } from './cache'
import { translationManager } from './manager'

export function useMessageTranslation(text: string, skip = false) {
  const settings = useSyncExternalStore(
    translationManager.subscribe,
    translationManager.getSettings,
    translationManager.getSettings,
  )
  const enabled = settings.enabled && !skip
  const targetLanguage = settings.targetLanguage
  const key = translationCacheKey(text, targetLanguage)
  const getEntry = useCallback(
    () => translationManager.getEntry(key, targetLanguage),
    [key, targetLanguage],
  )
  const entry = useSyncExternalStore(
    translationManager.subscribe,
    getEntry,
    getEntry,
  )
  const [visible, setVisible] = useState(false)
  const [showOriginal, setShowOriginal] = useState(false)
  const observerRef = useRef<IntersectionObserver | null>(null)

  const observe = useCallback(
    (node: HTMLElement | null) => {
      observerRef.current?.disconnect()
      observerRef.current = null
      if (!node || !enabled) return
      if (typeof IntersectionObserver === 'undefined') {
        setVisible(true)
        return
      }
      const observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((item) => item.isIntersecting)) {
            setVisible(true)
            observer.disconnect()
            observerRef.current = null
          }
        },
        { rootMargin: '300px 0px' },
      )
      observer.observe(node)
      observerRef.current = observer
    },
    [enabled],
  )

  useEffect(
    () => () => {
      observerRef.current?.disconnect()
      observerRef.current = null
    },
    [],
  )

  useEffect(() => {
    if (!enabled || !visible) return
    void translationManager.requestTranslation(text, targetLanguage)
  }, [enabled, visible, text, targetLanguage])

  useEffect(() => {
    setShowOriginal(false)
  }, [key])

  const retry = useCallback(() => {
    void translationManager.requestTranslation(text, targetLanguage, true)
  }, [text, targetLanguage])

  const translated =
    enabled && entry.status === 'done' ? entry.translated : undefined

  return {
    observe,
    enabled,
    status: entry.status,
    translated:
      translated && translated !== text ? translated : undefined,
    sourceLanguage: entry.sourceLanguage,
    provider: entry.provider,
    progress: entry.progress,
    error: entry.error,
    showOriginal,
    setShowOriginal,
    retry,
  }
}
