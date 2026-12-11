import { describe, expect, it } from 'vitest'
import { type LinkOps, linkShared } from './codex-home.ts'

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
