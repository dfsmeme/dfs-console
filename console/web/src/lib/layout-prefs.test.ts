import { describe, expect, it } from 'vitest'
import {
  CHAT_MIN_WIDTH,
  clampPanelWidth,
  PANEL_DEFAULT_SHARE,
  PANEL_MIN_WIDTH,
  panelWidth,
  parseBooleanPref,
  parseOptionalBooleanPref,
  parseShare,
  shareOf,
  sidebarCollapsed,
  sidebarCrowded,
  workspaceSpace,
} from './layout-prefs'

describe('工作面板的宽度', () => {
  it('基准宽度保留项目栏和会话的空间', () => {
    for (const [width, space, panel] of [
      [1440, 1140, 809],
      [1093, 843, 591],
      [2560, 2260, 1820],
    ] as const) {
      expect(workspaceSpace(width, false)).toBe(space)
      expect(panelWidth(PANEL_DEFAULT_SHARE, space)).toBe(panel)
    }
  })

  it('默认占会话和工作面板合起来的 71%', () => {
    expect(PANEL_DEFAULT_SHARE).toBe(0.71)
    expect(panelWidth(PANEL_DEFAULT_SHARE, 1200)).toBe(852)
  })

  it('会话最窄 252：工作面板拖宽到会话剩 252 为止', () => {
    expect(clampPanelWidth(2000, 1200)).toBe(1200 - CHAT_MIN_WIDTH)
    expect(panelWidth(0.95, 1200)).toBe(1200 - CHAT_MIN_WIDTH)
  })

  it('工作面板最窄 480，剪辑要能用', () => {
    expect(clampPanelWidth(100, 1200)).toBe(PANEL_MIN_WIDTH)
    expect(panelWidth(0.1, 1200)).toBe(PANEL_MIN_WIDTH)
  })

  it('两边的最窄放不下时先保会话，工作面板拿剩下的', () => {
    expect(clampPanelWidth(600, 712)).toBe(712 - CHAT_MIN_WIDTH)
    expect(panelWidth(PANEL_DEFAULT_SHARE, 712)).toBe(712 - CHAT_MIN_WIDTH)
    expect(clampPanelWidth(600, 300)).toBe(48)
  })

  it('记下的是比例：拖到的宽度换成占比，换回来是同样的宽度', () => {
    expect(shareOf(600, 1200)).toBe(0.5)
    expect(panelWidth(shareOf(600, 1200), 1200)).toBe(600)
    expect(shareOf(2000, 1200)).toBe(0.79)
    expect(shareOf(500, 0)).toBe(PANEL_DEFAULT_SHARE)
  })

  it('读不出来的比例用默认的', () => {
    expect(parseShare('0.45')).toBe(0.45)
    expect(parseShare(null)).toBe(PANEL_DEFAULT_SHARE)
    expect(parseShare('abc')).toBe(PANEL_DEFAULT_SHARE)
    expect(parseShare('1.5')).toBe(PANEL_DEFAULT_SHARE)
    expect(parseShare('0')).toBe(PANEL_DEFAULT_SHARE)
  })
})

describe('存在本机的值', () => {
  it('开关只认 1 和 0', () => {
    expect(parseBooleanPref('1', false)).toBe(true)
    expect(parseBooleanPref('0', true)).toBe(false)
    expect(parseBooleanPref(null, true)).toBe(true)
    expect(parseBooleanPref('yes', false)).toBe(false)
  })

  it('侧栏收起没选过时是 null，选过的照选的', () => {
    expect(parseOptionalBooleanPref(null)).toBeNull()
    expect(parseOptionalBooleanPref('maybe')).toBeNull()
    expect(parseOptionalBooleanPref('1')).toBe(true)
    expect(parseOptionalBooleanPref('0')).toBe(false)
  })
})

describe('workspaceSpace', () => {
  it('窗口宽度去掉侧栏，侧栏收起时多出来', () => {
    expect(workspaceSpace(1440, false)).toBe(1440 - 300)
    expect(workspaceSpace(1440, true)).toBe(1440 - 60)
  })
})

describe('sidebarCrowded', () => {
  it('侧栏展开时放不下会话 252 加工作面板 480（窗口窄于 982）就让侧栏收起', () => {
    expect(sidebarCrowded(1440)).toBe(false)
    expect(sidebarCrowded(982)).toBe(false)
    expect(sidebarCrowded(981)).toBe(true)
    expect(sidebarCrowded(1093)).toBe(false)
  })
})

describe('sidebarCollapsed', () => {
  it('地方够时照负责人记下的，没记过就展开', () => {
    expect(sidebarCollapsed(null, false, false)).toBe(false)
    expect(sidebarCollapsed(true, false, false)).toBe(true)
    expect(sidebarCollapsed(false, false, false)).toBe(false)
  })

  it('会挤到会话和工作面板时一律收起，记下的是展开也一样；这时点展开只临时展开', () => {
    expect(sidebarCollapsed(false, true, false)).toBe(true)
    expect(sidebarCollapsed(null, true, false)).toBe(true)
    expect(sidebarCollapsed(true, true, true)).toBe(false)
  })
})
