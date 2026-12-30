import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { codexPluginDir, openCodexSession } from '@dfs/contracts/codex-plugin'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { tempDir, writeText } from '../testing.ts'
import { codexPrograms } from './find-codex.ts'
import { type Codex, installPlugin, openCodex, type RunCodex, readRegistration, removePlugin } from './install.ts'
import { MARKETPLACE, PLUGIN, PLUGIN_ROOT, type PluginPackage, pluginPackage } from './package.ts'
import { pluginStatus } from './status.ts'

const SELECTOR = `${PLUGIN}@${MARKETPLACE}`
let data: ReturnType<typeof tempDir>
beforeEach(() => {
  data = tempDir()
})
afterEach(() => data.remove())

const cacheRoot = () => join(data.dir, 'codex-home', 'cache')
const copyOfVersion = (version: string) => join(cacheRoot(), version)
const install = (dir: string, plugin: PluginPackage, run: RunCodex, replace = false) =>
  installPlugin(dir, plugin, run, { replace, copyOfVersion })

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
      const { version } = JSON.parse(manifest)
      rmSync(cacheRoot(), { recursive: true, force: true })
      cpSync(join(state.source ?? '', PLUGIN_ROOT), copyOfVersion(version), { recursive: true })
      state.plugin = { version, enabled: true }
      return ''
    }
    if (line === `plugin remove ${SELECTOR}`) {
      state.plugin = null
      rmSync(cacheRoot(), { recursive: true, force: true })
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
    await install(dir, first, run)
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
    await install(dir, moved, run)
    expect(state.plugin?.version).toBe(moved.version)
    expect(existsSync(join(dir, 'plugins', PLUGIN, 'skills'))).toBe(false)

    await removePlugin(dir, run, copyOfVersion)
    await removePlugin(dir, run, copyOfVersion)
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
    await install(data.dir, plugin, run)
    expect(state).toMatchObject({ source: data.dir, plugin: { version: plugin.version } })

    state.fail = 'plugin add'
    await expect(install(data.dir, plugin, run)).rejects.toThrow('磁盘已满')
    expect(state.plugin).not.toBeNull()

    const fresh = fakeCodex()
    fresh.state.fail = 'plugin add'
    await expect(install(join(data.dir, 'fresh'), plugin, fresh.run)).rejects.toThrow('磁盘已满')
    expect(fresh.state.source).toBeNull()
    expect(existsSync(join(data.dir, 'fresh', 'plugins'))).toBe(false)
  })

  it('技能路径不能跑出插件目录', () => {
    for (const path of ['../x', 'skills/a/../../x', '.mcp.json', 'skills/x'])
      expect(() => pluginPackage(server, '1.0.0', { [path]: '' })).toThrow(path)
  })
})

