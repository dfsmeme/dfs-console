import { describe, expect, it } from 'vitest'
import { addressOf } from './bridge'
import { pageUrl, wantedOf, workbenchPath } from './views'

const ORIGIN = 'https://panel.example'

describe('Codex 面板里的插件页', () => {
  it('没选项目时全局插件用整页，选了项目就带上项目', () => {
    expect(pageUrl('assets', null)).toBe('/plugins/assets/')
    expect(pageUrl('styles', 'prj_a', { style: 'sty_1' })).toBe(
      '/plugins/styles/?style=sty_1&project=prj_a&owner=codex-panel',
    )
    expect(pageUrl('storyboard', 'prj_a')).toMatch(/^\/projects\/prj_a\/plugins\/storyboard\/\?/)
  })

  it('页面里的请求只认本页面下的插件地址', () => {
    const at = (path: string) => addressOf(new URL(path, ORIGIN), ORIGIN)
    expect(at('/plugins/assets/api/assets?q=1')).toEqual({ project: null, plugin: 'assets', path: 'api/assets?q=1' })
    expect(at('/projects/prj_a/plugins/shotlist/api/shotlist')).toEqual({
      project: 'prj_a',
      plugin: 'shotlist',
      path: 'api/shotlist',
    })
    expect(at('/plugins/editor/api/x')).toBeNull()
    expect(at('/api/settings')).toBeNull()
    expect(at('https://elsewhere.example/plugins/assets/api/assets')).toBeNull()
  })

  it('插件互相打开时换到面板里对应的内容，面板没有的不打开', () => {
    expect(wantedOf({ plugin: 'styles', params: { style: 'sty_1' } })).toEqual({
      view: 'styles',
      project: null,
      params: { style: 'sty_1' },
    })
    expect(wantedOf({ plugin: 'editor', window: 'renders' })).toMatchObject({ view: 'renders' })
    expect(wantedOf({ plugin: 'editor' })).toMatchObject({ view: 'timeline' })
    expect(wantedOf({ plugin: 'editor', window: 'viewer' })).toBeNull()
    expect(wantedOf({ plugin: 'other' })).toBeNull()
  })

  it('完整工作台打开同一处', () => {
    expect(workbenchPath('prj_a', 'topics')).toBe('/p/prj_a')
    expect(workbenchPath(null, 'topics')).toBe('/g/topics')
    expect(workbenchPath(null, 'timeline')).toBe('/')
  })
})
