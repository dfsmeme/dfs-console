import { describe, expect, it } from 'vitest'
import { DRAFT_KEEPS_OPEN, groupMenuModel, projectMenuModel } from './project-menu'

function actions<A extends string>(groups: { action: A }[][]) {
  return groups.map((group) => group.map((entry) => entry.action))
}

function reasons<A extends string>(groups: { action: A; disabled: string | null }[][]) {
  return Object.fromEntries(groups.flat().map((entry) => [entry.action, entry.disabled]))
}

describe('侧栏工程组头的菜单', () => {
  const facts = { expanded: true, pinnedOpen: false, archived: 0, archivesOpen: false }

  it('新建对话、进这个工程；展开或收起；复制项目路径；没有归档时不出归档那一项', () => {
    expect(actions(groupMenuModel(facts))).toEqual([['new-thread', 'enter'], ['collapse'], ['copy-path'], ['delete']])
    expect(actions(groupMenuModel({ ...facts, expanded: false }))[1]).toEqual(['expand'])
  })

  it('有归档时显示已归档的对话，已经显示着时是收起；组收着时总是显示', () => {
    expect(actions(groupMenuModel({ ...facts, archived: 2 }))[1]).toEqual(['collapse', 'show-archived'])
    expect(actions(groupMenuModel({ ...facts, archived: 2, archivesOpen: true }))[1]).toEqual([
      'collapse',
      'hide-archived',
    ])
    expect(actions(groupMenuModel({ ...facts, expanded: false, archived: 2, archivesOpen: true }))[1]).toEqual([
      'expand',
      'show-archived',
    ])
  })

  it('正在这个工程的新对话里时收起灰掉，写原因', () => {
    expect(reasons(groupMenuModel({ ...facts, pinnedOpen: true })).collapse).toBe(DRAFT_KEEPS_OPEN())
  })
})

describe('全部项目里一个项目的菜单', () => {
  it('打开、新标签页打开、新建对话；复制路径；移除、删除工程放在最后', () => {
    expect(actions(projectMenuModel({ problem: null }))).toEqual([
      ['open', 'open-tab', 'new-thread'],
      ['copy-path'],
      ['remove', 'delete'],
    ])
    expect(Object.values(reasons(projectMenuModel({ problem: null })))).toEqual([null, null, null, null, null, null])
  })

  it('有问题的工程打不开，三项灰掉写问题；复制路径和移除照常', () => {
    const disabled = reasons(projectMenuModel({ problem: '目录不在了：~/x' }))
    expect(disabled).toEqual({
      open: '无法打开：目录不在了：~/x',
      'open-tab': '无法打开：目录不在了：~/x',
      'new-thread': '无法打开：目录不在了：~/x',
      'copy-path': null,
      remove: null,
      delete: null,
    })
  })
})
