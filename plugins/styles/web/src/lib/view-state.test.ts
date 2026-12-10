import { describe, expect, it } from 'vitest'
import { readViewState, styleView, viewStateFromParams, writeViewState } from './view-state'

describe('地址里的状态', () => {
  it('写出来再读回来一样，工作台的参数留着', () => {
    const states = [
      { page: 'wall' },
      { page: 'new' },
      styleView('sty_1'),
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
})
