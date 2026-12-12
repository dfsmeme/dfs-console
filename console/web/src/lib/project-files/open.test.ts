import { describe, expect, it } from 'vitest'
import { CONSOLE_MCP_NAME, type PluginStatus } from '../../../../shared/api'
import { filesOpenRequest, projectFileHref, projectFileOpenRequest } from './open'

const editor = {
  pluginId: 'editor',
  windows: [
    {
      id: 'editor.viewer',
      name: 'Viewer',
      icon: null,
      viewUrl: '',
      key: 'file',
      newTab: false,
      files: { extensions: ['mp4', 'png'], dirs: null },
    },
  ],
} as unknown as Pick<PluginStatus, 'pluginId' | 'windows'>

describe('统一的打开入口', () => {
  it('媒体交给清单里能开它的窗口，带种类图标', () => {
    const request = projectFileOpenRequest([editor], 'prj_1', { state: 'file', path: 'out/a.mp4' } as never)
    expect(request).toMatchObject({ plugin: 'editor', window: 'viewer', key: 'out/a.mp4', icon: 'file-play' })
  })

  it('没有能开的媒体当其他，在文件窗口里选中', () => {
    const request = projectFileOpenRequest([], 'prj_1', { state: 'file', path: 'out/a.mov' } as never)
    expect(request).toEqual(filesOpenRequest('prj_1', { path: 'out/a.mov' }))
  })

  it('文本开文本标签，目录开文件窗口并展开它', () => {
    expect(projectFileOpenRequest(null, 'prj_1', { state: 'file', path: 'docs/a b.md' } as never)).toMatchObject({
      plugin: CONSOLE_MCP_NAME,
      window: 'file',
      key: 'docs/a b.md',
      title: 'a b.md',
    })
    expect(projectFileOpenRequest(null, 'prj_1', { state: 'dir', path: 'out' } as never)).toMatchObject({
      plugin: CONSOLE_MCP_NAME,
      window: 'files',
      params: { dir: 'out' },
    })
  })

  it('不在、工程外的不能开', () => {
    expect(projectFileOpenRequest(null, 'prj_1', { state: 'missing', path: 'x' } as never)).toBeNull()
    expect(projectFileOpenRequest(null, 'prj_1', null)).toBeNull()
  })

  it('链接地址带窗口、键和参数', () => {
    expect(projectFileHref('prj_1', filesOpenRequest('prj_1', { dir: 'out' }))).toContain('tab=console.files')
    const text = projectFileOpenRequest(null, 'prj_1', { state: 'file', path: 'a.md' } as never)
    expect(text && projectFileHref('prj_1', text)).toContain('key=a.md')
  })
})
