import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { normalizePath, type UserConfig } from 'vite'
import { serviceWorkerFile } from './scripts/service-worker.ts'
import { withoutRemotion } from './scripts/without-remotion.ts'
import { RELEASE_FLAG, RELEASE_MODE } from './shared/edition.ts'
import { sourceLocationsForProjectCode } from './web/src/pick/source-plugin.ts'

const webDir = fileURLToPath(new URL('./web', import.meta.url))
const editorDir = fileURLToPath(new URL('.', import.meta.url))
const sourceRuntime = fileURLToPath(new URL('./web/src/pick/jsx-dev-runtime.ts', import.meta.url))

function reactForPreview(entryFile?: string) {
  if (!entryFile) return react()
  const entry = normalizePath(entryFile).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return react({ exclude: [/\/node_modules\//, new RegExp(`^${entry}$`)] })
}

export default ({ mode, entryFile }: { mode: string; entryFile?: string }): UserConfig => ({
  root: webDir,
  publicDir: false,
  plugins: [
    ...(mode === RELEASE_MODE ? [withoutRemotion()] : []),
    ...(mode === 'remotion' ? [serviceWorkerFile(editorDir)] : []),
    sourceLocationsForProjectCode(editorDir, sourceRuntime),
    reactForPreview(entryFile),
    tailwindcss(),
  ],
  optimizeDeps: {
    entries: ['src/**/*.{ts,tsx}', '!src/**/*.test.ts'],
    include: [
      'react',
      'react-dom',
      'react-dom/client',
      'react/jsx-runtime',
      'react/jsx-dev-runtime',
      'remotion',
      '@remotion/player',
      'use-sync-external-store/shim',
      'use-sync-external-store/shim/with-selector',
    ],
  },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./web/src', import.meta.url)) },
    dedupe: ['react', 'react-dom', 'remotion', '@remotion/player'],
  },
  define:
    mode === 'remotion'
      ? { 'import.meta.hot': 'import.meta.hot' }
      : mode === RELEASE_MODE
        ? { [RELEASE_FLAG]: 'true' }
        : undefined,
  build: {
    rolldownOptions:
      mode === 'remotion'
        ? {
            external: [
              /^react(?:-dom)?(?:\/|$)/,
              'remotion',
              '@remotion/player',
              '@/pick/sources',
              /^use-sync-external-store\//,
            ],
          }
        : undefined,
    outDir: fileURLToPath(new URL(mode === 'remotion' ? './dist/remotion' : './dist', import.meta.url)),
    emptyOutDir: true,
    chunkSizeWarningLimit: 1024,
  },
})
