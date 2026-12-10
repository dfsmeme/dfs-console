import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const webDir = fileURLToPath(new URL('./web', import.meta.url))

export default defineConfig({
  root: webDir,
  publicDir: false,
  plugins: [react(), tailwindcss()],
  optimizeDeps: {
    entries: ['src/**/*.{ts,tsx}', '!src/**/*.test.ts'],
  },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./web/src', import.meta.url)) },
    dedupe: ['react', 'react-dom'],
  },
  build: {
    outDir: fileURLToPath(new URL('./dist', import.meta.url)),
    emptyOutDir: true,
    chunkSizeWarningLimit: 1024,
  },
})
