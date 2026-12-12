import type { HostClimb, HostClimbFrame, HostClimbRound } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import {
  climbHandoff,
  climbParamsOf,
  countsText,
  defaultPair,
  frameRows,
  isClimbPath,
  issuePlace,
  rowOfIssue,
} from './climb'

function frame(label: string, at: number, scope: string | null, hash = label): HostClimbFrame {
  return { hash, mimeType: 'image/png', label, at, scope }
}

function round(n: number, frames: HostClimbFrame[], issues: HostClimbRound['issues'] = null): HostClimbRound {
  return {
    n,
    status: 'done',
    commit: `c${n}`,
    changes: null,
    frames,
    report: null,
    failed: null,
    issues,
    review: null,
    note: null,
  }
}

function climb(rounds: HostClimbRound[], recommended: number | null): HostClimb {
  return {
    id: 'climb_1',
    title: '样片 · UI 表现',
    target: 'video',
    status: 'stopped',
    threadId: 'thr_1',
    improverThreadId: 'thr_2',
    link: '/t/thr_1',
    rounds,
    recommended,
  }
}

const shot = frame('镜头 1.1 · 1.5 秒', 1.5, '镜头 1.1')

describe('爬坡对比', () => {
  it('认页面地址和参数', () => {
    expect(isClimbPath('/p/h/x/climb', '/p/h/x/')).toBe(true)
    expect(isClimbPath('/p/h/x/climbs', '/p/h/x/')).toBe(false)
    expect(climbParamsOf({ climb: 'climb_1', a: '0', b: '2' })).toEqual({ climb: 'climb_1', a: 0, b: 2 })
    expect(climbParamsOf({ climb: 'climb_1', a: '-1', b: 'x' })).toEqual({ climb: 'climb_1', a: null, b: null })
  })

  it('默认左边原样、右边推荐的一轮，没推荐时最后一轮；没截帧的轮不算', () => {
    const rounds = [round(0, [shot]), round(1, [shot]), round(2, [shot]), round(3, [])]
    expect(defaultPair(climb(rounds, 1))).toEqual({ a: 0, b: 1 })
    expect(defaultPair(climb(rounds, null))).toEqual({ a: 0, b: 2 })
    expect(defaultPair(climb(rounds, 3))).toEqual({ a: 0, b: 2 })
    expect(defaultPair(climb(rounds, 1), { a: 2, b: 0 })).toEqual({ a: 2, b: 0 })
    expect(defaultPair(climb([], null))).toEqual({ a: null, b: null })
  })

  it('两轮的截帧按名字配对、按时间排，缺的一边空着', () => {
    const late = frame('镜头 1.2 · 4 秒', 4, '镜头 1.2')
    const cut = frame('转场 1.1→1.2 · 前', 3.9, null)
    const rows = frameRows(round(0, [late, shot]), round(1, [shot, cut]))
    expect(rows.map((row) => [row.label, Boolean(row.a), Boolean(row.b)])).toEqual([
      ['镜头 1.1 · 1.5 秒', true, true],
      ['转场 1.1→1.2 · 前', false, true],
      ['镜头 1.2 · 4 秒', true, false],
    ])
  })

  it('问题对到同一段里最近的截帧，段名对不上时找全片最近的', () => {
    const rows = frameRows(
      round(0, [shot, frame('镜头 1.1 · 2.5 秒', 2.5, '镜头 1.1'), frame('镜头 1.2 · 3 秒', 3, '镜头 1.2')]),
      null,
    )
    expect(rowOfIssue(rows, { scope: '镜头 1.1', at: 2.9 })).toBe('镜头 1.1 · 2.5 秒')
    expect(rowOfIssue(rows, { scope: '别处', at: 2.9 })).toBe('镜头 1.2 · 3 秒')
    expect(rowOfIssue(rows, { scope: '镜头 1.2', at: null })).toBe('镜头 1.2 · 3 秒')
    expect(rowOfIssue([], { scope: null, at: 1 })).toBeNull()
  })

  it('写法：各级问题数、问题在哪、交给助手的话', () => {
    expect(countsText(null)).toBe('未评')
    expect(countsText({ critical: 1, major: 0, minor: 2 })).toBe('严重 1 · 一般 0 · 建议 2')
    expect(issuePlace({ scope: '镜头 1.1', at: 1.25 })).toBe('镜头 1.1 · 1.3 秒')
    expect(issuePlace({ scope: null, at: null })).toBe('整片')
    expect(issuePlace({ scope: '1.1 · 1.5 秒', at: 1.5 })).toBe('1.1 · 1.5 秒')
    expect(climbHandoff(null).title).toBe('爬坡 · 整片')
    const scoped = climbHandoff({ id: 'shot_9', label: '6', layer: 'shot' })
    expect(scoped.title).toBe('爬坡 · 第 6 个镜头')
    expect(scoped.text).toContain('样片的第 6 个镜头（范围 ID shot_9）')
    const panel = climbHandoff({ id: 'p3', label: '第 3 条', layer: 'panel' })
    expect(panel.title).toBe('爬坡 · 第 3 条')
    expect(panel.text).toContain('样片的第 3 条（范围 ID p3）')
  })
})
