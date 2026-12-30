import { existsSync, readFileSync, rmSync } from 'node:fs'
import path from 'node:path'
import { KEY_DIR, originsFilePath, type E2EOrigins } from './global-setup'

export default async function globalTeardown() {
  if (process.env.E2E_REUSE_ORIGINS === '1') return
  const file = originsFilePath()
  if (existsSync(file)) {
    try {
      const origins = JSON.parse(readFileSync(file, 'utf8')) as E2EOrigins
      for (const origin of [origins.fresh, origins.main, origins.visitor]) {
        const keyFile = path.join(KEY_DIR, `${origin.key}.toml`)
        if (existsSync(keyFile)) rmSync(keyFile, { force: true })
      }
    } catch {
      // best effort cleanup
    }
    rmSync(file, { force: true })
  }
}
