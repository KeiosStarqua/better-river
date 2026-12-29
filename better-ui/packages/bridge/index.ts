/// <reference path="./env.d.ts" />
import init, * as bindings from './pkg/bridge.js'
import wasmUrl from './pkg/bridge_bg.wasm?url'

export type BridgeBindings = typeof bindings

let initialization: Promise<BridgeBindings> | undefined

export function loadBridge(): Promise<BridgeBindings> {
  if (!initialization) {
    initialization = Promise.resolve()
      .then(() => init(wasmUrl))
      .then(() => bindings)
      .catch((error) => {
        initialization = undefined
        throw error
      })
  }
  return initialization
}
