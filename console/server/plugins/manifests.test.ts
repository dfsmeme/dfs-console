import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ECHO_PLUGIN_DIR, tempDir, writeJson, writeText } from '../testing.ts'
import { loadPluginManifests } from './manifests.ts'

let dir: ReturnType<typeof tempDir>

beforeEach(() => {
  dir = tempDir()
})

afterEach(() => dir.remove())

const valid = {
  id: 'editor',
  name: '剪辑',
  scope: 'project',
  command: ['tsx', 'server/main.ts', '--repo', '{repoDir}', '--port', '{port}', '--base', '{base}'],
  health: 'api/health',
}

describe('loadPluginManifests', () => {
  it('从 plugins/*/manifest.json 找清单，插件目录作启动目录', () => {
    writeJson(join(dir.dir, 'editor', 'manifest.json'), valid)
    writeText(join(dir.dir, 'no-manifest', 'README.md'), '')
    const { plugins, problems } = loadPluginManifests([dir.dir])
    expect(problems).toEqual([])
    expect(plugins.map((p) => [p.manifest.id, p.dir])).toEqual([['editor', join(dir.dir, 'editor')]])
  })

  it('也接受插件目录和清单文件本身', () => {
    expect(loadPluginManifests([ECHO_PLUGIN_DIR]).plugins[0]?.manifest.id).toBe('echo')
    expect(loadPluginManifests([join(ECHO_PLUGIN_DIR, 'manifest.json')]).plugins[0]?.dir).toBe(
      ECHO_PLUGIN_DIR.replace(/\/$/, ''),
    )
  })

  it('格式不对、读不了、ID 重复的清单报问题，其余照常加载', () => {
    writeJson(join(dir.dir, 'a', 'manifest.json'), valid)
    writeJson(join(dir.dir, 'b', 'manifest.json'), valid)
    writeJson(join(dir.dir, 'c', 'manifest.json'), { ...valid, id: 'c', command: ['tsx'] })
    writeText(join(dir.dir, 'd', 'manifest.json'), '{')
    const { plugins, problems } = loadPluginManifests([dir.dir])
    expect(plugins.map((p) => p.manifest.id)).toEqual(['editor'])
    expect(problems.map((p) => p.file.slice(dir.dir.length + 1))).toEqual([
      'b/manifest.json',
      'c/manifest.json',
      'd/manifest.json',
    ])
    expect(problems[1].message).toContain('{port}')
  })

  it('插件 ID 不能用工作台自己的工具名', () => {
    writeJson(join(dir.dir, 'console', 'manifest.json'), { ...valid, id: 'console' })
    const { plugins, problems } = loadPluginManifests([dir.dir])
    expect(plugins).toEqual([])
    expect(problems[0]?.message).toBe('插件 ID console 是工作台自己用的，换一个')
  })

  it('只有设置写错的清单照常加载，带上设置的问题', () => {
    const file = join(dir.dir, 'editor', 'manifest.json')
    writeJson(file, { ...valid, settings: [{ name: 'x', label: 'x', input: { type: 'boolean' }, default: 1 }] })
    const { plugins, problems } = loadPluginManifests([dir.dir])
    expect(problems).toEqual([])
    expect(plugins[0]?.manifest.settings).toEqual([])
    expect(plugins[0]?.settingsProblem).toMatch(new RegExp(`^清单 ${file} 中的设置有误：settings\\.0\\.default`))
  })

  it('路径不存在时什么也不加载', () => {
    expect(loadPluginManifests([join(dir.dir, 'missing')])).toEqual({ plugins: [], problems: [] })
  })
})
