import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'
import { monacoPortuguese } from './i18n/monaco-nls'

export default defineConfig({
  main: {},
  // O preload roda em sandbox, que só aceita CommonJS.
  preload: { build: { rollupOptions: { output: { format: 'cjs', entryFileNames: 'index.cjs' } } } },
  renderer: {
    plugins: [react(), monacoPortuguese()],
    worker: { format: 'es' },
    build: { chunkSizeWarningLimit: 8000 }
  }
})
