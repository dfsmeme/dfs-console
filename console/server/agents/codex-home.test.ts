import {
  copyFileSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { homeEntryAction, type LinkOps, linkShared, prepareCodexHome, sameTarget } from './codex-home.ts'

function fakeOps(options: { dirs?: string[]; symlinkFails?: boolean; hardlinkFails?: boolean } = {}) {
  const calls: string[] = []
  const ops: LinkOps = {
    isDirectory: (path) => (options.dirs ?? []).includes(path),
    symlink: (target, path, type) => {
      calls.push(`symlink ${type ?? '-'} ${target} ${path}`)
      if (options.symlinkFails && type !== 'junction') throw Object.assign(new Error('EPERM'), { code: 'EPERM' })
    },
    hardlink: (target, path) => {
      calls.push(`hardlink ${target} ${path}`)
      if (options.hardlinkFails) throw new Error('EXDEV')
    },
    copy: (target, path) => {
      calls.push(`copy ${target} ${path}`)
    },
  }
  return { ops, calls }
}

describe('工作台自己的 CODEX_HOME 接上共用的', () => {
  it('Linux、mac 上照旧是软链接', () => {
    const { ops, calls } = fakeOps()
    linkShared('/home/me/.codex/config.toml', '/data/codex/config.toml', 'linux', ops)
    expect(calls).toEqual(['symlink - /home/me/.codex/config.toml /data/codex/config.toml'])
  })

  it('Windows 上目录用目录联接，不要管理员权限', () => {
    const { ops, calls } = fakeOps({ dirs: ['C:\\Users\\张三\\.codex\\sessions'] })
    linkShared('C:\\Users\\张三\\.codex\\sessions', 'C:\\data\\codex\\sessions', 'win32', ops)
    expect(calls).toEqual(['symlink junction C:\\Users\\张三\\.codex\\sessions C:\\data\\codex\\sessions'])
  })

  it('Windows 上文件的软链接要权限：建不了就用硬链接，再不行拷一份', () => {
    const hard = fakeOps({ symlinkFails: true })
    linkShared('C:\\u\\.codex\\config.toml', 'C:\\d\\config.toml', 'win32', hard.ops)
    expect(hard.calls).toEqual([
      'symlink file C:\\u\\.codex\\config.toml C:\\d\\config.toml',
      'hardlink C:\\u\\.codex\\config.toml C:\\d\\config.toml',
    ])
    const copy = fakeOps({ symlinkFails: true, hardlinkFails: true })
    linkShared('C:\\u\\.codex\\config.toml', 'D:\\d\\config.toml', 'win32', copy.ops)
    expect(copy.calls.at(-1)).toBe('copy C:\\u\\.codex\\config.toml D:\\d\\config.toml')
  })
})

describe('工作台的 CODEX_HOME 只链白名单（0163）', () => {
  let dir = ''
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  function setup() {
    dir = mkdtempSync(join(tmpdir(), 'dfs-codex-home-'))
    const shared = join(dir, 'dot-codex')
    mkdirSync(join(shared, 'sessions', '2026'), { recursive: true })
    mkdirSync(join(shared, 'archived_sessions'))
    mkdirSync(join(shared, 'skills'))
    mkdirSync(join(shared, 'thread-writer-locks'))
    mkdirSync(join(shared, 'ipc'))
    for (const name of [
      'config.toml',
      'AGENTS.md',
      'auth.json',
      'models_cache.json',
      'state_5.sqlite',
      'state_5.sqlite-wal',
      'state_5.sqlite-shm',
      'logs_2.sqlite',
      'session_index.jsonl',
      'session_index.jsonl.lock',
      '.sqlite-maintenance.lock',
      'installation_id',
      '.codex-global-state.json',
      'history.jsonl',
    ]) {
      writeFileSync(join(shared, name), `official ${name}`)
    }
    return { shared, home: join(dir, 'codex-home') }
  }

  it('新建：只链配置和会话记录，状态库、索引、锁、登录、模型缓存都不链', () => {
    const { shared, home } = setup()
    prepareCodexHome(home, shared)
    expect(readdirSync(home).sort()).toEqual(
      ['AGENTS.md', 'archived_sessions', 'config.toml', 'sessions', 'skills'].sort(),
    )
    for (const name of readdirSync(home)) expect(lstatSync(join(home, name)).isSymbolicLink()).toBe(true)
  })

  it('升级：删掉旧的 sqlite 链接、硬链接、拷贝和白名单以外的链接；官方目录里的原文件一个不少', () => {
    const { shared, home } = setup()
    mkdirSync(home)
    symlinkSync(join(shared, 'state_5.sqlite'), join(home, 'state_5.sqlite'))
    linkSync(join(shared, 'state_5.sqlite-wal'), join(home, 'state_5.sqlite-wal'))
    copyFileSync(join(shared, 'logs_2.sqlite'), join(home, 'logs_2.sqlite'))
    linkSync(join(shared, 'session_index.jsonl'), join(home, 'session_index.jsonl'))
    symlinkSync(join(shared, 'session_index.jsonl.lock'), join(home, 'session_index.jsonl.lock'))
    symlinkSync(join(shared, '.sqlite-maintenance.lock'), join(home, '.sqlite-maintenance.lock'))
    symlinkSync(join(shared, 'thread-writer-locks'), join(home, 'thread-writer-locks'))
    symlinkSync(join(shared, 'ipc'), join(home, 'ipc'))
    symlinkSync(join(shared, 'installation_id'), join(home, 'installation_id'))
    symlinkSync(join(shared, 'models_cache.json'), join(home, 'models_cache.json'))
    writeFileSync(join(home, 'history.jsonl'), 'mine')
    writeFileSync(join(home, 'auth.json'), 'stale')
    const before = readdirSync(shared).sort()
    const wal = statSync(join(shared, 'state_5.sqlite-wal')).ino

    prepareCodexHome(home, shared)

    expect(readdirSync(home).sort()).toEqual(
      ['AGENTS.md', 'archived_sessions', 'config.toml', 'history.jsonl', 'sessions', 'skills'].sort(),
    )
    expect(readFileSync(join(home, 'history.jsonl'), 'utf8')).toBe('mine')
    expect(readdirSync(shared).sort()).toEqual(before)
    expect(statSync(join(shared, 'state_5.sqlite-wal')).ino).toBe(wal)
    expect(statSync(join(shared, 'state_5.sqlite-wal')).nlink).toBe(1)
    expect(readFileSync(join(shared, 'state_5.sqlite'), 'utf8')).toBe('official state_5.sqlite')
    expect(readFileSync(join(shared, 'session_index.jsonl'), 'utf8')).toBe('official session_index.jsonl')
    expect(existsSync(join(shared, 'thread-writer-locks'))).toBe(true)
  })

  it('白名单里的项是真文件（拷贝、Codex 自己建的）：换成链接，跟上官方的改动', () => {
    const { shared, home } = setup()
    mkdirSync(home)
    writeFileSync(join(home, 'config.toml'), 'old copy')
    prepareCodexHome(home, shared)
    expect(lstatSync(join(home, 'config.toml')).isSymbolicLink()).toBe(true)
    expect(readFileSync(join(home, 'config.toml'), 'utf8')).toBe('official config.toml')
  })

  it('官方目录还没有 sessions：不建链接，工作台目录里的真目录不删', () => {
    dir = mkdtempSync(join(tmpdir(), 'dfs-codex-home-'))
    const shared = join(dir, 'dot-codex')
    const home = join(dir, 'codex-home')
    mkdirSync(shared)
    mkdirSync(join(home, 'sessions'), { recursive: true })
    writeFileSync(join(home, 'sessions', 'rollout.jsonl'), 'x')
    prepareCodexHome(home, shared)
    expect(readFileSync(join(home, 'sessions', 'rollout.jsonl'), 'utf8')).toBe('x')
  })
})

describe('Windows 分支：按 path.win32 比较和分类', () => {
  const shared = 'C:\\Users\\张三\\.codex'
  const names = new Set(['config.toml', 'sessions'])
  const entry = (name: string, link?: string, links = 1) => ({ name, link, links })

  it('链接目标大小写、\\\\?\\ 前缀、斜杠不同也算同一个', () => {
    expect(sameTarget('\\\\?\\c:\\users\\张三\\.codex\\sessions', `${shared}\\sessions`, 'win32')).toBe(true)
    expect(sameTarget('C:/Users/张三/.codex/sessions', `${shared}\\sessions`, 'win32')).toBe(true)
    expect(sameTarget('C:/Users/张三/.codex/sessions', `${shared}\\sessions`, 'linux')).toBe(false)
  })

  it('目录联接链对了就留；sqlite 的硬链接、拷贝删掉；官方别的文件的硬链接删掉；自己的真文件留下', () => {
    expect(homeEntryAction(entry('sessions', 'c:\\users\\张三\\.codex\\sessions'), shared, names, 'win32')).toBe('keep')
    expect(homeEntryAction(entry('sessions', 'D:\\old\\sessions'), shared, names, 'win32')).toBe('relink')
    expect(homeEntryAction(entry('state_5.sqlite', undefined, 2), shared, names, 'win32')).toBe('remove')
    expect(homeEntryAction(entry('state_5.sqlite'), shared, names, 'win32')).toBe('remove')
    expect(homeEntryAction(entry('logs_2.sqlite-wal'), shared, names, 'win32')).toBe('remove')
    expect(homeEntryAction(entry('session_index.jsonl', undefined, 2), shared, names, 'win32')).toBe('remove')
    expect(homeEntryAction(entry('installation_id'), shared, names, 'win32')).toBe('keep')
    expect(homeEntryAction(entry('config.toml', undefined, 2), shared, names, 'win32')).toBe('relink')
    expect(homeEntryAction(entry('auth.json'), shared, names, 'win32')).toBe('remove')
    expect(homeEntryAction(entry('ipc', `${shared}\\ipc`), shared, names, 'win32')).toBe('remove')
  })
})
