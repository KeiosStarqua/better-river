// Turn the SPA shell prerendered at /_shell into the Freenet website entry
// index.html: the router runs on hash history, so server-rendered root-relative
// route links (href="/discover", ...) must become hash links (href="#/discover").
// Asset URLs stay absolute under /v1/contract/web/<id>/.
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const shellPath = path.join(root, 'dist/client/_shell.html')
const indexPath = path.join(root, 'dist/client/index.html')

if (existsSync(shellPath)) {
  const html = readFileSync(shellPath, 'utf8').replace(
    /href="\/(?!v1\/contract\/web\/)/g,
    'href="#/',
  )
  writeFileSync(indexPath, html)
  console.log(`wrote ${path.relative(root, indexPath)} (${html.length} bytes)`)
}
