import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { includeInstalledTools, loginPathRefresher, parseWindowsPath, readLoginPath } from './login-path.ts'
import { tempDir } from './testing.ts'

describe('重新读登录 shell 的 PATH', () => {
  it('新装的目录排到前面，原来的留着', async () => {
    const env: NodeJS.ProcessEnv = { SHELL: '/bin/bash', PATH: '/usr/bin:/bin' }
    const refresh = loginPathRefresher(env, async () => '/home/me/.nvm/versions/node/v24/bin:/usr/bin')
    expect(await refresh()).toBe(true)
    expect(env.PATH).toBe('/home/me/.nvm/versions/node/v24/bin:/usr/bin:/bin')
    expect(await refresh()).toBe(false)
  })

  it('读不到（超时、出错、没有 SHELL）时沿用原来的 PATH', async () => {
    const env: NodeJS.ProcessEnv = { SHELL: '/bin/bash', PATH: '/usr/bin' }
    expect(await loginPathRefresher(env, async () => null)()).toBe(false)
    expect(env.PATH).toBe('/usr/bin')
    const noShell: NodeJS.ProcessEnv = { PATH: '/usr/bin' }
    expect(await loginPathRefresher(noShell, async () => '/x')()).toBe(false)
    expect(noShell.PATH).toBe('/usr/bin')
    const temp = tempDir()
    try {
      const node = join(temp.dir, 'tools/node/bin')
      const codex = join(temp.dir, 'tools/codex/bin')
      mkdirSync(node, { recursive: true })
      mkdirSync(codex, { recursive: true })
      includeInstalledTools(temp.dir, noShell)
      includeInstalledTools(temp.dir, noShell)
      expect(noShell.PATH?.split(':').filter((item) => [node, '/usr/bin', codex].includes(item))).toEqual([
        node,
        '/usr/bin',
        codex,
      ])
    } finally {
      temp.remove()
    }
  })

  it('真的去跑登录 shell；卡住的 shell 到时间就放弃', async () => {
    const temp = tempDir()
    try {
      const stuck = join(temp.dir, 'stuck.sh')
      writeFileSync(stuck, '#!/bin/sh\nsleep 10\n', { mode: 0o755 })
      const env: NodeJS.ProcessEnv = { SHELL: stuck, PATH: '/usr/bin:/bin' }
      const started = Date.now()
      expect(await loginPathRefresher(env, readLoginPath(env, 200))()).toBe(false)
      expect(Date.now() - started).toBeLessThan(3000)
      expect(env.PATH).toBe('/usr/bin:/bin')
      expect(await readLoginPath({ PATH: process.env.PATH }, 3000)('/bin/sh')).toContain('/usr/bin')
    } finally {
      temp.remove()
    }
  })
})

describe('Windows 上重新读系统和用户的 Path', () => {
  it('不走登录 shell：系统的、用户的排前面，原来的留着，写回原来的键', async () => {
    const env: NodeJS.ProcessEnv = { Path: 'C:\\Windows;C:\\old' }
    const refresh = loginPathRefresher(env, async () => '/不该读', {
      platform: 'win32',
      readWindows: async () => 'C:\\Windows;C:\\Program Files\\nodejs;C:\\Users\\张三\\AppData\\Roaming\\npm',
    })
    expect(await refresh()).toBe(true)
    expect(env).toEqual({
      Path: 'C:\\Windows;C:\\Program Files\\nodejs;C:\\Users\\张三\\AppData\\Roaming\\npm;C:\\old',
    })
    expect(await refresh()).toBe(false)
  })

  it('读不到时沿用原来的', async () => {
    const env: NodeJS.ProcessEnv = { Path: 'C:\\Windows' }
    expect(await loginPathRefresher(env, undefined, { platform: 'win32', readWindows: async () => null })()).toBe(false)
    expect(env.Path).toBe('C:\\Windows')
  })

  it('PowerShell 的两行（系统、用户）拼成一个 Path，空的用户 Path 不留分号', () => {
    expect(parseWindowsPath('C:\\Windows;C:\\Git\\cmd\r\nC:\\Users\\张三\\npm\r\n')).toBe(
      'C:\\Windows;C:\\Git\\cmd;C:\\Users\\张三\\npm',
    )
    expect(parseWindowsPath('C:\\Windows\r\n\r\n')).toBe('C:\\Windows')
    expect(parseWindowsPath('')).toBeNull()
  })
})
