import { describe, expect, it } from 'vitest'
import { firstSentence, lookSummary } from './style-summary.ts'

describe('长相的第一句', () => {
  it('到第一个句号为止，太长的截断', () => {
    expect(firstSentence('深底，粒子。白字。')).toBe('深底，粒子。')
    expect(firstSentence('Dark. Bright.')).toBe('Dark.')
    expect(firstSentence('一'.repeat(100))).toBe(`${'一'.repeat(80)}…`)
    expect(firstSentence('')).toBe('')
    expect(lookSummary('照「深底」这种风格定画面长什么样。\n深底，一个强调色。\n适合：讲解片。')).toBe(
      '深底，一个强调色。',
    )
    expect(lookSummary('照「深底」这种风格定画面长什么样。')).toBe('')
    expect(lookSummary('照「琥珀」这种风格定画面长什么样：炭黑底，琥珀色读数。适合终端。')).toBe('炭黑底，琥珀色读数。')
    expect(lookSummary('照「DFS」这种风格做画面。\n黑底卡片。')).toBe('黑底卡片。')
    expect(lookSummary('照着成片做。深底。')).toBe('照着成片做。')
    expect(lookSummary('照「深底」这种风格定画面长什么样\n- 深底')).toBe('深底')
    expect(lookSummary('- 深底 #000\n- 白字，\n- 一屏一个主语')).toBe('深底 #000 · 白字， 一屏一个主语')
  })
})
