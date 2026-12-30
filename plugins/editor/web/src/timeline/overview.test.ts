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
    { id: 'zoom', rank: 4 },
    { id: 'fit', rank: 1, labeled: true },
  ]

  it('先去掉文字，再收进更多操作，选一段最后收', () => {
    expect(toolsPlan(500, tools, 'en')).toEqual({
      inline: new Set(['select', 'loop', 'all', 'zoom', 'fit']),
      labels: new Set(['select', 'fit']),
      showStatus: true,
    })
    expect(toolsPlan(402, tools, 'en').labels).toEqual(new Set(['select']))
    expect(toolsPlan(402, tools, 'zh').labels.size).toBe(2)
    expect(toolsPlan(450, tools, 'en', true).labels).toEqual(new Set(['select']))
    expect(toolsPlan(180, tools, 'en').inline.size).toBe(5)
    expect([...toolsPlan(110, tools, 'en').inline]).toEqual(['select', 'fit'])
    expect([...toolsPlan(72, tools, 'en').inline]).toEqual(['select'])
    expect(toolsPlan(71, tools, 'en').inline.size).toBe(0)
  })
})
