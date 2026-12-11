import { describe, expect, it } from 'vitest'
import {
  defaultStyleTier,
  parseStyleTiers,
  styleSummaryText,
  styleTierSegments,
  writeStyleTiers,
} from './style-tiers.ts'

describe('style tiers', () => {
  it('reads an untiered section line by line, keeping indented lines and fences with their item', () => {
    const parsed = parseStyleTiers('- 卡片居中\n  宽 900\n\n- 标志\n```\na\n\nb\n```\n### 配色\n- 绿')
    expect(parsed.tiered).toBe(false)
    expect(parsed.items.map((item) => item.text)).toEqual([
      '- 卡片居中\n  宽 900',
      '- 标志',
      '```\na\n\nb\n```',
      '### 配色',
      '- 绿',
    ])
    expect(parsed.items.every((item) => item.tier === null)).toBe(true)
  })

  it('reads tier headings in either language and writes them back', () => {
    const text = '- 前言\n### Must\n- 标志在左上\n### 倾向\n- 卡片居中\n### 参考\n- 气质克制'
    const parsed = parseStyleTiers(text)
    expect(parsed.language).toBe('en')
    expect(parsed.items.map((item) => item.tier)).toEqual([null, 'must', 'prefer', 'reference'])
    expect(writeStyleTiers(parsed.items, 'prefer', 'zh')).toBe(
      '### 必守\n- 标志在左上\n\n### 倾向\n- 前言\n- 卡片居中\n\n### 参考\n- 气质克制',
    )
  })

  it('leaves untiered text without headings and ignores headings inside fences', () => {
    const items = parseStyleTiers('- a\n```\n### 必守\n```').items
    expect(items).toHaveLength(2)
    expect(writeStyleTiers(items, 'prefer', 'zh')).toBe('- a\n```\n### 必守\n```')
  })

  it('splits segments with the section default and strips headings for summaries', () => {
    expect(styleTierSegments('- a\n### 参考\n- b', 'must')).toEqual({ must: '- a', reference: '- b' })
    expect(styleSummaryText('### 必守\n- 底色 #000\n### 参考\n深底。绿字')).toBe('深底。绿字\n底色 #000')
    expect(styleSummaryText('深底。\n- 绿字')).toBe('深底。\n绿字')
    expect(defaultStyleTier('look', true)).toBe('must')
    expect(defaultStyleTier('look', false)).toBe('prefer')
    expect(defaultStyleTier('design', true)).toBe('prefer')
  })
})
