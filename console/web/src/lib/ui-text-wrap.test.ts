import { describe, expect, it } from 'vitest'

const sources = import.meta.glob<string>('../**/*.tsx', { query: '?raw', import: 'default', eager: true })

describe('说明文字按顺序折行', () => {
  it('自己写的界面里不带 text-balance、text-pretty', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(20)
    for (const [path, source] of Object.entries(sources)) {
      expect(source.replace(/\/\/.*$/gm, ''), path).not.toMatch(/\btext-(balance|pretty)\b/)
    }
  })
})
