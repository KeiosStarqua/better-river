// Tracks when the bridge WebSocket is open so node-backed calls can wait for
// it instead of failing with "not connected" on a direct load or reload.
export function createConnectionGate() {
  let connected = false
  let waiters: Array<() => void> = []

  return {
    setConnected(next: boolean) {
      if (next === connected) return
      connected = next
      if (!next) return
      const pending = waiters
      waiters = []
      for (const resolve of pending) resolve()
    },
    whenConnected(): Promise<void> {
      if (connected) return Promise.resolve()
      return new Promise<void>((resolve) => waiters.push(resolve))
    },
  }
}
