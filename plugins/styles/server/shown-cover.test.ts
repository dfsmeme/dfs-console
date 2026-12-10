import { describe, expect, it } from 'vitest'
import { contrast, shownCoverKind, swatchColors, swatchSvg, textColorOn } from './shown-cover.ts'

describe('色卡', () => {
  it('只认 #RRGGBB，按先后去重、统一大写', () => {
    expect(swatchColors('底 #0b0d10，字 #E8ECF1；#0B0D10 再写一次，#FFF 和 #12345678 不算')).toEqual([
      '#0B0D10',
      '#E8ECF1',
    ])
  })

  it('名字的字色挑和底色对比大的', () => {
    expect(textColorOn('#0B0D10')).toBe('#FFFFFF')
    expect(textColorOn('#FAF7F0')).toBe('#111111')
    expect(textColorOn('#FFB000')).toBe('#111111')
    expect(contrast('#FFFFFF', '#000000')).toBeCloseTo(21)
  })

  it('只有一个色值时铺满、不排色条', () => {
    const svg = swatchSvg('一色', ['#202020'])
    expect(svg.match(/<rect/g)).toHaveLength(1)
    expect(svg).toContain('y="180"')
  })

  it('封面、示例、色卡、没有', () => {
    expect(shownCoverKind({ cover: true, look: '', exampleKinds: [] })).toBe('cover')
    expect(shownCoverKind({ cover: false, look: '#101010', exampleKinds: ['audio', 'video'] })).toBe('example')
    expect(shownCoverKind({ cover: false, look: '#101010', exampleKinds: ['audio'] })).toBe('swatch')
    expect(shownCoverKind({ cover: false, look: '黑', exampleKinds: [] })).toBeNull()
  })
})
