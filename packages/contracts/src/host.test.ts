import { describe, expect, it } from 'vitest'
import {
  HostCard,
  HostEvent,
  HostProject,
  HostThread,
  hostPluginPath,
  hostThreadPath,
  parseHostPluginPath,
} from './host.ts'
import { newProjectId } from './ids.ts'

const PROJECT = newProjectId(0)

describe('插件之间的调用', () => {
  it('全局插件和项目插件的路径', () => {
    expect(hostPluginPath(null, 'assets', 'api/refs')).toBe('/host/plugins/assets/api/refs')
    expect(hostPluginPath('prj_1', 'editor', 'api/project-assets')).toBe(
      '/host/projects/prj_1/plugins/editor/api/project-assets',
    )
  })

  it('认出转给哪个插件、哪个项目和插件里的路径', () => {
    expect(parseHostPluginPath('/host/plugins/assets/api/assets/ast_1/content')).toEqual({
      projectId: null,
      pluginId: 'assets',
      path: 'api/assets/ast_1/content',
    })
    expect(parseHostPluginPath('/host/projects/prj_1/plugins/editor/api/project-assets')).toEqual({
      projectId: 'prj_1',
      pluginId: 'editor',
      path: 'api/project-assets',
    })
    expect(parseHostPluginPath('/host/plugins/assets')).toEqual({ projectId: null, pluginId: 'assets', path: '' })
    expect(parseHostPluginPath('/host/projects/p%20a/plugins/%65ditor/a%20b')).toEqual({
      projectId: 'p a',
      pluginId: 'editor',
      path: 'a%20b',
    })
    expect(parseHostPluginPath('/plugins/assets/')).toBeNull()
    expect(parseHostPluginPath('/host/projects')).toBeNull()
    expect(parseHostPluginPath('/host/plugins/%E0%A4%A')).toBeNull()
  })

  it('工作台给插件的事件', () => {
    const event = { type: 'project-removed', projectId: 'prj_01JBQ7Z8J3X6V2M4N5P6Q7R8S9' }
    expect(HostEvent.parse(event)).toEqual(event)
    expect(HostEvent.safeParse({ type: 'project-removed', projectId: 'x' }).success).toBe(false)
  })
})

describe('项目列表', () => {
  it('项目的名字和标题，标题可省', () => {
    expect(HostProject.parse({ id: PROJECT, name: '001_a' })).toEqual({
      id: PROJECT,
      name: '001_a',
      title: null,
      dir: null,
    })
  })
})

describe('插件往会话里放卡片、查会话', () => {
  it('卡片写会话和插件自己的窗口', () => {
    const body = { threadId: 'thr_1', card: { window: 'editor.climb', params: { climb: 'c1' }, title: '爬坡总结' } }
    expect(HostCard.parse(body)).toEqual(body)
    expect(HostCard.safeParse({ threadId: 'thr_1', card: { window: 'editor' } }).success).toBe(false)
  })

  it('一个会话的地址', () => {
    expect(hostThreadPath('thr_1')).toBe('/host/threads/thr_1')
  })

  it('查到的会话带助手是不是还在做：空闲、在做、在等负责人；带工作树，旧的工作台没给时是 null', () => {
    const thread = { id: 'thr_1', projectId: 'prj_1', title: '整理风格', parentId: 'thr_0', state: 'idle' }
    expect(HostThread.parse(thread)).toEqual({ ...thread, worktree: null })
    expect(HostThread.parse({ ...thread, worktree: '/w/climb-1' }).worktree).toBe('/w/climb-1')
    expect(HostThread.safeParse({ ...thread, state: 'stopped' }).success).toBe(false)
  })
})
