import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { loginPathRefresher, readLoginPath } from './login-path.ts'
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
  })

  it('真的去跑登录 shell；卡住的 shell 到时间就放弃', async () => {
    const { dir } = tempDir()
    const stuck = join(dir, 'stuck.sh')
    writeFileSync(stuck, '#!/bin/sh\nsleep 10\n', { mode: 0o755 })
    const env: NodeJS.ProcessEnv = { SHELL: stuck, PATH: '/usr/bin:/bin' }
    const started = Date.now()
    expect(await loginPathRefresher(env, readLoginPath(env, 200))()).toBe(false)
    expect(Date.now() - started).toBeLessThan(3000)
    expect(env.PATH).toBe('/usr/bin:/bin')
    expect(await readLoginPath({ PATH: process.env.PATH }, 3000)('/bin/sh')).toContain('/usr/bin')
  })
})
