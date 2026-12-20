import { defineConfig } from 'vitest/config'
import { maxWorkers } from '../../scripts/vitest-package.ts'

export default defineConfig({
  test: {
    maxWorkers,
    include: ['src/**/*.test.ts'],
    css: { include: [/(theme|plugin-layout|index)\.css/] },
  },
})
