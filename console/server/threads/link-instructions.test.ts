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

  it('写明这个会话的地址、tab/key/view 的写法、每种窗口和一个能直接点的例子；长扩展名列表缩略', () => {
    const text = viewLinkInstructions('thr_1', panelWindows([editor, assets]))
    expect(text).toContain('当前对话是 /t/thr_1')
    expect(text).toContain('?tab=<窗口>')
    expect(text).toContain('&key=<键值>')
    expect(text).toContain('&view=<查询串>')
    expect(text).toContain('- editor（剪辑）')
    expect(text).toContain(
      '- editor.viewer（查看文件）：key 为相对工程根路径，支持 remotion/public/、resources/ 下的 mp4、wav',
    )
    expect(text).toContain('- assets（素材）')
    expect(text).toContain('[clip.mp4](/t/thr_1?tab=editor.viewer&key=remotion%2Fpublic%2Fexample%2Fclip.mp4)')
    expect(text).toContain('工具返回的 link 是现成地址')

    const manyExt = PluginManifest.parse({
      ...editor,
      windows: [
        {
          id: 'viewer',
          name: '查看文件',
          view: 'viewer',
          key: 'file',
          files: { extensions: ['mp4', 'm4v', 'mov', 'webm', 'mkv', 'avi', 'wav', 'mp3', 'png'] },
        },
      ],
    })
    const short = viewLinkInstructions('thr_1', panelWindows([manyExt]))
    expect(short).toContain('mp4、m4v、mov、webm、mkv、avi 等 9 种')
    expect(short).not.toContain('png')
  })

  it('文件示例的链接文字和地址都用清单支持的第一种扩展名', () => {
    const audio = PluginManifest.parse({
      ...editor,
      windows: [{ id: 'audio', name: '声音', view: 'audio', key: 'file', files: { extensions: ['wav'] } }],
    })
    for (const language of ['zh', 'en'] as const) {
      const prompt = viewLinkInstructions('thr_1', panelWindows([audio]), language)
      expect(prompt).toContain('[clip.wav](/t/thr_1?tab=editor.audio&key=example%2Fclip.wav)')
      expect(prompt).not.toContain('mp4')
    }
  })

  it('没有插件时照样写会话的地址，不写例子', () => {
    const text = viewLinkInstructions('thr_2', [])
    expect(text).toContain('当前对话是 /t/thr_2')
    expect(text).not.toContain('例：')
  })
})
