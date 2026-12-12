import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    css: { include: [/(theme|plugin-layout|index)\.css/] },
  },
})
