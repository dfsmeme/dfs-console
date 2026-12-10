import { afterEach, describe, expect, it } from 'vitest'
import { planTakes, type TranscriptSentence } from './take-migration.ts'
import { ASSET_A, ASSET_B, agent, cleanTempDirs, owner, panelOf, setup, shotOf } from './testing.ts'

afterEach(cleanTempDirs)

function spoken(text: string, start: number): TranscriptSentence {
  const chars = [...text]
  return {
    start,
    end: start + chars.length * 0.1,
    text,
    words: chars.map((char, at) => ({ text: char, start: Math.round((start + at * 0.1) * 100) / 100 })),
  }
}

const RECORDING = [
  spoken('用这个用这个方法做自媒体你看我现在把主页截个图', 1),
  spoken('接着交给AI团队', 6),
  spoken('别的话', 9),
]

describe('把关联的录音片段迁成口播句的录音段', () => {
  it('按转写切到句子上：一段对几句的按字切开，一句跨两段的拆成两句；录音素材去掉，镜头和设计时的内容跟着', () => {
    const s = setup()
    agent(s, [
      {
        op: 'add_panels',
        panels: [
          {
            id: 'p1',
            lines: ['用这个方法做自媒体。', '你看我现在把主页截个图，接着交给AI团队。'],
            materials: [
              {
                id: 'm1',
                what: '口播录音①',
                ref: { kind: 'asset', assetId: ASSET_A },
                segment: { start: 1.3, end: 4.6 },
              },
              {
                id: 'm2',
                what: '口播录音②',
                ref: { kind: 'asset', assetId: ASSET_A },
                segment: { start: 6, end: 6.9 },
              },
              { id: 'm3', what: '截图', ref: { kind: 'asset', assetId: ASSET_B } },
              { id: 'm4', what: '没用上', ref: { kind: 'asset', assetId: ASSET_A }, segment: { start: 9, end: 9.3 } },
            ],
            shots: [
              {
                id: 'p1_s1',
                lines: ['用这个方法做自媒体。', '你看我现在把主页截个图，接着交给AI团队。'],
                html: '<p>a</p>',
              },
            ],
          },
          { id: 'p2', lines: ['这一句没有录音。'] },
        ],
      },
    ])
    const plan = planTakes(s.service.board, ASSET_A, RECORDING)
    expect(plan.misses).toEqual(['第 2 条（p2）：口播没有关联带起止的录音片段，没写录音段'])
    expect(plan.unused).toEqual(['第 1 条（p1）的 m4「没用上」0:09.0–0:09.3（0.3 秒）：没有对上哪一句'])
    expect(plan.split).toHaveLength(1)
    owner(s, plan.ops, '迁移')
    const panel = panelOf(s, 'p1')
    expect(panel.lines.map(({ text, take }) => [text, take?.start, take?.end])).toEqual([
      ['用这个方法做自媒体。', 1.3, 2.2],
      ['你看我现在把主页截个图，', 2.2, 3.8],
      ['接着交给AI团队。', 6, 6.9],
    ])
    expect(panel.materials.map((material) => material.id)).toEqual(['m3'])
    const shot = shotOf(s, 'p1_s1')
    expect(shot.lines).toEqual(panel.lines.map((line) => line.id))
    expect(shot.designBasis?.lines).toEqual(panel.lines.map((line) => line.text))
    expect(shot.designBasis?.materials.map((material) => material.id)).toEqual(['m3'])
    expect(planTakes(s.service.board, ASSET_A, RECORDING).ops).toEqual([])
  })

  it('对不上的句子不写录音段，列出来', () => {
    const s = setup()
    agent(s, [
      {
        op: 'add_panels',
        panels: [
          {
            id: 'p1',
            lines: ['完全不一样的一句话。'],
            materials: [
              { id: 'm1', what: '录音', ref: { kind: 'asset', assetId: ASSET_A }, segment: { start: 9, end: 9.3 } },
            ],
          },
        ],
      },
    ])
    const plan = planTakes(s.service.board, ASSET_A, RECORDING)
    expect(plan.misses).toEqual(['第 1 条（p1）「完全不一样的一句话。」：和录音片段对不上，没写录音段'])
    owner(s, plan.ops, '迁移')
    expect(panelOf(s, 'p1').lines[0]?.take).toBeUndefined()
    expect(panelOf(s, 'p1').materials).toEqual([])
  })
})
