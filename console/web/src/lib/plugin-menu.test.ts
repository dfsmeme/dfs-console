import { describe, expect, it } from 'vitest'
import { NO_PLUGIN_SETTINGS, pluginMenuModel } from './plugin-menu'

function actions<A extends string>(groups: { action: A }[][]) {
  return groups.map((group) => group.map((entry) => entry.action))
}

function reasons<A extends string>(groups: { action: A; disabled: string | null }[][]) {
  return Object.fromEntries(groups.flat().map((entry) => [entry.action, entry.disabled]))
}

describe('侧栏插件项的菜单', () => {
  it('打开、新标签页打开；复制链接；设置，没有设置分区时灰掉', () => {
    expect(actions(pluginMenuModel(true))).toEqual([['open', 'open-tab'], ['copy-link'], ['settings']])
    expect(reasons(pluginMenuModel(false)).settings).toBe(NO_PLUGIN_SETTINGS())
    expect(reasons(pluginMenuModel(null)).settings).toBeNull()
  })
})
