import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import { maxWorkers } from '../../scripts/vitest-package.ts'
import { RELEASE_FLAG, RELEASE_MODE } from './shared/edition.ts'

export default defineConfig(({ mode }) => ({
  define: { [RELEASE_FLAG]: JSON.stringify(mode === RELEASE_MODE) },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./web/src', import.meta.url)) },
  },
  test: {
    maxWorkers,
    globalSetup: ['../../scripts/test-tmpdir.ts'],
    include: ['server/**/*.test.ts', 'scripts/**/*.test.ts', 'web/src/**/*.test.ts', 'web/sw/**/*.test.ts'],
    css: { include: [/index\.css/] },
  },
}))
