import type { TranslationProvider } from '../types'

interface PendingRequest {
  resolve: (value: string) => void
  reject: (reason?: unknown) => void
}

type WorkerRequest =
  | { id: number; type: 'prepare' }
  | { id: number; type: 'translate'; text: string; source: string; target: string }

type WorkerResponse =
  | { id: number; type: 'result'; text: string }
  | { id: number; type: 'error'; message: string }
  | { type: 'progress'; progress: number | null }

export class TransformersProvider implements TranslationProvider {
  readonly id = 'wasm' as const
  private worker: Worker | null = null
  private nextId = 1
  private pending = new Map<number, PendingRequest>()

  constructor(private readonly onProgress?: (progress: number | null) => void) {}

  async isAvailable(_source: string, _target: string): Promise<boolean> {
    return typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined'
  }

  async prepare(_source: string, _target: string): Promise<void> {
    await this.request({ type: 'prepare' })
  }

  async translate(
    text: string,
    source: string,
    target: string,
  ): Promise<string> {
    return this.request({ type: 'translate', text, source, target })
  }

  private getWorker(): Worker {
    if (this.worker) return this.worker
    const worker = new Worker(
      new URL('../workers/translation.worker.ts', import.meta.url),
      { type: 'module' },
    )
    worker.addEventListener('message', (event: MessageEvent<WorkerResponse>) => {
      const data = event.data
      if (!data) return
      if ('type' in data && data.type === 'progress') {
        this.onProgress?.(data.progress)
        return
      }
      const pending = this.pending.get(data.id)
      if (!pending) return
      this.pending.delete(data.id)
      if (data.type === 'error') pending.reject(new Error(data.message))
      else pending.resolve(data.text)
    })
    worker.addEventListener('error', (event) => {
      const error = new Error(event.message || 'Translation worker failed')
      for (const pending of this.pending.values()) pending.reject(error)
      this.pending.clear()
      worker.terminate()
      if (this.worker === worker) this.worker = null
    })
    this.worker = worker
    return worker
  }

  private request(
    payload:
      | { type: 'prepare' }
      | { type: 'translate'; text: string; source: string; target: string },
  ): Promise<string> {
    const worker = this.getWorker()
    const id = this.nextId
    this.nextId += 1
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      const message: WorkerRequest = { id, ...payload }
      worker.postMessage(message)
    })
  }

  async dispose(): Promise<void> {
    this.worker?.terminate()
    this.worker = null
    for (const pending of this.pending.values()) {
      pending.reject(new Error('Translation provider disposed'))
    }
    this.pending.clear()
  }
}
