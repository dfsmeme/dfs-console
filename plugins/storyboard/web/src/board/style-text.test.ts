import type { StyleBrief, StyleLayer } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import type { StyleView } from '../../../shared/api'
import { styleDraftOf, stylesMatching } from './style-text'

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
      { kind: 'style', styleId: 'brand', brand: true, main: false },
      { kind: 'style', styleId: 'unknown', brand: null, main: false },
      { kind: 'notes', notes: ' 别闪 ' },
      { kind: 'style', styleId: 'main', brand: false, main: true },
    ]
    const styles = {
      brand: view('brand', { brand: true }),
      unknown: view('unknown', { brand: null, look: null, problem: '连不上' }),
      main: view('main', {}),
    }
    expect(styleDraftOf(layers, styles)).toBe('别闪\n\nmain 的长相')
    expect(styleDraftOf(layers.slice(0, 2), styles)).toBe('')
  })
})

describe('选主风格', () => {
  it('品牌风格不列，按名字和长相搜，几个词都要有', () => {
    const style = (name: string, look: string, brand = false) => ({ id: name, name, look, brand }) as StyleBrief
    const styles = [style('深底粒子', '底色 #07090F'), style('Paper', '米色纸底'), style('品牌规范', '蓝底', true)]
    const names = (query: string) => stylesMatching(styles, query).map(({ name }) => name)
    expect(names('')).toEqual(['深底粒子', 'Paper'])
    expect(names('paper 纸底')).toEqual(['Paper'])
    expect(names('蓝')).toEqual([])
  })
})
