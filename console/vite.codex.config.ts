import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { editionDefine, RELEASE_MODE } from './scripts/edition.ts'
import { PANEL_PAGE_DIR } from './shared/codex-panel.ts'

const pathOf = (path: string) => fileURLToPath(new URL(path, import.meta.url))

export default defineConfig(({ mode }) => ({
  root: pathOf('./web'),
  publicDir: false as const,
  plugins: [react(), tailwindcss()],
  define: { ...editionDefine(mode), 'process.env.NODE_ENV': JSON.stringify('production') },
  resolve: {
    alias: [
      { find: '@', replacement: pathOf('./web/src') },
      { find: /^@fontsource-variable\/.*$/, replacement: pathOf('./web/src/codex/no-fonts.css') },
    ],
  },
  build: {
    outDir: pathOf(`${mode === RELEASE_MODE ? './dist-release/web' : './dist'}/${PANEL_PAGE_DIR}`),
    emptyOutDir: true,
    cssCodeSplit: false,
    lib: {
      entry: pathOf('./web/src/codex/main.tsx'),
      formats: ['iife' as const],
      name: 'DfsCodexPage',
      fileName: () => 'page.js',
      cssFileName: 'page',
    },
  },
}))
