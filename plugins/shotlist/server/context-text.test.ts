import { ShotList } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import { assistantContext, diffSummary } from './context-text.ts'
import { diffLists } from './records.ts'

const trace = { version: 1, by: 'owner' as const, at: 1 }
const shot = (id: string, lines: string[], html = '') => ({ id, lines, seconds: null, html, ...trace })
const motion = (id: string, from: string, to: string, text: string, effect: string | null = null) => ({
  id,
  from,
  to,
  text,
  effect,
  ...trace,
})
const names = { lineText: (id: string) => `「${id}」`, effectName: (id: string | null) => id ?? '' }

describe('撤销用的一句话总结', () => {
  it('只写种类和数目', () => {
    expect(
      diffSummary({
        'shot:s1': { before: null, after: { lines: [] } },
        'shot:s2': { before: { html: '一' }, after: { html: '二' } },
        'motion:m1': { before: null, after: { text: '一' } },
        'motion:m2': { before: { text: '一' }, after: null },
      }),
    ).toBe('添加 1 个镜头，修改 1 个镜头，添加 1 条动效，删除 1 条动效')
  })

  it('数不出种类时写改了镜头表', () => {
    expect(diffSummary({})).toBe('修改镜头表')
  })
})

describe('告诉助手负责人改了什么', () => {
  it('动效写挂的镜头和文字怎么变，镜头写第几个', () => {
    const before = ShotList.parse({
      shots: [shot('s1', ['l1']), shot('s2', ['l2']), shot('s3', ['l3'])],
      motions: [motion('m1', 's1', 's2', '缩小')],
    })
    const after = ShotList.parse({
      ...before,
      shots: [shot('s1', ['l1']), shot('s2', ['l2', 'l3']), shot('s3', [])],
      motions: [motion('m1', 's1', 's3', '缩小再铺满', 'eff_01ARYZ6S41TSV4RRFFQ69G5FAA')],
    })
    const context = assistantContext(after, names, diffLists(before, after), [])
    expect(context?.text).toContain('动效 m1（第 1–3 个镜头）')
    expect(context?.text).toContain('挂的镜头 第 1–2 个镜头 → 第 1–3 个镜头')
    expect(context?.text).toContain('文字 「缩小」 → 「缩小再铺满」')
    expect(context?.text).toContain('挂的效果 没挂 → eff_01ARYZ6S41TSV4RRFFQ69G5FAA')
    expect(context?.text).toContain('第 2 个镜头（镜头 ID s2）')
  })
})
