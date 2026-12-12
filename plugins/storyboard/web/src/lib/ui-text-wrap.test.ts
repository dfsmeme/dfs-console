import { describe, expect, it } from 'vitest'

const own = import.meta.glob<string>(['../**/*.{ts,tsx,css}', '!../**/*.test.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
})

const withoutComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')

describe('说明文字按顺序折行', () => {
  it('自己的代码和样式里不用平衡折行', () => {
    expect(Object.keys(own).length).toBeGreaterThan(20)
    for (const [path, source] of Object.entries(own)) {
      expect(withoutComments(source), path).not.toMatch(
        /\btext-(balance|pretty)\b|text-wrap(-style)?:\s*(balance|pretty)/,
      )
    }
  })
})
