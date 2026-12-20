import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { compareVersions } from '@dfs/updater/version'
import { describe, expect, it, vi } from 'vitest'
import { requestMacWindow, swapMacApp } from './install-mac.ts'
import { desktopEntry, linuxPaths, mainVersion, packageName } from './install-plan.ts'
import { APP_ID } from './stage-plan.ts'

vi.mock('node:child_process', { spy: true })

const commit = '6ed7bbe346e3071e3d26bef2582af73d44f3aa35'
const at = new Date('2026-12-19T14:20:23Z')

describe('从 main 打的版本号', () => {
  it('已经发布的版本往上加一个补丁号，还没发布的照用', () => {
    expect(mainVersion({ packaged: '0.7.1', published: '0.7.1', commit, at })).toBe('0.7.2-main.202612191420.g6ed7bbe3')
    expect(mainVersion({ packaged: '0.7.1', published: '0.8.0', commit, at })).toMatch(/^0\.8\.1-main\./)
    expect(mainVersion({ packaged: '0.8.0', published: '0.7.1', commit, at })).toMatch(/^0\.8\.0-main\./)
    expect(mainVersion({ packaged: '0.1.0', published: null, commit, at })).toMatch(/^0\.1\.0-main\./)
  })

  it('比公开的版本新，比下一个正式版旧，后打的更新', () => {
    const now = mainVersion({ packaged: '0.7.1', published: '0.7.1', commit, at })
    const later = mainVersion({ packaged: '0.7.1', published: '0.7.1', commit, at: new Date('2026-12-20T00:00:00Z') })
    expect(compareVersions(now, '0.7.1')).toBe(1)
    expect(compareVersions('0.7.2', now)).toBe(1)
    expect(compareVersions('0.8.0', now)).toBe(1)
    expect(compareVersions(later, now)).toBe(1)
  })
})

describe('装在哪', () => {
  it('安装包的名字和打包脚本出的一致', () => {
    expect(packageName('0.7.2', 'linux', 'x64')).toBe('dfs-console-0.7.2-personal-x86_64.AppImage')
    expect(packageName('0.7.2', 'darwin', 'arm64')).toBe('dfs-console-0.7.2-personal-arm64.dmg')
  })

  it('应用菜单的入口指向固定的位置，带退出', () => {
    const { app } = linuxPaths('/home/alice')
    expect(app).not.toMatch(/\d/)
    const entry = desktopEntry(app)
    expect(entry).toContain('Name=DFS Console\n')
    expect(entry).toContain(`Exec="${app}"\n`)
    expect(entry).toContain(`Exec="${app}" --quit\n`)
  })
})

it('Mac 安装只请锁指向的同一份应用退出，身份不符或请求失败就中止', () => {
  const path = '/fixture/dfs-console.app'
  const pid = 2147483647
  const terminate = vi.fn(() => true)
  const ObjC = { import() {}, unwrap: (value: unknown) => value }
  const check = (action: 'check' | 'quit', bundleIdentifier = APP_ID, location = path, finishedLaunching = true) => {
    const exec = vi.mocked(execFileSync).mockReturnValueOnce(Buffer.alloc(0))
    requestMacWindow(path, pid, action)
    const [file, argv] = exec.mock.calls.at(-1) ?? []
    expect(file).toBe('/usr/bin/osascript')
    if (!Array.isArray(argv)) throw Error('没有传脚本')
    const app = { bundleIdentifier, bundleURL: { path: location }, finishedLaunching }
    Object.defineProperty(app, 'terminate', { get: terminate })
    const $ = { NSRunningApplication: { runningApplicationWithProcessIdentifier: (n: number) => n === pid && app } }
    runInNewContext(`${argv[3]}\nrun(args)`, { $, ObjC, args: argv.slice(4) })
  }
  for (const action of ['check', 'quit'] as const) {
    expect(() => check(action, 'other')).toThrow('无法确认')
    expect(() => check(action, APP_ID, '/other.app')).toThrow('无法确认')
    expect(() => check(action, APP_ID, path, false)).toThrow('尚未启动完成')
  }
  check('check')
  expect(terminate).not.toHaveBeenCalled()
  check('quit')
  expect(terminate).toHaveBeenCalledTimes(1)
  terminate.mockReturnValue(false)
  expect(() => check('quit')).toThrow('未能请求')
})

it.skipIf(process.platform !== 'darwin')('Mac 连续换版保留程序坞书签指向的目录和上一版完整内容', () => {
  const root = mkdtempSync(join(tmpdir(), 'mac install '))
  const app = join(root, 'Fixture.app')
  const staged = join(root, '.update')
  const previous = `${app}.previous`
  const contents = (dir: string) => join(dir, 'Contents')
  try {
    const install = (version: string) => {
      mkdirSync(contents(staged), { recursive: true })
      writeFileSync(join(contents(staged), version), '')
      swapMacApp(app, staged, previous)
    }
    install('1')
    const id = statSync(app).ino
    for (const version of [2, 3]) {
      install(String(version))
      expect(statSync(app).ino).toBe(id)
      expect(readdirSync(contents(app))).toEqual([String(version)])
      expect(readdirSync(contents(previous))).toEqual([String(version - 1)])
      rmSync(previous, { recursive: true })
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
