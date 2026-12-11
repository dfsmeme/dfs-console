import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    globalSetup: ['../scripts/test-tmpdir.ts'],
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
  },
})
