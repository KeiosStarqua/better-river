import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { devtools } from '@tanstack/devtools-vite'

import { tanstackStart } from '@tanstack/react-start/plugin/vite'

import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const rootDir = path.dirname(fileURLToPath(import.meta.url))
const DEPLOY_BASE =
  '/v1/contract/web/HY5wV8vCmrUbdsDSyyfoUA3P3eiGLi1Wwo2hVVETzQUF/'

const config = defineConfig(({ command }) => ({
  base: command === 'build' ? DEPLOY_BASE : '/',
  resolve: {
    alias: {
      '@': path.resolve(rootDir, 'src'),
      '#': path.resolve(rootDir, 'src'),
    },
  },
  plugins: [
    {
      name: 'better-river-raw-wasm',
      enforce: 'pre',
      load(id) {
        const file = id.split('?')[0]
        if (file.endsWith('.wasm')) {
          const b64 = readFileSync(file).toString('base64')
          return `const s=atob(${JSON.stringify(b64)});export default Uint8Array.from(s,(c)=>c.charCodeAt(0))`
        }
      },
    },
    devtools(),
    tailwindcss(),
    tanstackStart({ spa: { enabled: true }, router: { basepath: '/' } }),
    viteReact(),
  ],
  server:
    command === 'serve' && !process.env.TSS_PRERENDERING
      ? {
          proxy: {
            '/v1': {
              target: 'http://127.0.0.1:7509',
              ws: true,
              changeOrigin: false,
            },
          },
        }
      : undefined,
  preview:
    command === 'serve' && !process.env.TSS_PRERENDERING
      ? {
          proxy: {
            '/v1': {
              target: 'http://127.0.0.1:7509',
              ws: true,
              changeOrigin: false,
            },
          },
        }
      : undefined,
  optimizeDeps: {
    exclude: ['@better-river/bridge'],
  },
  worker: {
    format: 'es',
  },
}))

export default config
