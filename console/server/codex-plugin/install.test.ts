import { chmodSync, existsSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { codexPluginDir, openCodexSession } from '@dfs/contracts/codex-plugin'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { tempDir, writeText } from '../testing.ts'
import { codexPrograms } from './find-codex.ts'
import {
  type Codex,
  installPlugin,
  MARKETPLACE,
  openCodex,
  PLUGIN,
  pluginPackage,
  type RunCodex,
  readRegistration,
  removePlugin,
} from './install.ts'
import { pluginStatus } from './status.ts'

const SELECTOR = `${PLUGIN}@${MARKETPLACE}`
let data: ReturnType<typeof tempDir>
beforeEach(() => {
  data = tempDir()
})
afterEach(() => data.remove())

function fakeCodex() {
  const state = {
    source: null as string | null,
    plugin: null as { version: string; enabled: boolean } | null,
    ran: [] as string[],
    fail: '' as string,
  }
  const run: RunCodex = async (args) => {
    const line = args.join(' ')
    state.ran.push(line)
    if (state.fail && line.startsWith(state.fail)) throw new Error('磁盘已满')
    if (line === '--version') return 'codex-cli 0.179.0\n'
    if (line === 'plugin marketplace --help') return ''
    if (line === `plugin list --marketplace ${MARKETPLACE} --json`) {
      if (state.source && !existsSync(join(state.source, '.agents/plugins/marketplace.json')))
        throw new Error(`failed to load ${MARKETPLACE}`)
      const installed = state.plugin
        ? [{ pluginId: SELECTOR, installed: true, ...state.plugin, marketplaceSource: { source: state.source } }]
        : []
      return JSON.stringify({ installed, available: [] })
    }
    if (line.startsWith('plugin marketplace add ')) {
      const source = args[3] ?? ''
      if (state.source && state.source !== source) throw new Error('already added from a different source')
      state.source = source
      return ''
    }
    if (line === `plugin marketplace remove ${MARKETPLACE}`) {
      if (!state.source) throw new Error(`marketplace \`${MARKETPLACE}\` is not configured or installed`)
      state.source = null
      return ''
    }
    if (line === `plugin add ${SELECTOR}`) {
      const manifest = readFileSync(join(state.source ?? '', `plugins/${PLUGIN}/.codex-plugin/plugin.json`), 'utf8')
      state.plugin = { version: JSON.parse(manifest).version, enabled: true }
      return ''
    }
    if (line === `plugin remove ${SELECTOR}`) {
      state.plugin = null
      return ''
    }
    throw new Error(line)
  }
  return { state, run }
}

const server = { command: '/opt/dfs-console', args: ['codex', 'mcp', '--data', '/data'] }
const skills = { 'skills/dfs-video/SKILL.md': '---\nname: dfs-video\n---\n' }

describe('装进 Codex', () => {
  it('只写自己的市场和插件，带技能；重装更新到位，卸下不留东西，别的文件不动', async () => {
    const { state, run } = fakeCodex()
    const dir = data.dir
    const first = pluginPackage(server, '1.0.0', skills)
    await installPlugin(dir, first, run)
    const read = (file: string) => readFileSync(join(dir, 'plugins', PLUGIN, file), 'utf8')
    expect(JSON.parse(read('.codex-plugin/plugin.json'))).toMatchObject({
      name: PLUGIN,
      version: first.version,
      skills: './skills/',
    })
    expect(JSON.parse(read('.mcp.json')).mcpServers[PLUGIN]).toMatchObject(server)
    expect(read('skills/dfs-video/SKILL.md')).toBe(skills['skills/dfs-video/SKILL.md'])
    writeText(join(dir, 'origin'), 'https://desk.example.ts.net')

    const moved = pluginPackage({ ...server, command: '/new/dfs-console' }, '1.0.0', {})
    expect(moved.version).not.toBe(first.version)
    expect(moved.version.startsWith('1.0.0+')).toBe(true)
    await installPlugin(dir, moved, run)
    expect(state.plugin?.version).toBe(moved.version)
    expect(existsSync(join(dir, 'plugins', PLUGIN, 'skills'))).toBe(false)

    await removePlugin(dir, run)
    await removePlugin(dir, run)
    expect(state).toMatchObject({ source: null, plugin: null })
    expect(existsSync(join(dir, 'plugins'))).toBe(false)
    expect(existsSync(join(dir, 'origin'))).toBe(true)
  })

  it('登记着另一份或市场目录丢了时换成这一份；第一次装失败不留登记，更新失败保留原来的', async () => {
    const { state, run } = fakeCodex()
    const plugin = pluginPackage(server, '1.0.0', {})
    state.source = '/gone'
    state.plugin = { version: '0.9.0', enabled: true }
    await expect(readRegistration(run)).rejects.toThrow(MARKETPLACE)
    await installPlugin(data.dir, plugin, run)
    expect(state).toMatchObject({ source: data.dir, plugin: { version: plugin.version } })

    state.fail = 'plugin add'
    await expect(installPlugin(data.dir, plugin, run)).rejects.toThrow('磁盘已满')
    expect(state.plugin).not.toBeNull()

    const fresh = fakeCodex()
    fresh.state.fail = 'plugin add'
    await expect(installPlugin(data.dir, plugin, fresh.run)).rejects.toThrow('磁盘已满')
    expect(fresh.state.source).toBeNull()
    expect(existsSync(join(data.dir, 'plugins'))).toBe(false)
  })

  it('技能路径不能跑出插件目录', () => {
    for (const path of ['../x', 'skills/a/../../x', '.mcp.json', 'skills/x'])
      expect(() => pluginPackage(server, '1.0.0', { [path]: '' })).toThrow(path)
  })
})

describe('Codex 里的状态', () => {
  const plugin = pluginPackage(server, '1.0.0', {})
  const stateOf = async (codex: Codex | null) => (await pluginStatus(data.dir, plugin, async () => codex)).state

  it('分清没有 Codex、未安装、关着、要更新、待重开、没在用、已连接、别处装的、不可用', async () => {
    const { state, run } = fakeCodex()
    const codex: Codex = { file: '/codex', from: 'app', version: '0.179.0', run }
    const dir = codexPluginDir(data.dir)
    expect(await stateOf(null)).toBe('no-codex')
    expect(await stateOf(codex)).toBe('not-installed')
    await installPlugin(dir, plugin, run)
    expect(await stateOf(codex)).toBe('reopen')
    const closeOld = openCodexSession(data.dir, 'old')
    expect(await stateOf(codex)).toBe('reopen')
    closeOld()
    const close = openCodexSession(data.dir, plugin.version)
    expect(await stateOf(codex)).toBe('connected')
    close()
    expect(await stateOf(codex)).toBe('idle')
    state.plugin = { version: '0.9.0+x', enabled: true }
    expect(await stateOf(codex)).toBe('outdated')
    state.plugin.enabled = false
    expect(await stateOf(codex)).toBe('disabled')
    state.fail = 'plugin list'
    expect(await pluginStatus(data.dir, plugin, async () => codex)).toMatchObject({
      state: 'unavailable',
      codex: { from: 'app' },
      problem: '磁盘已满',
    })
    state.fail = ''
    state.source = data.dir
    mkdirSync(join(data.dir, '.agents/plugins'), { recursive: true })
    writeText(join(data.dir, '.agents/plugins/marketplace.json'), '{}')
    expect(await stateOf(codex)).toBe('elsewhere')
  })
})

describe('找 Codex', () => {
  const program = (...path: string[]) => {
    const file = join(data.dir, ...path)
    writeText(file, '#!/bin/sh\n')
    chmodSync(file, 0o755)
    return file
  }

  it('先用命令行，没有时用桌面端自带的；旧命令行不支持插件时退到桌面端', async () => {
    const home = join(data.dir, 'home')
    const app = program('lib', 'chatgpt', 'resources', 'codex')
    program('lib', 'chatgpt', 'launcher')
    mkdirSync(join(data.dir, 'bin'))
    symlinkSync(join(data.dir, 'lib', 'chatgpt', 'launcher'), join(data.dir, 'bin', 'chatgpt'))
    const places = { env: { PATH: join(data.dir, 'bin') }, platform: 'linux' as const, home }
    expect(codexPrograms(null, places)[0]).toEqual({ file: app, from: 'app' })
    const command = program('bin', 'codex')
    const both = codexPrograms(null, places).slice(0, 2)
    expect(both).toEqual([
      { file: command, from: 'command' },
      { file: app, from: 'app' },
    ])
    const run =
      (file: string): RunCodex =>
      async (args) => {
        if (file === command && args[0] === 'plugin') throw new Error('unrecognized subcommand')
        return 'codex-cli 0.179.0'
      }
    expect(await openCodex(null, both, run)).toMatchObject({ from: 'app', version: '0.179.0' })
    expect(await openCodex(null, [], run)).toBeNull()
    await expect(openCodex(null, both.slice(0, 1), run)).rejects.toThrow('unrecognized')
  })

  it('macOS 看应用包，Windows 看桌面端搬出来的程序', () => {
    const mac = program('home', 'Applications', 'ChatGPT.app', 'Contents', 'Resources', 'codex')
    expect(codexPrograms(null, { env: { PATH: '' }, platform: 'darwin', home: join(data.dir, 'home') })).toContainEqual(
      { file: mac, from: 'app' },
    )
    const windows = program('local', 'OpenAI', 'Codex', 'bin', 'a1b2', 'codex.exe')
    expect(
      codexPrograms(null, { env: { PATH: '', LOCALAPPDATA: join(data.dir, 'local') }, platform: 'win32', home: '' }),
    ).toEqual([{ file: windows, from: 'app' }])
  })
})
