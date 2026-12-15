import { describe, expect, it } from 'vitest'
import type { CheckedGroup } from '../checks/run.ts'
import { kindsOf, planFrames, scopeItems } from './plan.ts'

function group(short: string, from: number, to: number, kind: CheckedGroup['kind'] = 'shot'): CheckedGroup {
  return { kind, short, title: short, from, to }
}

describe('爬坡的截帧', () => {
  it('每段中间一帧，相接的两段在切点前后各抽几帧，按时刻排', () => {
    const frames = planFrames([group('1', 0, 2), group('2', 2, 5)], 5)
    expect(frames.map((frame) => frame.at)).toEqual([1, 1.6, 1.88, 2.12, 2.4, 3.5])
    expect(frames[0]).toEqual({ at: 1, label: '第 1 个镜头 · 1 秒', scope: '第 1 个镜头' })
    expect(frames[1]?.label).toBe('第 1 个镜头 → 第 2 个镜头 转场前 0.4 秒')
    expect(frames[3]?.scope).toBe('第 2 个镜头')
  })

  it('段外的空隙不截，不相接的两段不算转场', () => {
    const frames = planFrames([group('1', 0, 2), group('镜头外', 2, 3, 'gap'), group('2', 3, 4)], 4)
    expect(frames.map((frame) => frame.at)).toEqual([1, 3.5])
  })

  it('超过上限先少抽转场，再只留每段一帧，再均匀挑', () => {
    const many = Array.from({ length: 6 }, (_, index) => group(`${index * 2 + 1}`, index, index + 1))
    expect(planFrames(many, 6, 20)).toHaveLength(16)
    expect(planFrames(many, 6, 8)).toHaveLength(6)
    expect(planFrames(many, 6, 3).map((frame) => frame.scope)).toEqual(['第 1 个镜头', '第 5 个镜头', '第 9 个镜头'])
  })

  it('靠近片尾的时刻收到片子里面', () => {
    const frames = planFrames([group('整片', 0, 0.06, 'film')], 0.06)
    expect(frames[0]?.at).toBe(0.01)
  })
})

describe('爬坡的范围和维度', () => {
  it('分镜和镜头表里的镜头都列出来，镜头写第几个', () => {
    const items = scopeItems({
      panels: [{ id: 'p1', name: '开场', voiceover: '大家好', visual: '', lines: [] }],
      shots: [{ id: 's1', number: 1, lines: ['l1'], voiceover: '大家好', panels: ['p1'], seconds: null }],
    })
    expect(items).toEqual([
      { id: 'p1', label: '第 1 条 开场', group: '分镜', detail: '大家好' },
      { id: 's1', label: '第 1 个镜头', group: '镜头', detail: '大家好' },
    ])
  })

  it('维度对到量化检查的几项，没选时查画面的几项', () => {
    expect(kindsOf(['ui', 'motion'])).toEqual(['brightness', 'layout', 'motion'])
    expect(kindsOf(['alignment'])).toEqual(['cuts', 'voice'])
    expect(kindsOf([])).toEqual(['brightness', 'layout', 'motion'])
  })
})