describe('更新已装的插件和 Skill', () => {
  const SKILL = 'skills/dfs-console/SKILL.md'
  const packaged = (release: string, text: string, more: Record<string, string> = {}) =>
    pluginPackage(server, release, { [SKILL]: text, ...more })
  const old = packaged('1.0.0', '旧规则\n')
  const next = packaged('1.0.0', '新规则\n')
  let dir: string
  let codex: ReturnType<typeof fakeCodex>
  beforeEach(() => {
    dir = codexPluginDir(data.dir)
    codex = fakeCodex()
  })
  const statusOf = (plugin: PluginPackage) =>
    pluginStatus(
      data.dir,
      plugin,
      async () => ({ file: '/codex', from: 'app', version: null, run: codex.run }),
      copyOfVersion,
    )
  const source = (file: string) => join(dir, PLUGIN_ROOT, file)
  const inCodex = (file: string) => join(copyOfVersion(codex.state.plugin?.version ?? ''), file)
  const forget = () => rmSync(join(dir, 'installed.json'))
  const backups = () => (existsSync(join(dir, 'backups')) ? readdirSync(join(dir, 'backups')) : [])

  it('只有 Skill 变了也认得出、更新得到，没变时重复更新不留备份', async () => {
    await install(dir, old, codex.run)
    expect(await statusOf(next)).toMatchObject({ state: 'outdated', version: old.version, edited: [] })
    expect(await install(dir, next, codex.run)).toEqual({ done: true, backup: null })
    expect(readFileSync(inCodex(SKILL), 'utf8')).toBe('新规则\n')
    expect(await install(dir, next, codex.run)).toEqual({ done: true, backup: null })
    expect(await statusOf(next)).toMatchObject({ state: 'reopen', edited: [] })
    expect(backups()).toEqual([])
    expect(readdirSync(dir).sort()).toEqual(['.agents', 'installed.json', 'plugins'])
  })

  it('没有标记的旧版能核对出没改过，跨版直接更新', async () => {
    const several = packaged('0.8.0', '旧\n', { 'skills/b/SKILL.md': 'b\n', 'skills/a/SKILL.md': 'a\n' })
    await install(dir, several, codex.run)
    forget()
    expect((await statusOf(next)).edited).toEqual([])
    expect(await install(dir, next, codex.run)).toEqual({ done: true, backup: null })

    const plain = pluginPackage(server, '0.7.0', {})
    const files = Object.fromEntries(
      Object.entries(plain.files).map(([path, text]) => [path, text.replaceAll(plain.version, '0.7.0')]),
    )
    await install(dir, { version: '0.7.0', files }, codex.run, true)
    forget()
    expect(await statusOf(next)).toMatchObject({ state: 'outdated', edited: [] })
    expect(await install(dir, next, codex.run)).toEqual({ done: true, backup: null })
  })

  it('改过或多出来的文件都保留，用户确认替换时先完整备份', async () => {
    for (const marked of [true, false]) {
      for (const [place, file] of [
        [source, SKILL],
        [inCodex, SKILL],
        [inCodex, 'skills/mine/SKILL.md'],
      ] as const) {
        await install(dir, old, codex.run, true)
        rmSync(join(dir, 'backups'), { recursive: true, force: true })
        if (!marked) forget()
        writeText(place(file), '我的\n')
        const before = codex.state.ran.length
        expect((await statusOf(next)).edited).toEqual([file])
        expect(await install(dir, next, codex.run)).toEqual({ done: false })
        expect(readFileSync(place(file), 'utf8')).toBe('我的\n')
        expect(codex.state.ran.slice(before).every((line) => line.startsWith('plugin list'))).toBe(true)

        const result = await install(dir, next, codex.run, true)
        const backup = result.done ? (result.backup ?? '') : ''
        const kept = place === source ? join(backup, 'dfs', PLUGIN_ROOT, file) : join(backup, 'codex', file)
        expect(readFileSync(kept, 'utf8')).toBe('我的\n')
        expect(await statusOf(next)).toMatchObject({ version: next.version, edited: [] })
        expect(existsSync(inCodex('skills/mine/SKILL.md'))).toBe(false)
      }
    }
  })

  it('两处都改过又没有标记时全部当作无法核对', async () => {
    await install(dir, old, codex.run)
    forget()
    writeText(source(SKILL), '甲\n')
    writeText(inCodex(SKILL), '乙\n')
    expect((await statusOf(next)).edited).toContain(SKILL)
    expect(await install(dir, next, codex.run)).toEqual({ done: false })
  })

  it('不用旧的盖掉更高的版本，用户明确要换才换', async () => {
    await install(dir, packaged('1.1.0', '更新的\n'), codex.run)
    expect(await statusOf(next)).toMatchObject({ state: 'newer', edited: [] })
    expect(await install(dir, next, codex.run)).toEqual({ done: false })
    expect(await install(dir, next, codex.run, true)).toEqual({ done: true, backup: null })
    expect(codex.state.plugin?.version).toBe(next.version)
  })

  it('Codex 没装上或没换成新版时恢复原来的，再试能成功', async () => {
    await install(dir, old, codex.run)
    codex.state.fail = 'plugin add'
    await expect(install(dir, next, codex.run)).rejects.toThrow('磁盘已满')
    codex.state.fail = ''
    expect(readFileSync(source(SKILL), 'utf8')).toBe('旧规则\n')
    expect(await statusOf(next)).toMatchObject({ state: 'outdated', version: old.version, edited: [] })

    const ignored: RunCodex = (args) =>
      args.join(' ') === `plugin add ${SELECTOR}` ? Promise.resolve('') : codex.run(args)
    await expect(install(dir, next, ignored)).rejects.toThrow('已保留原来的')
    expect(readFileSync(source(SKILL), 'utf8')).toBe('旧规则\n')
    expect(readFileSync(inCodex(SKILL), 'utf8')).toBe('旧规则\n')
    expect(await install(dir, next, codex.run)).toEqual({ done: true, backup: null })
  })

  it('替换到一半被打断，下次按 Codex 里实际的版本接上', async () => {
    await install(dir, old, codex.run)
    cpSync(join(dir, '.agents'), join(dir, '.previous', '.agents'), { recursive: true })
    cpSync(join(dir, 'plugins'), join(dir, '.previous', 'plugins'), { recursive: true })
    for (const [path, text] of Object.entries(next.files)) writeText(join(dir, path), text)
    writeText(join(dir, '.next', 'plugins', 'half'), '')
    expect(await statusOf(next)).toMatchObject({ state: 'outdated', edited: [] })
    expect(await install(dir, next, codex.run)).toEqual({ done: true, backup: null })
    expect(readdirSync(dir).sort()).toEqual(['.agents', 'installed.json', 'plugins'])
  })

  it('卸下前备份改过的；Codex 那边已卸下时留下的改动重装也先备份', async () => {
    await install(dir, old, codex.run)
    writeText(inCodex(SKILL), '我的\n')
    const backup = await removePlugin(dir, codex.run, copyOfVersion)
    expect(readFileSync(join(backup ?? '', 'codex', SKILL), 'utf8')).toBe('我的\n')
    expect(existsSync(join(dir, 'plugins'))).toBe(false)

    await install(dir, old, codex.run)
    expect(await removePlugin(dir, codex.run, copyOfVersion)).toBeNull()
    await install(dir, old, codex.run)
    writeText(source(SKILL), '也是我的\n')
    codex.state.plugin = null
    const again = await install(dir, next, codex.run)
    expect(readFileSync(join((again.done && again.backup) || '', 'dfs', PLUGIN_ROOT, SKILL), 'utf8')).toBe('也是我的\n')
  })
})

describe('Codex 里的状态', () => {
  const plugin = pluginPackage(server, '1.0.0', {})
  const stateOf = async (codex: Codex | null) =>
    (await pluginStatus(data.dir, plugin, async () => codex, copyOfVersion)).state

  it('分清没有 Codex、未安装、关着、要更新、待重开、没在用、已连接、别处装的、不可用', async () => {
    const { state, run } = fakeCodex()
    const codex: Codex = { file: '/codex', from: 'app', version: '0.179.0', run }
    const dir = codexPluginDir(data.dir)
    expect(await stateOf(null)).toBe('no-codex')
    expect(await stateOf(codex)).toBe('not-installed')
    await install(dir, plugin, run)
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
    expect(await pluginStatus(data.dir, plugin, async () => codex, copyOfVersion)).toMatchObject({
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
