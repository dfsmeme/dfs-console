import { describe, expect, it } from 'vitest'
import {
  LAST_NEW_TAB,
  NEW_TAB_NO_WINDOW,
  NO_OTHER_TABS,
  NO_TABS_RIGHT,
  pageBlocker,
  tabMenuModel,
  WINDOW_NOT_READY,
  windowPagePath,
  windowPath,
} from './tab-menu'
import { closeOtherTabs, closeTabsRight, NEW_TAB, type PanelState } from './work-panel'

function actions<A extends string>(groups: { action: A }[][]) {
  return groups.map((group) => group.map((entry) => entry.action))
}

function reasons<A extends string>(groups: { action: A; disabled: string | null }[][]) {
  return Object.fromEntries(groups.flat().map((entry) => [entry.action, entry.disabled]))
}

describe('工作面板标签的菜单', () => {
  const state: PanelState = { tabs: ['editor', 'assets', 'editor.viewer|a.mp4'], active: 'assets' }
  const assets = { name: '素材', plugin: 'assets', key: 'assets', global: true, sidebar: 'page' }
  const editor = { name: '剪辑', plugin: 'editor', key: 'editor', global: false, sidebar: null }

  it('关掉、关掉其他、关掉右边；复制链接、整页打开', () => {
    expect(actions(tabMenuModel(state, 'assets', assets))).toEqual([
      ['close', 'close-others', 'close-right'],
      ['copy-link', 'open-page'],
    ])
    expect(Object.values(reasons(tabMenuModel(state, 'assets', assets)))).toEqual([null, null, null, null, null])
  })

  it('最右边的没有关掉右边；只有一个时没有关掉其他；只剩新标签页时关不掉', () => {
    expect(reasons(tabMenuModel(state, 'editor.viewer|a.mp4', null))['close-right']).toBe(NO_TABS_RIGHT())
    const single: PanelState = { tabs: [NEW_TAB], active: NEW_TAB }
    expect(reasons(tabMenuModel(single, NEW_TAB, null))).toEqual({
      close: LAST_NEW_TAB(),
      'close-others': NO_OTHER_TABS(),
      'close-right': NO_TABS_RIGHT(),
      'copy-link': NEW_TAB_NO_WINDOW(),
      'open-page': NEW_TAB_NO_WINDOW(),
    })
  })

  it('只有能整页打开的全局插件的主窗口能在新标签页整页打开', () => {
    expect(pageBlocker(assets, 'assets')).toBeNull()
    expect(pageBlocker(editor, 'editor')).toBe('剪辑不能整页打开，只能在工作面板中使用')
    expect(pageBlocker({ ...assets, sidebar: 'panel' }, 'assets')).toBe('素材不能整页打开，只能在工作面板中使用')
    expect(pageBlocker({ ...assets, name: '查看', key: 'assets.viewer' }, 'assets.viewer|x')).toBe(
      '查看不能整页打开，只能在工作面板中使用',
    )
    expect(pageBlocker(null, 'assets')).toBe(WINDOW_NOT_READY())
    expect(windowPagePath(assets, 'prj_1')).toBe('/g/assets?project=prj_1')
  })

  it('窗口的链接是这个对话带上标签和窗口键；新对话用新对话的地址', () => {
    expect(windowPath('prj_1', 'thr_1', 'editor.viewer|remotion/public/a.mp4')).toBe(
      '/t/thr_1?tab=editor.viewer&key=remotion%2Fpublic%2Fa.mp4',
    )
    expect(windowPath('prj_1', null, 'assets')).toBe('/new/prj_1?tab=assets')
  })

  it('关掉其他、关掉右边：当前的标签被关了就换到点的那个', () => {
    expect(closeOtherTabs(state, 'editor')).toEqual({ tabs: ['editor'], active: 'editor' })
    expect(closeTabsRight(state, 'editor')).toEqual({ tabs: ['editor'], active: 'editor' })
    expect(closeTabsRight(state, 'assets')).toEqual({ tabs: ['editor', 'assets'], active: 'assets' })
    expect(closeTabsRight(state, 'editor.viewer|a.mp4')).toBe(state)
    expect(closeOtherTabs(state, 'missing')).toBe(state)
  })

  it('关掉时一起去掉被关的标签的名字', () => {
    const labeled: PanelState = { ...state, labels: { 'editor.viewer|a.mp4': { title: 'a.mp4' } } }
    expect(closeOtherTabs(labeled, 'assets')).toEqual({ tabs: ['assets'], active: 'assets' })
  })
})
