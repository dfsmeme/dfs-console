import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import { maxWorkers } from '../../scripts/vitest-package.ts'

export default defineConfig(({ mode }) => ({
  define: { __DFS_RELEASE__: JSON.stringify(mode === 'release') },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./web/src', import.meta.url)) },
  },
  test: {
    maxWorkers,
    globalSetup: ['../../scripts/test-tmpdir.ts'],
    include: ['server/**/*.test.ts', 'scripts/**/*.test.ts', 'web/src/**/*.test.ts', 'web/sw/**/*.test.ts'],
    css: { include: [/index\.css/] },
    experimental: { recordDependencies: true },
  },
}))
