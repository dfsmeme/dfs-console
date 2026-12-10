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
  it('默认占对话和工作面板合起来的 60%', () => {
    expect(PANEL_DEFAULT_SHARE).toBe(0.6)
    expect(panelWidth(PANEL_DEFAULT_SHARE, 1200)).toBe(720)
  })

  it('对话最窄 360：工作面板拖宽到对话剩 360 为止', () => {
    expect(clampPanelWidth(2000, 1200)).toBe(1200 - CHAT_MIN_WIDTH)
    expect(panelWidth(0.95, 1200)).toBe(1200 - CHAT_MIN_WIDTH)
  })

  it('工作面板最窄 480，剪辑要能用', () => {
    expect(clampPanelWidth(100, 1200)).toBe(PANEL_MIN_WIDTH)
    expect(panelWidth(0.1, 1200)).toBe(PANEL_MIN_WIDTH)
  })

  it('两边的最窄放不下时先保对话，工作面板拿剩下的', () => {
    expect(clampPanelWidth(600, 712)).toBe(712 - CHAT_MIN_WIDTH)
    expect(panelWidth(PANEL_DEFAULT_SHARE, 712)).toBe(712 - CHAT_MIN_WIDTH)
    expect(clampPanelWidth(600, 300)).toBe(0)
  })

  it('记下的是比例：拖到的宽度换成占比，换回来是同样的宽度', () => {
    expect(shareOf(600, 1200)).toBe(0.5)
    expect(panelWidth(shareOf(600, 1200), 1200)).toBe(600)
    expect(shareOf(2000, 1200)).toBe(0.7)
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
    expect(workspaceSpace(1440, false)).toBe(1440 - 240)
    expect(workspaceSpace(1440, true)).toBe(1440 - 56)
  })
})

describe('sidebarCrowded', () => {
  it('侧栏展开时放不下对话 360 加工作面板 640（窗口窄于 1240）就让侧栏收起', () => {
    expect(sidebarCrowded(1440)).toBe(false)
    expect(sidebarCrowded(1240)).toBe(false)
    expect(sidebarCrowded(1239)).toBe(true)
    expect(sidebarCrowded(1024)).toBe(true)
  })
})

describe('sidebarCollapsed', () => {
  it('地方够时照负责人记下的，没记过就展开', () => {
    expect(sidebarCollapsed(null, false, false)).toBe(false)
    expect(sidebarCollapsed(true, false, false)).toBe(true)
    expect(sidebarCollapsed(false, false, false)).toBe(false)
  })

  it('会挤到对话和工作面板时一律收起，记下的是展开也一样；这时点展开只临时展开', () => {
    expect(sidebarCollapsed(false, true, false)).toBe(true)
    expect(sidebarCollapsed(null, true, false)).toBe(true)
    expect(sidebarCollapsed(true, true, true)).toBe(false)
  })
})
