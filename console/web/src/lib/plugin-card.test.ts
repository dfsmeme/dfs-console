import { VIEW_SIZE_CHANGED } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import type { PluginStatus, PluginWindowStatus } from '../../../shared/api'
import { cardHeight, cardSrc, cardWindow } from './plugin-card'

function windowOf(id: string, key: string | null = null): PluginWindowStatus {
  return { id, name: id, icon: null, viewUrl: `/plugins/${id}/`, key, newTab: false, files: null }
}

function statusOf(scope: PluginStatus['scope'], windows: PluginWindowStatus[]): PluginStatus {
  return {
    projectId: scope === 'global' ? null : 'prj_1',
    pluginId: 'styles',
    name: '风格',
    description: null,
    icon: null,
    scope,
    sidebar: null,
    panel: true,
    state: 'running',
    base: '/plugins/styles/',
    viewUrl: '/plugins/styles/',
    windows,
    reason: null,
    logTail: [],
  }
}

describe('插件卡片的地址', () => {
  it('全局插件带上工程、归属和 card，窗口键拼上键值', () => {
    const status = statusOf('global', [windowOf('styles'), windowOf('styles.style', 'style')])
    const window = cardWindow(status, { window: 'styles.style' })
    expect(cardSrc(status, window, { key: 'sty_1', params: { proposals: 'b1' } }, 'thr_1', 'prj_1')).toBe(
      '/plugins/styles.style/?proposals=b1&card=1&style=sty_1&project=prj_1&owner=thr_1',
    )
  })

  it('项目插件不带工程，窗口不在清单里时用插件的主视图', () => {
    const status = statusOf('project', [windowOf('styles')])
    expect(cardWindow(status, { window: 'styles.gone' })).toBeNull()
    expect(cardSrc(status, null, { key: null, params: {} }, 'thr_1', 'prj_1')).toBe(
      '/plugins/styles/?card=1&owner=thr_1',
    )
  })
})

describe('插件卡片的高度', () => {
  it('收视图报的高度，别的消息不收', () => {
    expect(cardHeight({ method: VIEW_SIZE_CHANGED, params: { height: 120.4 } })).toBe(121)
    expect(cardHeight({ method: VIEW_SIZE_CHANGED, params: { height: -1 } })).toBeNull()
    expect(cardHeight({ method: 'ui/notifications/other', params: {} })).toBeNull()
  })
})
