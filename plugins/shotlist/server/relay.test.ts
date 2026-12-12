import { describe, expect, it } from 'vitest'
import type { FrameBlock } from '../shared/api.ts'
import { keptThrough, relayBlocks, seamRelay } from './relay.ts'

const block = (name: string, box: Partial<FrameBlock> = {}): FrameBlock => ({
  name,
  caption: false,
  x: 100,
  y: 100,
  width: 200,
  height: 200,
  ...box,
})

const side = (names: string[] | null, hasFrame = true) => ({
  hasFrame,
  blocks: names ? names.map((name) => ({ name, x: 0, y: 0, width: 0.1, height: 0.1 })) : null,
})

describe('接力', () => {
  it('不算字幕、裁进画幅后占 60% 以上的底和背景、整块在画幅外面的；位置裁到画幅里按比例给', () => {
    const blocks = relayBlocks(
      [
        block('卡'),
        block('字幕', { caption: true }),
        block('底', { x: -100, y: 0, width: 1200, height: 1920 }),
        block('外面', { x: 1100 }),
        block('一半出去', { x: 980, width: 200 }),
        block('六成以下', { x: 0, y: 0, width: 1080, height: 1100 }),
      ],
      1080,
      1920,
    )
    expect(blocks.map((item) => item.name)).toEqual(['卡', '一半出去', '六成以下'])
    expect(blocks[1]).toMatchObject({ x: 980 / 1080, width: 100 / 1080 })
  })

  it('前后有同名的块是接上；有动效盖住又没有是断开，没盖住的另算；没量、没画关键帧都不算断开', () => {
    expect(seamRelay({ motions: ['m1'] }, side(['卡', '底卡']), side(['底卡', '卡']))).toEqual({
      kind: 'linked',
      names: ['卡', '底卡'],
    })
    expect(seamRelay({ motions: ['m1'] }, side(['卡']), side(['图']))).toEqual({ kind: 'unrelayed', names: [] })
    expect(seamRelay({ motions: [] }, side(['卡']), side(['图']))).toEqual({ kind: 'apart', names: [] })
    expect(seamRelay({ motions: ['m1'] }, side(['卡']), side(null))).toEqual({ kind: 'unmeasured', names: [] })
    expect(seamRelay({ motions: ['m1'] }, side(null, false), side(['卡']))).toEqual({ kind: 'noFrame', names: [] })
  })

  it('长动效：每张都有的名字一路留着，第一处没有同名的接缝是从哪断的', () => {
    expect(keptThrough([side(['底', '卡']), side(['底', '卡']), side(['底'])])).toEqual({
      kept: ['底'],
      breaksAfter: null,
      measured: true,
    })
    expect(keptThrough([side(['底']), side(['底']), side(['图']), side(['图'])])).toEqual({
      kept: [],
      breaksAfter: 1,
      measured: true,
    })
    expect(keptThrough([side(['底']), side(null)]).measured).toBe(false)
  })
})
