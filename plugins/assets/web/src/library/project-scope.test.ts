import { describe, expect, it } from 'vitest'
import type { ViewState } from '@/lib/view-state'
import {
  ALL_PROJECTS,
  projectScopeChange,
  projectScopeOptions,
  projectScopeSelected,
  projectScopeValue,
  THIS_PROJECT,
} from './project-scope'

const A = 'prj_a'
const B = 'prj_b'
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
  libraryTotal: 30,
  projects: [
    { id: A, name: '评审八 临时片', dir: '901_r8_temp', count: 12 },
    { id: B, name: '004', dir: null, count: 3 },
    { id: 'prj_c', name: '005', dir: null, count: 0 },
  ],
  currentProject: { id: A, name: '评审八 临时片', dir: '901_r8_temp' },
  projectNamesKnown: true,
}

describe('按项目筛：有没有当前项目都是同一个下拉', () => {
  it('有当前项目时第一项是"这个项目"、默认选它，下面不再重复列它；没素材的项目不列', () => {
    const state = { ...base, project: A, scope: 'project' as const }
    const options = projectScopeOptions(list, state)
    expect(options.head).toEqual([
      {
        value: THIS_PROJECT,
        label: '这个项目',
        detail: '评审八 临时片',
        named: true,
        hint: '这个项目：评审八 临时片 · 901_r8_temp',
        count: 12,
      },
      { value: ALL_PROJECTS, label: '所有项目', detail: null, named: false, hint: '所有项目', count: 30 },
    ])
    expect(options.others.map((option) => option.label)).toEqual(['004'])
    expect(projectScopeValue(state)).toBe(THIS_PROJECT)
  })

  it('没有当前项目时没有"这个项目"，默认"所有项目"', () => {
    const options = projectScopeOptions({ ...list, currentProject: null }, base)
    expect(options.head.map((option) => option.value)).toEqual([ALL_PROJECTS])
    expect(options.others.map((option) => option.label)).toEqual(['评审八 临时片', '004'])
    expect(options.others.map((option) => option.hint)).toEqual(['评审八 临时片 · 901_r8_temp', '004'])
    expect(projectScopeValue(base)).toBe(ALL_PROJECTS)
    expect(projectScopeValue({ ...base, filterProject: B })).toBe(B)
  })

  it('选"所有项目"、某个项目、回到"这个项目"', () => {
    const state = { ...base, project: A, scope: 'project' as const }
    expect(projectScopeChange(ALL_PROJECTS, state)).toEqual({ scope: 'all', filterProject: null })
    expect(projectScopeChange(B, state)).toEqual({ scope: 'all', filterProject: B })
    expect(projectScopeChange(THIS_PROJECT, { ...state, scope: 'all', filterProject: B })).toEqual({
      scope: 'project',
      filterProject: null,
    })
    expect(projectScopeChange(A, { ...state, scope: 'all' })).toEqual({ scope: 'project', filterProject: null })
    expect(projectScopeChange(THIS_PROJECT, base)).toBeNull()
  })

  it('列表还没读到、筛的项目已经没有素材时照样有字', () => {
    const options = projectScopeOptions(null, { ...base, project: A, scope: 'project' })
    expect(options.head[0]).toEqual({
      value: THIS_PROJECT,
      label: '这个项目',
      detail: null,
      named: false,
      hint: '这个项目',
      count: null,
    })
    const unnamed = { ...list, currentProject: { id: A, name: null, dir: null } }
    expect(projectScopeOptions(unnamed, { ...base, project: A, scope: 'project' }).head[0]).toMatchObject({
      label: '这个项目',
      detail: null,
      hint: '这个项目',
      count: 12,
    })
    const emptied = { ...base, filterProject: 'prj_c' }
    expect(projectScopeSelected(projectScopeOptions(list, emptied), 'prj_c').label).toBe('005')
    expect(projectScopeSelected(projectScopeOptions(null, { ...base, filterProject: 'prj_c' }), 'prj_c')).toMatchObject(
      {
        label: '某个项目',
        hint: '某个项目',
        count: null,
      },
    )
  })

  it('按项目里没有名字的项目不写 ID：已移除的写"已移除的项目"，项目列表读不出来写"某个项目"', () => {
    const gone = 'prj_gone'
    const withGone = { ...list, projects: [...list.projects, { id: gone, name: null, dir: null, count: 2 }] }
    const removed = projectScopeOptions(withGone, base).others.find((option) => option.value === gone)
    expect(removed).toMatchObject({ label: '已移除的项目', hint: '已移除的项目', count: 2 })
    const unknown = projectScopeOptions({ ...withGone, projectNamesKnown: false }, base).others
    expect(unknown.find((option) => option.value === gone)).toMatchObject({ label: '某个项目', hint: '项目名读取失败' })
    expect(unknown.find((option) => option.value === B)).toMatchObject({ label: '004', hint: '004' })
    const selected = projectScopeSelected(projectScopeOptions(withGone, { ...base, filterProject: gone }), gone)
    expect(selected.label).toBe('已移除的项目')
    expect(
      [...unknown, ...projectScopeOptions(withGone, base).others].some((option) => option.label.startsWith('prj_')),
    ).toBe(false)
  })
})
