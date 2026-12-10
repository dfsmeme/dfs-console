import type { StyleLayer } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import type { StyleView } from '../../../shared/api'
import { firstSentence, lookSummary, styleDraftOf } from './style-text'

const view = (id: string, patch: Partial<StyleView>): StyleView => ({
  id,
  name: id,
  look: `${id} 的长相`,
  brand: false,
  deleted: false,
  cover: false,
  shownCover: null,
  version: 1,
  lookExamples: 0,
  problem: null,
  curating: false,
  ...patch,
})

describe('存成库里新的一条', () => {
  it('品牌层和取不到的不放进去，其余按从高到低拼', () => {
    const layers: StyleLayer[] = [
      { from: 'board', kind: 'style', styleId: 'brand', brand: true, main: false },
      { from: 'panel', kind: 'style', styleId: 'unknown', brand: null, main: false },
      { from: 'panel', kind: 'notes', notes: ' 讲录屏 ' },
      { from: 'panel', kind: 'style', styleId: 'mag', brand: false, main: false },
      { from: 'board', kind: 'notes', notes: '别闪' },
      { from: 'board', kind: 'style', styleId: 'main', brand: false, main: true },
    ]
    const styles = {
      brand: view('brand', { brand: true }),
      unknown: view('unknown', { brand: null, look: null, problem: '连不上' }),
      mag: view('mag', { name: '杂志' }),
      main: view('main', {}),
    }
    expect(styleDraftOf(layers, styles)).toBe('讲录屏\n\nmag 的长相\n\n别闪\n\nmain 的长相')
    expect(styleDraftOf(layers.slice(0, 2), styles)).toBe('')
  })
})

describe('长相的第一句', () => {
  it('取到第一个句号，过长截断，空白压成一个', () => {
    expect(firstSentence('黑底，粒子。第二句')).toBe('黑底，粒子。')
    expect(firstSentence('  深色\n  粒子  ')).toBe('深色 粒子')
    expect(firstSentence('字'.repeat(100))).toBe(`${'字'.repeat(80)}…`)
    expect(lookSummary('照「琥珀」这种风格定画面长什么样。 琥珀色字。适合终端。')).toBe('琥珀色字。')
    expect(lookSummary('黑底，粒子。第二句')).toBe('黑底，粒子。')
    expect(lookSummary('照「琥珀」这种风格定画面长什么样：炭黑底。适合终端。')).toBe('炭黑底。')
  })
})
