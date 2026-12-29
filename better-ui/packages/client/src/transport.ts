import { loadBridge, type BridgeBindings } from '@better-river/bridge'

// Better River's deployed contract id encodes to this base32 contract-origin
// host. Connecting to it from the Vite dev server binds the same delegate
// storage origin as the published app on the local node.
const DEV_CONTRACT_HOST =
  '6wyzjnof5bqdgbtccibszs5yhduj23zh545vtxbxxxicmf46emia.localhost'

let active: BridgeBindings | null = null

export async function openBridge(): Promise<BridgeBindings> {
  active = await loadBridge()
  return active
}

export function currentBridge(): BridgeBindings | null {
  return active
}

export function nodeWebSocketUrl(): string {
  const location = window.location
  const wsProtocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  const win = window as unknown as {
    __FREENET_AUTH_TOKEN__?: string
    __FREENET_WS_URL__?: string
  }
  const override =
    win.__FREENET_WS_URL__ ??
    (import.meta.env.VITE_FREENET_WS_URL as string | undefined)
  const isViteDev =
    import.meta.env.DEV && (location.port === '3000' || location.port === '5173')
  const token = win.__FREENET_AUTH_TOKEN__
  const base =
    override ??
    (isViteDev
      ? token
        ? 'ws://127.0.0.1:7509/v1/contract/command?encodingProtocol=native'
        : `ws://${DEV_CONTRACT_HOST}:7509/v1/contract/command?encodingProtocol=native`
      : `${wsProtocol}//${location.host}/v1/contract/command?encodingProtocol=native`)
  return token && !override
    ? `${base}${base.includes('?') ? '&' : '?'}authToken=${encodeURIComponent(token)}`
    : base
}
