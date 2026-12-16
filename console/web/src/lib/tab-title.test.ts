import { describe, expect, it } from 'vitest'
import indexHtml from '../../index.html?raw'

const sources = import.meta.glob<string>(['../**/*.{ts,tsx}', '!../**/*.test.{ts,tsx}'], {
  query: '?raw',
  import: 'default',
  eager: true,
})

describe('标签页标题', () => {
  it('页面写死 DFS Console，代码里不改它', () => {
    expect(indexHtml).toContain('<title>DFS Console</title>')
    expect(Object.keys(sources).length).toBeGreaterThan(100)
    const writers = Object.entries(sources).filter(([, text]) => /document\.title\s*=/.test(text))
    expect(writers.map(([path]) => path)).toEqual([])
  })
})
