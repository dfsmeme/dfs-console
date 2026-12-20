import { describe, expect, it } from 'vitest'
import {
  effectView,
  listAround,
  readViewState,
  shownParams,
  styleView,
  viewStateFromParams,
  writeViewState,
} from './view-state'

const FIRST = { page: 'list', show: 'styles', collection: null, query: '', item: null } as const

describe('地址里的状态', () => {
  it('写出来再读回来一样，工作台的参数留着', () => {
    const states = [
      FIRST,
      { ...FIRST, show: 'favorites', query: '深底' },
      { ...FIRST, collection: 'col_1', item: 'eff_1' },
      { page: 'new' },
      styleView('sty_1'),
      styleView('sty_1', 'usage', '案例/参考图 1.jpg'),
      styleView('sty_1', 'examples'),
      styleView('sty_1', 'materials', '案例/参考图 1.jpg'),
      styleView('sty_1', 'history', null, 7, 3),
    ] as const
    for (const state of states) {
      const search = writeViewState(state, '?theme=dark&style=old&new=1&file=x')
      expect(readViewState(search)).toEqual(state)
      expect(new URLSearchParams(search).get('theme')).toBe('dark')
    }
  })

  it('只给了文件就停在资料，认不出的分页回到用法', () => {
    expect(readViewState('?style=sty_1&file=a.md')).toEqual(styleView('sty_1', 'materials', 'a.md'))
    expect(readViewState('?style=sty_1&tab=blocks')).toEqual(styleView('sty_1'))
    expect(readViewState('?style=sty_1&tab=history&v=x&vs=-1')).toEqual(styleView('sty_1', 'history'))
  })

  it('工作台发来的参数认得出才跳', () => {
    const current = styleView('sty_1')
    expect(viewStateFromParams({ style: 'sty_2' }, current)).toEqual(styleView('sty_2'))
    expect(viewStateFromParams({ style: 'sty_2', file: 'a.md' }, current)).toEqual(
      styleView('sty_2', 'materials', 'a.md'),
    )
    expect(viewStateFromParams({ tab: 'blocks' }, current)).toBe(current)
  })

  it('以前效果库的地址落到全部效果，单条的地址照旧进那一页', () => {
    expect(readViewState('?lib=effects')).toEqual({ ...FIRST, show: 'effects' })
    expect(readViewState('?lib=effects&effect=eff_1')).toEqual(effectView('eff_1'))
    expect(viewStateFromParams({ lib: 'effects' }, styleView('sty_1'))).toEqual({ ...FIRST, show: 'effects' })
  })

  it('工作台地址里只记看的是什么，默认的不写', () => {
    expect(shownParams(FIRST)).toEqual({})
    expect(shownParams({ ...FIRST, show: 'unused', query: ' 深底 ' })).toEqual({ show: 'unused', q: '深底' })
  })

  it('直接从一条的地址进来，返回时选中这一条', () => {
    expect(listAround(styleView('sty_1'))).toEqual({ ...FIRST, item: 'sty_1' })
    expect(listAround(effectView('eff_1'))).toEqual({ ...FIRST, show: 'effects', item: 'eff_1' })
  })
})
