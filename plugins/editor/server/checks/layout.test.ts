import { describe, expect, it } from 'vitest'
import { analyzeLayout, platformZone, zoneText } from './layout.ts'
import type { LayoutSample, MediaSample, Rect, TextSample } from './types.ts'

function text(fields: Partial<TextSample> & { r: Rect }): TextSample {
  return { s: 'p', x: '字', o: 1, l: [fields.r], c: null, cs: null, ...fields }
}

function sample(t: number, texts: TextSample[], media: MediaSample[] = [], w = 1080, h = 1920): LayoutSample {
  return { t, w, h, texts, media }
}

function run(texts: TextSample[], media: MediaSample[] = [], w = 1080, h = 1920) {
  return analyzeLayout([sample(0, texts, media, w, h), sample(0.25, texts, media, w, h)], 2)
}

describe('排版', () => {
  it('文字超出所在的框写哪一边超出多少', () => {
    const issues = run([
      text({ x: '剪辑时间省下一半还多', r: [160, 579, 880, 659], c: [120, 520, 540, 740], cs: '#card' }),
    ])
    expect(issues).toHaveLength(1)
    expect(issues[0]).toMatchObject({ kind: 'overflow', amount: 340, from: 0, to: 0.25 })
    expect(issues[0]?.where).toBe('超出所在的框 #card 的右边 340px')
  })

  it('两段字的行互相压住，同样的字叠在一起（描边、阴影）不算', () => {
    const a = text({ s: '#tagA', x: '用了一周', r: [120, 980, 440, 1074] })
    const b = text({ s: '#tagB', x: '快了三倍', r: [180, 1010, 500, 1104] })
    const issues = run([a, b])
    expect(issues.map((issue) => issue.kind)).toEqual(['overlap'])
    expect(issues[0]?.what).toBe('「用了一周」（#tagA）和「快了三倍」（#tagB）')
    expect(run([a, { ...a, s: 'span.shadow' }])).toEqual([])
  })

  it('竖屏要读的字出了 x 60–930、y 200–1500 算进了平台遮挡区，横屏不查', () => {
    const foot = text({ s: '#foot', x: '记得关注我', r: [140, 1640, 460, 1728] })
    expect(run([foot]).map((issue) => issue.kind)).toEqual(['zone'])
    expect(run([foot], [], 1920, 1080).map((issue) => issue.kind)).toEqual([])
    expect(zoneText(1080)).toBe('x 60–930、y 200–1500')
    expect(platformZone(720)).toMatchObject({ left: 40, top: 200 * (720 / 1080), right: 620, bottom: 1000 })
  })

  it('出画单独算', () => {
    const issues = run([text({ r: [1800, 300, 2000, 380] })], [], 1920, 1080)
    expect(issues).toHaveLength(1)
    expect(issues[0]).toMatchObject({ kind: 'outside', where: '超出画面的右边 80px', amount: 80 })
  })

  it('透明度低于 0.5 的字和只出现一次的（过场）不算', () => {
    const faint = text({ o: 0.3, r: [140, 1640, 460, 1728] })
    expect(run([faint])).toEqual([])
    const once = analyzeLayout([sample(0, [text({ r: [140, 1640, 460, 1728] })]), sample(0.25, []), sample(0.5, [])], 2)
    expect(once).toEqual([])
  })

  it('主体（图、视频）一半以上落在被盖住的地方算主体在平台遮挡区', () => {
    const issues = run([], [{ s: 'img.product', r: [200, 1500, 800, 1900] }])
    expect(issues[0]).toMatchObject({ kind: 'subject', what: '画面主体 img.product' })
    expect(run([], [{ s: 'video', r: [0, 0, 1080, 1920] }])).toEqual([])
  })

  it('同一个问题断开又出现时并成一条，记最严重的一次', () => {
    const narrow = text({ x: 'A', r: [160, 579, 600, 659], c: [120, 520, 540, 740] })
    const wide = text({ x: 'A', r: [160, 579, 700, 659], c: [120, 520, 540, 740] })
    const issues = analyzeLayout(
      [sample(0, [narrow]), sample(0.25, [narrow]), sample(0.5, []), sample(0.75, [wide]), sample(1, [wide])],
      2,
    )
    expect(issues).toHaveLength(1)
    expect(issues[0]).toMatchObject({ amount: 160, at: 0.75, from: 0, to: 1, samples: 4 })
  })
})
