import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import { maxWorkers } from '../../scripts/vitest-package.ts'

export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./web/src', import.meta.url)) },
  },
  test: {
    maxWorkers,
    globalSetup: ['../../scripts/test-tmpdir.ts'],
    include: ['server/**/*.test.ts', 'web/src/**/*.test.ts'],
    css: { include: [/index\.css/] },
  },
})
