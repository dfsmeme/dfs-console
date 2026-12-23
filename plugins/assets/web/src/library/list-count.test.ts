import { describe, expect, it } from 'vitest'
import type { ViewState } from '@/lib/view-state'
import { listCountText, listEmpty } from './list-count'

const base: ViewState = {
  project: null,
  scope: 'all',
  filterProject: null,
  show: null,
  collection: null,
  kind: null,
  query: '',
  asset: null,
  segment: null,
}
const list = {
  total: 4,
  libraryTotal: 230,
  projects: [
    { id: 'prj_a', name: '003', dir: null, count: 12 },
    { id: 'prj_b', name: '004', dir: null, count: 3 },
  ],
}

describe('列表的数量', () => {
  it('没筛时写一共几个', () => {
    expect(listCountText({ ...list, total: 230 }, base)).toBe('共 230 个')
    expect(listCountText({ ...list, total: 12 }, { ...base, project: 'prj_a', scope: 'project' })).toBe('共 12 个')
  })

  it('筛过时写筛出几个、一共几个', () => {
    expect(listCountText(list, { ...base, kind: 'screen' })).toBe('筛出 4 个，共 230 个')
    expect(listCountText(list, { ...base, query: ' r01 ' })).toBe('筛出 4 个，共 230 个')
    expect(listCountText(list, { ...base, filterProject: 'prj_b' })).toBe('筛出 4 个，共 230 个')
  })

  it('进了文件夹，一共是这个文件夹的', () => {
    const inside = { ...base, source: 'src_a', folder: '工程/实拍' }
    const folders = [{ source: 'src_a', path: '工程/实拍', root: '', count: 4 }]
    expect(listCountText({ ...list, folders }, inside)).toBe('共 4 个')
    expect(listCountText({ ...list, total: 1, folders }, { ...inside, query: 'C0001' })).toBe('筛出 1 个，共 4 个')
  })

  it('在"这个项目"里筛时，一共是这个项目的', () => {
    expect(listCountText(list, { ...base, project: 'prj_a', scope: 'project', kind: 'audio' })).toBe(
      '筛出 4 个，共 12 个',
    )
    expect(listCountText(list, { ...base, project: 'prj_c', scope: 'project', query: 'x' })).toBe('筛出 4 个，共 0 个')
  })

  it('"这个项目"里留着的项目筛选不算', () => {
    expect(
      listCountText({ ...list, total: 12 }, { ...base, project: 'prj_a', scope: 'project', filterProject: 'prj_b' }),
    ).toBe('共 12 个')
  })
})

describe('列表空着时是哪种空', () => {
  const none = { assets: [] }
  const some = { assets: [{ id: 'ast_1' }] } as unknown as Parameters<typeof listEmpty>[0]

  it('有素材时不算空', () => {
    expect(listEmpty(some, { ...base, kind: 'screen' })).toBeNull()
  })

  it('没筛时是整块的空：素材库空，或者"这个项目"里还没有', () => {
    expect(listEmpty(none, base)).toBe('library')
    expect(listEmpty(none, { ...base, project: 'prj_a', scope: 'project' })).toBe('project')
    expect(listEmpty(none, { ...base, project: 'prj_a', scope: 'all' })).toBe('library')
  })

  it('按种类、名字、项目筛空了是局部的空', () => {
    expect(listEmpty(none, { ...base, kind: 'audio' })).toBe('filtered')
    expect(listEmpty(none, { ...base, query: 'x' })).toBe('filtered')
    expect(listEmpty(none, { ...base, filterProject: 'prj_b' })).toBe('filtered')
    expect(listEmpty(none, { ...base, project: 'prj_a', scope: 'project', query: 'x' })).toBe('filtered')
  })
})
