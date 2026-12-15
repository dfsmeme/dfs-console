import type { MainStyleState } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import { mainFirst, markIn } from './project-marks'
import type { ShelfItem, ShelfSection } from './shelf'

const state = (patch: Partial<MainStyleState> = {}): MainStyleState => ({
  version: 3,
  main: 'sty_b',
  noMain: false,
  freedom: 'balanced',
  brandIds: ['sty_c'],
  inheritedFrom: null,
  panels: 0,
  readOnly: null,
  ...patch,
})

const item = (id: string, type: ShelfItem['type'] = 'style') => ({ id, type }) as ShelfItem
const section = (ids: string[]): ShelfSection => ({
  type: 'style',
  titled: false,
  drafts: [],
  items: ids.map((id) => item(id)),
})

describe('从库选用的项目风格标记', () => {
  it('主风格标项目风格，挂着的品牌风格标已加入，效果和别的不标', () => {
    expect(markIn(state(), item('sty_b'))).toBe('main')
    expect(markIn(state(), item('sty_c'))).toBe('added')
    expect(markIn(state(), item('sty_a'))).toBeNull()
    expect(markIn(state(), item('sty_b', 'effect'))).toBeNull()
    expect(markIn(null, item('sty_b'))).toBeNull()
  })

  it('写了不用主风格时没有项目风格', () => {
    expect(markIn(state({ noMain: true, main: null }), item('sty_b'))).toBeNull()
  })

  it('主风格排到它那一段的第一个，别的先后不变', () => {
    const [styles] = mainFirst([section(['sty_a', 'sty_b', 'sty_c'])], 'sty_b')
    expect(styles?.items.map(({ id }) => id)).toEqual(['sty_b', 'sty_a', 'sty_c'])
    const same = [section(['sty_a', 'sty_c'])]
    expect(mainFirst(same, 'sty_b')).toEqual(same)
    expect(mainFirst(same, null)).toBe(same)
  })
})
