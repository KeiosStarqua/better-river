import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const NODE_URL = process.env.FREENET_NODE_URL || 'http://127.0.0.1:7509'
const FDEV = process.env.FDEV || 'fdev'
const FIXED_ORIGINS_FILE = fileURLToPath(new URL('./.e2e-origins.json', import.meta.url))
const KEY_DIR = path.join(homedir(), '.config', 'freenet', 'website-keys')

export type TestOrigin = { contractId: string; token: string; key: string }
export type E2EOrigins = { main: TestOrigin; fresh: TestOrigin; visitor: TestOrigin }

export function originsFilePath(): string {
  return process.env.E2E_ORIGINS_FILE || FIXED_ORIGINS_FILE
}

function fdev(args: string[]): string {
  try {
    return execFileSync(FDEV, args, { encoding: 'utf8', timeout: 120_000, stdio: ['ignore', 'pipe', 'pipe'] })
  } catch (error) {
    const e = error as { stderr?: string; stdout?: string; message?: string }
    throw new Error(`fdev ${args[0]} failed: ${(e.stderr || e.stdout || e.message || '').trim()}`)
  }
}

async function provisionOrigin(label: string, runId: string): Promise<TestOrigin> {
  const key = `br-e2e-${runId}-${label}`
  fdev(['website', 'init', key])
  const siteDir = mkdtempSync(path.join(tmpdir(), 'br-e2e-site-'))
  try {
    writeFileSync(
      path.join(siteDir, 'index.html'),
      `<!DOCTYPE html><meta charset="utf-8"><title>Better River E2E ${label}</title><h1>E2E ${label}</h1>`,
    )
    const out = fdev(['website', 'publish', siteDir, '--key', key])
    const match = out.match(/Publishing website as contract ([1-9A-HJ-NP-Za-km-z]{40,50})/)
    if (!match) throw new Error(`could not parse contract id from fdev publish output:\n${out}`)
    const contractId = match[1]
    const res = await fetch(`${NODE_URL}/v1/contract/web/${contractId}/`)
    const auth = res.headers.get('authorization') || ''
    const token = auth.replace(/^Bearer\s+/i, '')
    if (!token) {
      throw new Error(
        `local node at ${NODE_URL} did not mint an authorization token for ${contractId} (HTTP ${res.status})`,
      )
    }
    return { contractId, token, key }
  } finally {
    rmSync(siteDir, { recursive: true, force: true })
  }
}

export default async function globalSetup() {
  if (process.env.E2E_REUSE_ORIGINS === '1' && existsSync(FIXED_ORIGINS_FILE)) {
    process.env.E2E_ORIGINS_FILE = FIXED_ORIGINS_FILE
    return
  }
  try {
    const res = await fetch(
      `${NODE_URL}/v1/contract/web/HY5wV8vCmrUbdsDSyyfoUA3P3eiGLi1Wwo2hVVETzQUF/?__sandbox=1`,
    )
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
  } catch (error) {
    throw new Error(
      `Better River E2E needs a running local Freenet node at ${NODE_URL} (${(error as Error).message}) and fdev on PATH`,
    )
  }
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
  const origins: E2EOrigins = {
    fresh: await provisionOrigin('fresh', runId),
    main: await provisionOrigin('main', runId),
    visitor: await provisionOrigin('visitor', runId),
  }
  const file = path.join(path.dirname(FIXED_ORIGINS_FILE), `.e2e-origins-${process.pid}-${Date.now()}.json`)
  process.env.E2E_ORIGINS_FILE = file
  writeFileSync(file, JSON.stringify(origins, null, 2))
  console.log(
    `E2E origins provisioned: fresh=${origins.fresh.contractId} main=${origins.main.contractId} visitor=${origins.visitor.contractId}`,
  )
}

export { KEY_DIR }
