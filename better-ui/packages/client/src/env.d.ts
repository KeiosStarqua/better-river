interface ImportMetaEnv {
  readonly DEV: boolean
  readonly VITE_FREENET_WS_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
