import { describe, expect, it } from 'vitest'
import {
  asLibrary,
  listQuery,
  missingAssetLines,
  opensAsPage,
  panelParams,
  picksFromLibrary,
  readViewState,
  segmentOf,
  shownParams,
  writeViewState,
} from './view-state'

const A = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'
const B = 'prj_01BX5ZZKBKACTAV9WEVGEMMVRZ'

describe('地址里的筛选', () => {
  it('在项目里打开时默认只看这个项目', () => {
    const state = readViewState(`?project=${A}`)
    expect(state).toMatchObject({ project: A, scope: 'project', kind: null, query: '', asset: null })
    expect(listQuery(state)).toBe(`project=${A}&current=${A}`)
  })

  it('一键看全部，再按别的项目、种类筛，按名字搜', () => {
    const state = readViewState(`?project=${A}&scope=all&in=${B}&kind=screen&q=r01&asset=ast_1`)
    expect(state).toMatchObject({ scope: 'all', filterProject: B, kind: 'screen', query: 'r01', asset: 'ast_1' })
    expect(listQuery(state)).toBe(`project=${B}&kind=screen&q=r01&current=${A}`)
    expect(writeViewState(state, '?theme=dark')).toBe(
      `?theme=dark&project=${A}&scope=all&in=${B}&kind=screen&q=r01&asset=ast_1`,
    )
  })

  it('目录和项目、种类、搜索、收藏叠加，刷新不丢来源', () => {
    const state = readViewState(`?project=${A}&source=device&folder=实拍/A&show=favorites&kind=screen&q=r01`)
    expect(readViewState(writeViewState(state))).toEqual(state)
    expect(Object.fromEntries(new URLSearchParams(listQuery(state)))).toEqual({
      project: A,
      current: A,
      source: 'device',
      folder: '实拍/A',
      show: 'favorites',
      kind: 'screen',
      q: 'r01',
    })
  })

  it('排序不是默认的按添加时间从新到旧时带上 sort、order', () => {
    const state = readViewState('?kind=audio')
    expect(listQuery(state, { sort: 'added', order: 'desc' })).toBe('kind=audio')
    expect(listQuery(state, { sort: 'name', order: 'asc' })).toBe('kind=audio&sort=name&order=asc')
    expect(listQuery(state, { sort: 'added', order: 'asc' })).toBe('kind=audio&sort=added&order=asc')
  })

  it('不在项目里打开时看全部；不认识的种类不管', () => {
    const state = readViewState('?kind=music')
    expect(state).toMatchObject({ project: null, scope: 'all', kind: null })
    expect(listQuery(state)).toBe('')
    expect(writeViewState({ ...state, scope: 'project' })).toBe('')
  })
})

describe('整页打开时有页头，在会话的工作面板里打开时没有', () => {
  it('工作面板里的视图地址带归属（owner），整页的不带；单独打开也当整页', () => {
    expect(opensAsPage(true, '?project=prj_1&owner=thr_1')).toBe(false)
    expect(opensAsPage(true, '?project=prj_1')).toBe(true)
    expect(opensAsPage(true, '')).toBe(true)
    expect(opensAsPage(false, '?owner=thr_1')).toBe(true)
  })
})

describe('定位的素材不在', () => {
  it('写明找不到哪个 ID', () => {
    expect(missingAssetLines('ast_01NOPE')).toEqual(['ast_01NOPE 可能已删除'])
    expect(missingAssetLines(null)).toEqual(['可能已删除'])
  })
})

describe('播一段', () => {
  it('from、to 跟着 asset 来，只用一次，不留在地址里', () => {
    const state = readViewState('?asset=ast_1&from=239&to=260.5')
    expect(state.segment).toEqual({ start: 239, end: 260.5 })
    expect(writeViewState(state, '?asset=ast_1&from=239&to=260.5')).toBe('?asset=ast_1')
    expect(readViewState('?from=1&to=2').segment).toBeNull()
  })

  it('起止不对的不算一段', () => {
    expect(
      segmentOf(
        new Map([
          ['from', '5'],
          ['to', '3'],
        ]),
      ),
    ).toBeNull()
    expect(segmentOf(new Map([['from', '5']]))).toBeNull()
    expect(
      segmentOf(
        new Map([
          ['from', 'x'],
          ['to', '3'],
        ]),
      ),
    ).toBeNull()
  })
})

it('在工作面板里报的参数带范围，去整页的不带', () => {
  expect(panelParams(readViewState(`?project=${A}&q=r01`))).toEqual({ q: 'r01', scope: 'project' })
  expect(panelParams(readViewState(`?project=${A}&scope=all&in=${B}`))).toEqual({ in: B, scope: 'all' })
  expect(shownParams(readViewState(`?project=${A}`))).toEqual({})
})

describe('临时选用', () => {
  it('地址带 picking=1 时是临时选用，筛选变了也留着', () => {
    const search = `?project=${A}&scope=all&picking=1`
    expect(picksFromLibrary(search)).toBe(true)
    expect(picksFromLibrary(writeViewState({ ...readViewState(search), kind: 'screen' }, search))).toBe(true)
    expect(picksFromLibrary(`?project=${A}`)).toBe(false)
  })

  it('去整页时当前项目写成按这个项目筛选，别的照旧', () => {
    expect(shownParams(asLibrary(readViewState(`?project=${A}&q=r01`)))).toEqual({ in: A, q: 'r01' })
    expect(shownParams(asLibrary(readViewState(`?project=${A}&scope=all&in=${B}`)))).toEqual({ in: B })
    expect(shownParams(asLibrary(readViewState('?kind=screen')))).toEqual({ kind: 'screen' })
  })
})
