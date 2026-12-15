import { describe, expect, it } from 'vitest'
import { projectMenuModel } from './project-menu'

function actions<A extends string>(groups: { action: A }[][]) {
  return groups.map((group) => group.map((entry) => entry.action))
}

function reasons<A extends string>(groups: { action: A; disabled: string | null }[][]) {
  return Object.fromEntries(groups.flat().map((entry) => [entry.action, entry.disabled]))
}

describe('全部项目里一个项目的菜单', () => {
  it('打开、新标签页打开、新建会话、只看这个项目的会话；复制路径；移除、删除项目放在最后', () => {
    expect(actions(projectMenuModel({ problem: null }))).toEqual([
      ['open', 'open-tab', 'new-thread', 'only-project'],
      ['copy-path'],
      ['remove', 'delete'],
    ])
    expect(Object.values(reasons(projectMenuModel({ problem: null })))).toEqual([
      null,
      null,
      null,
      null,
      null,
      null,
      null,
    ])
  })

  it('有问题的项目打不开，三项灰掉写问题；复制路径和移除照常', () => {
    const disabled = reasons(projectMenuModel({ problem: '目录不在了：~/x' }))
    expect(disabled).toEqual({
      open: '无法打开：目录不在了：~/x',
      'open-tab': '无法打开：目录不在了：~/x',
      'new-thread': '无法打开：目录不在了：~/x',
      'only-project': null,
      'copy-path': null,
      remove: null,
      delete: null,
    })
  })
})
