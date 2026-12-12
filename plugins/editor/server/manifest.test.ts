import { readFileSync } from 'node:fs'
import { fillCommand, PluginManifest, pluginBase, windowKinds, windowOpensFile } from '@dfs/contracts'
import { normalizeBase } from '@dfs/plugin-server/routing'
import { describe, expect, it } from 'vitest'
import { mediaKindOfPath } from '../shared/media-files.ts'

const manifest = PluginManifest.parse(JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8')))

describe('清单', () => {
  it('符合共用约定的格式', () => {
    expect(manifest.id).toBe('editor')
    expect(manifest.scope).toBe('project')
  })

  it('启动命令把工程目录、端口、前缀交给 server/launch.ts（平时进 main.ts，只清理时进 delete-only.ts）', () => {
    const base = pluginBase('prj_01ARYZ6S41TSV4RRFFQ69G5FAV', manifest.id)
    const command = fillCommand(manifest.command, { repoDir: '/tmp/root/003 test', port: '41234', base })
    expect(command).toEqual([
      'tsx',
      'server/launch.ts',
      '--repo',
      '/tmp/root/003 test',
      '--port',
      '41234',
      '--base',
      base,
    ])
    expect(normalizeBase(base)).toBe(base)
  })

  it('健康检查走 /api/health', () => {
    expect(manifest.health).toBe('api/health')
  })

  it('给助手的工具挂在 /mcp', () => {
    expect(manifest.mcp).toBe('mcp')
  })

  it('查看文件声明了能开的工程文件：工程里任何位置的视频、音频、图片', () => {
    const viewer = windowKinds(manifest).find((window) => window.id === 'editor.viewer')
    expect(viewer?.key).toBe('file')
    expect(viewer?.files?.dirs).toBeUndefined()
    for (const path of [
      'video/public/example/clip.mp4',
      'video/assets/logo.png',
      'references/录屏/原始录屏.MOV',
      'remotion/public/sfx/room.wav',
    ])
      expect(windowOpensFile(viewer?.files ?? null, path)).toBe(true)
    for (const path of ['video/src/chapters/example.tsx', 'notes.md', '../outside.mp4', '/abs/clip.mp4'])
      expect(windowOpensFile(viewer?.files ?? null, path)).toBe(false)
  })

  it('查看文件能开的扩展名和剪辑认得出种类的一致', () => {
    const viewer = windowKinds(manifest).find((window) => window.id === 'editor.viewer')
    const extensions = viewer?.files?.extensions ?? []
    expect(extensions.length).toBeGreaterThan(0)
    for (const extension of extensions) expect(mediaKindOfPath(`a.${extension}`)).not.toBeNull()
    for (const extension of ['mp4', 'mov', 'wav', 'mp3', 'png', 'jpg', 'jpeg', 'svg'])
      expect(extensions).toContain(extension)
  })

  it('给助手的几段都挂在「在剪辑里改」这一步上；爬坡的细则是 skill『样片爬坡』', () => {
    expect(new Set(manifest.agentGuide.map((part) => part.stage))).toEqual(new Set(['edit']))
    expect(manifest.skills).toBe('skills')
    const skill = readFileSync(new URL('../skills/video-climb/SKILL.md', import.meta.url), 'utf8')
    expect(skill).toMatch(
      /^---\nname: video-climb\ndescription: \S[^\n]*\nmetadata:\n {2}title: 样片爬坡\n {2}summary: \S/,
    )
    expect(skill).toContain('## 在爬坡里改')
  })

  it('设置由工作台 PUT 到 /api/settings', () => {
    expect(manifest.settingsPath).toBe('api/settings')
    expect(manifest.settings.length).toBeGreaterThan(0)
  })
})
