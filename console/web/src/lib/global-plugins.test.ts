import { describe, expect, it } from 'vitest'
import type { PluginStatus } from '../../../shared/api'
import { mergePluginStatus } from './global-plugins'

const assets: PluginStatus = {
  projectId: null,
  pluginId: 'assets',
  name: '素材',
  description: null,
  icon: null,
  scope: 'global',
  sidebar: 'page',
  panel: true,
  state: 'stopped',
  base: '/plugins/assets/',
  viewUrl: '/plugins/assets/',
  windows: [
    { id: 'assets', name: '素材', icon: null, viewUrl: '/plugins/assets/', key: null, newTab: true, files: null },
  ],
  reason: null,
  logTail: [],
}

describe('全局插件的状态', () => {
  it('只收全局插件的变化', () => {
    const running = { ...assets, state: 'running' as const }
    expect(mergePluginStatus([assets], running)).toEqual([running])
    expect(mergePluginStatus([assets], { ...running, projectId: 'prj_1', scope: 'project' })).toEqual([assets])
    expect(mergePluginStatus(null, running)).toBeNull()
  })
})
