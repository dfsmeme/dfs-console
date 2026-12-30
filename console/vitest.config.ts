import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import { maxWorkers } from '../scripts/vitest-package.ts'
import { editionDefine } from './scripts/edition.ts'

export default defineConfig(({ mode }) => ({
  define: editionDefine(mode),
  resolve: {
    alias: { '@': fileURLToPath(new URL('./web/src', import.meta.url)) },
  },
  test: {
    maxWorkers,
    globalSetup: ['../scripts/test-tmpdir.ts'],
    setupFiles: ['./scripts/test-setup.ts'],
    include: ['server/**/*.test.ts', 'web/src/**/*.test.ts', 'scripts/**/*.test.ts'],
    css: { include: [/index\.css/] },
    experimental: { recordDependencies: true },
  },
}))
