import { describe, expect, it } from 'vitest'
import { overviewFrame, pannedFrom } from './overview'
import { toolsPlan } from './timeline-tools'

describe('整片缩略条', () => {
  it('点哪里到哪一帧，两头不出去', () => {
    expect(overviewFrame(150, { left: 100, width: 100 }, 301)).toBe(150)
    expect(overviewFrame(0, { left: 100, width: 100 }, 301)).toBe(0)
    expect(overviewFrame(900, { left: 100, width: 100 }, 301)).toBe(300)
  })

  it('拖范围平移到头就停', () => {
    const view = { from: 100, to: 200, full: false }
    expect(pannedFrom(view, 50, 400)).toBe(150)
    expect(pannedFrom(view, -500, 400)).toBe(0)
    expect(pannedFrom(view, 500, 400)).toBe(300)
  })
})

describe('时间线工具放不下时', () => {
  const tools = [
    { id: 'select', rank: 0, labeled: true },
    { id: 'loop', rank: 2 },
    { id: 'all', rank: 5 },
    { id: 'fit', rank: 1, labeled: true },
  ]

  it('先去掉文字，再收进更多操作，选一段最后收', () => {
    expect(toolsPlan(500, tools)).toEqual({ inline: new Set(['select', 'loop', 'all', 'fit']), labels: true })
    expect(toolsPlan(150, tools).labels).toBe(false)
    expect(toolsPlan(150, tools).inline.size).toBe(4)
    expect([...toolsPlan(110, tools).inline]).toEqual(['select', 'fit'])
    expect([...toolsPlan(20, tools).inline]).toEqual(['select'])
  })
})
