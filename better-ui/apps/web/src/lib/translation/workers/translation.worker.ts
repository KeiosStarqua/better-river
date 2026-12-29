import { pipeline, type ProgressInfo } from '@huggingface/transformers'

type TranslateRequest =
  | { id: number; type: 'prepare' }
  | { id: number; type: 'translate'; text: string; source: string; target: string }

type TranslateResponse =
  | { id: number; type: 'result'; text: string }
  | { id: number; type: 'error'; message: string }
  | { type: 'progress'; progress: number | null }

interface TranslatorFn {
  (
    text: string,
    options: { src_lang: string; tgt_lang: string; max_new_tokens?: number },
  ): Promise<Array<{ translation_text?: string }>>
}

const MODEL_ID = 'Xenova/m2m100_418M'

const scope = self as unknown as {
  postMessage: (message: TranslateResponse) => void
  onmessage: ((event: MessageEvent<TranslateRequest>) => void) | null
}

let translatorPromise: Promise<TranslatorFn> | null = null

function getTranslator(): Promise<TranslatorFn> {
  if (!translatorPromise) {
    translatorPromise = pipeline('translation', MODEL_ID, {
      device: 'wasm',
      dtype: 'q8',
      progress_callback: (info: ProgressInfo) => {
        if (info.status === 'progress_total') {
          scope.postMessage({
            type: 'progress',
            progress: Math.round(info.progress),
          })
        }
      },
    })
      .then((translator) => {
        scope.postMessage({ type: 'progress', progress: null })
        return translator as unknown as TranslatorFn
      })
      .catch((error) => {
        translatorPromise = null
        throw error
      })
  }
  return translatorPromise
}

scope.onmessage = async (event) => {
  const request = event.data
  if (!request) return
  try {
    const translator = await getTranslator()
    if (request.type === 'prepare') {
      scope.postMessage({ id: request.id, type: 'result', text: '' })
      return
    }
    const output = await translator(request.text, {
      src_lang: request.source,
      tgt_lang: request.target,
      max_new_tokens: 512,
    })
    scope.postMessage({
      id: request.id,
      type: 'result',
      text: output[0]?.translation_text ?? '',
    })
  } catch (error) {
    scope.postMessage({
      id: request.id,
      type: 'error',
      message: error instanceof Error ? error.message : String(error),
    })
  }
}
