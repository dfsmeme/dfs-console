import { describe, expect, it } from 'vitest'
import { appliedText } from './proposals.ts'

describe('提议带级别', () => {
  const prefer = { tier: 'prefer' as const, fallback: 'prefer' as const }
  const must = { tier: 'must' as const, fallback: 'prefer' as const }

  it('没分级的节：加倾向照旧接在后面，加必守就分出小节', () => {
    expect(appliedText('- 卡片居中', null, '- 一镜 2–4 秒', null, prefer)).toBe('- 卡片居中\n- 一镜 2–4 秒')
    expect(appliedText('- 卡片居中', null, '- 标志在左上', null, must)).toBe(
      '### 必守\n- 标志在左上\n\n### 倾向\n- 卡片居中',
    )
  })

  it('改的那段在同一级时原地改，不在时挪到那一级', () => {
    const text = '### 必守\n- 标志在左上\n\n### 倾向\n- 卡片居中\n- 一镜 3 秒'
    expect(appliedText(text, '- 一镜 3 秒', '- 一镜 2–4 秒', null, prefer)).toBe(
      '### 必守\n- 标志在左上\n\n### 倾向\n- 卡片居中\n- 一镜 2–4 秒',
    )
    expect(appliedText(text, '- 卡片居中', '- 卡片必须居中', null, must)).toBe(
      '### 必守\n- 标志在左上\n- 卡片必须居中\n\n### 倾向\n- 一镜 3 秒',
    )
    expect(appliedText(text, '- 不在', '- x', null, must)).toBeNull()
  })

  it('去掉一段照旧', () => {
    expect(appliedText('- a\n- b', '- b', '', null, must)).toBe('- a')
  })
})
