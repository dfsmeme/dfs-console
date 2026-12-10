import { PluginManifest } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import { panelWindows, viewLinkInstructions } from './link-instructions.ts'

const command = ['tsx', 'server/main.ts', '--repo', '{repoDir}', '--port', '{port}', '--base', '{base}']
const editor = PluginManifest.parse({
  id: 'editor',
  name: '剪辑',
  scope: 'project',
  command,
  health: 'api/health',
  windows: [
    {
      id: 'viewer',
      name: '查看文件',
      view: 'viewer',
      key: 'file',
      files: { extensions: ['mp4', 'wav'], dirs: ['remotion/public/', 'resources/'] },
    },
  ],
})
const assets = PluginManifest.parse({
  id: 'assets',
  name: '素材',
  scope: 'global',
  sidebar: 'page',
  command: ['tsx', 'server/main.ts', '--port', '{port}', '--base', '{base}'],
  health: 'api/health',
})
const hidden = PluginManifest.parse({ ...assets, id: 'intel', name: '情报', panel: false })

describe('告诉助手视图链接怎么写', () => {
  it('能在工作面板里开的窗口按清单列出，不能开的不列', () => {
    expect(panelWindows([editor, assets, hidden]).map((window) => window.id)).toEqual([
      'editor',
      'editor.viewer',
      'assets',
    ])
  })

  it('写明这个对话的地址、tab/key/view 的写法、每种窗口和一个能直接点的例子', () => {
    const text = viewLinkInstructions('thr_1', panelWindows([editor, assets]))
    expect(text).toContain('这个对话是 /t/thr_1')
    expect(text).toContain('?tab=<窗口>')
    expect(text).toContain('&key=<键值>')
    expect(text).toContain('&view=<参数>')
    expect(text).toContain('- editor：剪辑')
    expect(text).toContain(
      '- editor.viewer：查看文件，key 是相对工程根的文件路径，能开remotion/public/、resources/ 下的 mp4、wav',
    )
    expect(text).toContain('- assets：素材')
    expect(text).toContain('[clip.mp4](/t/thr_1?tab=editor.viewer&key=remotion%2Fpublic%2Fexample%2Fclip.mp4)')
    expect(text).toContain('link 是现成的工作台地址')
  })

  it('没有插件时照样写对话的地址，不写例子', () => {
    const text = viewLinkInstructions('thr_2', [])
    expect(text).toContain('这个对话是 /t/thr_2')
    expect(text).not.toContain('例：')
  })
})
