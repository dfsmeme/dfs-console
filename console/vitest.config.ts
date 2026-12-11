import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import { RELEASE_MODE, releaseDefine } from './scripts/edition.ts'

export default defineConfig(({ mode }) => ({
  define: releaseDefine(mode === RELEASE_MODE),
  resolve: {
    alias: { '@': fileURLToPath(new URL('./web/src', import.meta.url)) },
  },
  test: {
    globalSetup: ['../scripts/test-tmpdir.ts'],
    include: ['server/**/*.test.ts', 'web/src/**/*.test.ts', 'scripts/**/*.test.ts'],
    css: { include: [/index\.css/] },
  },
}))
