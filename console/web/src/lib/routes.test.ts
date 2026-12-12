import { describe, expect, it } from 'vitest'
import {
  conversationPath,
  draftPath,
  filesPath,
  isConversationRoute,
  pagePath,
  panelSearch,
  panelUrl,
  parseRoute,
  pathOf,
  projectEntry,
  projectPath,
  searchOf,
  threadPath,
  withSearch,
} from './routes'

describe('parseRoute', () => {
  it('根地址是全部项目', () => {
    expect(parseRoute('/')).toEqual({ kind: 'projects' })
  })

  it('对话和新对话', () => {
    expect(parseRoute('/t/thr_1')).toEqual({ kind: 'thread', threadId: 'thr_1' })
    expect(parseRoute('/t/thr_1/')).toEqual({ kind: 'thread', threadId: 'thr_1' })
    expect(parseRoute('/new/prj%3A1')).toEqual({ kind: 'draft', projectId: 'prj:1' })
    expect(isConversationRoute(parseRoute('/t/thr_1'))).toBe(true)
    expect(isConversationRoute(parseRoute('/new/prj_1'))).toBe(true)
    expect(isConversationRoute(parseRoute('/g/assets'))).toBe(false)
  })

  it('进工程：带着对话就是这个对话，没带就等对话列表定', () => {
    expect(parseRoute('/p/prj_1')).toEqual({ kind: 'project', projectId: 'prj_1', threadId: null })
    expect(parseRoute('/p/prj_1/', '?t=thr_1&tab=editor')).toEqual({
      kind: 'project',
      projectId: 'prj_1',
      threadId: 'thr_1',
    })
  })

  it('旧地址 /p/<项目>/<插件> 转成进工程的地址，留着对话和给视图的参数', () => {
    expect(parseRoute('/p/prj_1/editor')).toEqual({ kind: 'redirect', to: '/p/prj_1?tab=editor' })
    expect(parseRoute('/p/prj_1/assets', '?t=thr_1&view=asset%3Dast_1')).toEqual({
      kind: 'redirect',
      to: '/p/prj_1?tab=assets&view=asset%3Dast_1',
    })
  })

  it('整页打开的插件', () => {
    expect(parseRoute('/g/assets')).toEqual({ kind: 'page', pluginId: 'assets' })
    expect(parseRoute('/g/assets/')).toEqual({ kind: 'page', pluginId: 'assets' })
    expect(parseRoute('/g/assets/x')).toEqual({ kind: 'notFound' })
    expect(parseRoute('/g/%E0%A4%A')).toEqual({ kind: 'notFound' })
  })

  it('设置和原来的设备页', () => {
    expect(parseRoute('/settings')).toEqual({ kind: 'settings' })
    expect(parseRoute('/settings/providers/claude')).toEqual({ kind: 'settings' })
    expect(parseRoute('/devices')).toEqual({ kind: 'redirect', to: '/settings/devices' })
  })

  it('别的地址没有页面', () => {
    expect(parseRoute('/p')).toEqual({ kind: 'notFound' })
    expect(parseRoute('/p/a/b/c')).toEqual({ kind: 'notFound' })
    expect(parseRoute('/p/%E0%A4%A/editor')).toEqual({ kind: 'notFound' })
    expect(parseRoute('/t/%E0%A4%A')).toEqual({ kind: 'notFound' })
    expect(parseRoute('/t/a/b')).toEqual({ kind: 'notFound' })
    expect(parseRoute('/settingsx')).toEqual({ kind: 'notFound' })
  })
})

describe('地址', () => {
  it('编码 ID', () => {
    expect(threadPath('thr:1')).toBe('/t/thr%3A1')
    expect(draftPath('prj:1')).toBe('/new/prj%3A1')
    expect(projectPath('prj:1')).toBe('/p/prj%3A1')
    expect(conversationPath('prj_1', null)).toBe('/new/prj_1')
    expect(conversationPath('prj_1', 'thr_1')).toBe('/t/thr_1')
  })

  it('标签和给视图的参数排在别的参数后面，去掉旧的对话参数', () => {
    expect(panelSearch('?view=a%3D1&theme=dark&tab=x&t=thr_1', {})).toBe('?theme=dark&tab=x&view=a%3D1')
    expect(panelUrl('/t/thr_1', '?tab=editor', { tab: 'assets', view: 'asset=ast_1' })).toBe(
      '/t/thr_1?tab=assets&view=asset%3Dast_1',
    )
    expect(panelUrl('/t/thr_1', '?tab=editor&view=file%3Da', { tab: 'assets', view: null })).toBe('/t/thr_1?tab=assets')
  })

  it('窗口键跟着标签：换了标签没给窗口键时去掉旧的', () => {
    expect(panelSearch('?tab=editor.viewer&key=a.mp4&view=u%3D1', {})).toBe('?tab=editor.viewer&key=a.mp4&view=u%3D1')
    expect(panelSearch('?tab=editor.viewer&key=a.mp4', { tab: 'editor' })).toBe('?tab=editor')
    expect(panelSearch('?tab=editor', { tab: 'editor.viewer', key: 'b.mp4' })).toBe('?tab=editor.viewer&key=b.mp4')
  })

  it('进工程：带的对话、最近的对话；没有对话时带着窗口才开新对话，标签和参数照带', () => {
    expect(projectEntry('prj_1', 'thr_9', 'thr_1', '?t=thr_9&tab=editor')).toBe('/t/thr_9?tab=editor')
    expect(projectEntry('prj_1', null, 'thr_1', '?theme=dark&tab=assets&view=asset%3D1')).toBe(
      '/t/thr_1?theme=dark&tab=assets&view=asset%3D1',
    )
    expect(projectEntry('prj_1', null, null, '?tab=storyboard')).toBe('/new/prj_1?tab=storyboard')
    expect(projectEntry('prj_1', null, null, '')).toBeNull()
    expect(projectEntry('prj_1', null, null, '?theme=dark')).toBeNull()
  })

  it('整页：带工程时告诉插件，带参数时拼上', () => {
    expect(pagePath('assets')).toBe('/g/assets')
    expect(pagePath('assets', 'prj_1')).toBe('/g/assets?project=prj_1')
    expect(pagePath('assets', null, 'asset=ast_1')).toBe('/g/assets?view=asset%3Dast_1')
  })

  it('拆开路径和查询串', () => {
    expect(searchOf('/t/thr_1?tab=x')).toBe('?tab=x')
    expect(searchOf('/t/thr_1')).toBe('')
    expect(pathOf('/t/thr_1?tab=x')).toBe('/t/thr_1')
  })
})

describe('withSearch', () => {
  it('改一项、留下别的', () => {
    expect(withSearch('/t/a', '?t=x&v=c%3AMain', { t: 'y' })).toBe('/t/a?t=y&v=c%3AMain')
  })

  it('去掉一项，没有剩下的就不带问号', () => {
    expect(withSearch('/t/a', '?v=1', { v: null })).toBe('/t/a')
    expect(withSearch('/t/a', '', { t: null })).toBe('/t/a')
  })
})

describe('文件整页', () => {
  it('/files 带不带工程都认', () => {
    expect(parseRoute('/files', '?project=prj_1')).toEqual({ kind: 'files', projectId: 'prj_1' })
    expect(parseRoute('/files/')).toEqual({ kind: 'files', projectId: null })
    expect(filesPath('prj_1')).toBe('/files?project=prj_1')
    expect(filesPath(null)).toBe('/files')
  })
})
