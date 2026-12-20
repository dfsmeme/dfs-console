import { defineConfig } from 'vitest/config'
import { maxWorkers } from '../scripts/vitest-package.ts'

export default defineConfig({
  test: {
    maxWorkers,
    globalSetup: ['../scripts/test-tmpdir.ts'],
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
  },
})
