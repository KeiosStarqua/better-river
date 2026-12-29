import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { devtools } from '@tanstack/devtools-vite'

import { tanstackStart } from '@tanstack/react-start/plugin/vite'

import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const rootDir = path.dirname(fileURLToPath(import.meta.url))

const config = defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(rootDir, 'src'),
      '#': path.resolve(rootDir, 'src'),
    },
  },
  plugins: [devtools(), tailwindcss(), tanstackStart(), viteReact()],
  server: {
    proxy: {
      '/v1': {
        target: 'http://127.0.0.1:7509',
        ws: true,
        changeOrigin: false,
      },
    },
  },
  preview: {
    proxy: {
      '/v1': {
        target: 'http://127.0.0.1:7509',
        ws: true,
        changeOrigin: false,
      },
    },
  },
  optimizeDeps: {
    exclude: ['@better-river/bridge'],
  },
  worker: {
    format: 'es',
  },
})

export default config
