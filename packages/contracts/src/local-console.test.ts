import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest'
import { canonicalDir, localChoices, servicePrefix } from './local-console.ts'

let home: string
beforeEach(() => {
  home = canonicalDir(mkdtempSync(join(tmpdir(), 'dfs-choice-')))
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

function existing(...path: string[]) {
  const dir = join(home, ...path)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'console.db'), 'unchanged')
  return dir
}

describe('本机工作台的数据选择', () => {
  it('初次选择、明确指定、多个位置和新发现的位置', () => {
    const choices = () => localChoices({}, home, 'linux')
    const fallback = join(home, '.dfs-console')
    expect(choices().selected?.dataDir).toBe(fallback)
    const old = existing('.local', 'share', 'dfs-console')
    expect(choices().selected?.dataDir).toBe(old)
    existing('.dfs-console')
    expect(choices().selected).toBeUndefined()
    const current = choices()
    expect(current.choices.map((c) => c.dataDir)).toEqual([fallback, old])
    const choice = current.choices[1]
    assert(choice)
    current.remember(choice)
    expect(choices().selected?.dataDir).toBe(old)
    const custom = existing('自定')
    const target = localChoices({ DFS_CONSOLE_HOME: custom, PORT: '31445' }, home, 'linux').selected
    assert(target)
    choices().remember(target)
    expect(choices().selected).toEqual(target)
    const prefix = servicePrefix({}, home, 'linux')
    mkdirSync(prefix, { recursive: true })
    writeFileSync(join(prefix, 'install.json'), JSON.stringify({ dataDir: existing('service'), port: 31999 }))
    expect(choices().selected).toBeUndefined()
    expect(readFileSync(join(old, 'console.db'), 'utf8')).toBe('unchanged')
  })
  it('选中的盘离线或变成空挂载点时保留选择，不能自动改用另一份数据', () => {
    const a = existing('.dfs-console')
    const b = existing('disk')
    localChoices({}, home).remember({ dataDir: b, port: 34222, prefix: null })
    renameSync(b, `${b}-offline`)
    for (const empty of [false, true]) {
      if (empty) mkdirSync(b)
      const selection = localChoices({}, home)
      expect(selection.selected).toBeUndefined()
      expect(selection.unavailable).toBe(b)
      expect(selection.choices.map((entry) => entry.dataDir)).toEqual([a])
      expect(localChoices({ DFS_CONSOLE_HOME: a }, home).selected?.dataDir).toBe(a)
    }
    rmSync(b, { recursive: true })
    renameSync(`${b}-offline`, b)
    expect(localChoices({}, home).selected?.dataDir).toBe(b)
  })

  it('旧桌面只有连接列表也要保留选择', () => {
    existing('.dfs-console')
    const dir = join(home, '.local', 'share', 'dfs-console', 'desktop')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'connections.json'), '[]')
    expect(localChoices({}, home).selected).toBeUndefined()
  })
  it.skipIf(process.platform === 'win32')('按真实路径去重，识别指向旧服务的命令链接和服务端口', () => {
    const dir = existing('.dfs-console')
    const alias = join(home, 'alias')
    symlinkSync(dir, alias)
    const prefix = join(home, 'custom')
    mkdirSync(prefix)
    writeFileSync(join(prefix, 'install.json'), JSON.stringify({ dataDir: alias, port: 32001 }))
    mkdirSync(join(home, '.local', 'bin'), { recursive: true })
    symlinkSync(join(prefix, 'current', 'bin', 'dfs-console'), join(home, '.local', 'bin', 'dfs-console'))
    const choice = localChoices({ PORT: '32002' }, home, 'linux')
    expect(choice.choices).toEqual([{ dataDir: dir, port: 32001, prefix }])
    expect(choice.selected).toEqual(choice.choices[0])
  })
  it('各系统沿用无界面安装位置', () => {
    expect(servicePrefix({}, home, 'darwin')).toBe(join(home, 'Library', 'Application Support', 'dfs-console-server'))
    expect(servicePrefix({ LOCALAPPDATA: home }, home, 'win32')).toBe(join(home, 'Programs', 'dfs-console-server'))
    expect(servicePrefix({ XDG_DATA_HOME: home }, home, 'linux')).toBe(join(home, 'dfs-console-server'))
    expect(() => localChoices({ PORT: '65536' }, home)).toThrow('65536')
  })
})
