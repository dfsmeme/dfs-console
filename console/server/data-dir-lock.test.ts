import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DATA_DIR_LOCK_FILE } from '@dfs/contracts/desktop'
import { afterEach, describe, expect, it } from 'vitest'
import { acquireDataDirLock, launchCommand, readDataDirLock } from './data-dir-lock.ts'
import { tempDir } from './testing.ts'

const MINE = { port: 9013, kind: 'desktop' as const, command: 'electron server.js', cwd: '/app' }

const temps: ReturnType<typeof tempDir>[] = []

afterEach(() => {
  for (const temp of temps.splice(0)) temp.remove()
})

function scratchDir() {
  const temp = tempDir()
  temps.push(temp)
  return temp.dir
}

describe('数据目录的锁', () => {
  it('没人占着时占上，退出时放开', () => {
    const dir = scratchDir()
    const lock = acquireDataDirLock(dir, MINE)
    expect(lock.ok).toBe(true)
    expect(readDataDirLock(dir)).toMatchObject({ pid: process.pid, port: 9013, kind: 'desktop' })
    if (lock.ok) lock.release()
    expect(readDataDirLock(dir)).toBeNull()
  })

  it('别的活着的工作台占着时拦下，回占着的是谁', () => {
    const dir = scratchDir()
    writeFileSync(
      join(dir, DATA_DIR_LOCK_FILE),
      JSON.stringify({ pid: 4242, port: 9010, kind: 'service', command: 'tsx watch server/main.ts', cwd: '/repo' }),
    )
    const lock = acquireDataDirLock(dir, MINE, (pid) => pid === 4242)
    expect(lock).toMatchObject({ ok: false, holder: { pid: 4242, port: 9010, command: 'tsx watch server/main.ts' } })
    expect(JSON.parse(readFileSync(join(dir, DATA_DIR_LOCK_FILE), 'utf8')).pid).toBe(4242)
  })

  it('占着的进程已经没了、锁文件坏了时接过来', () => {
    for (const text of [JSON.stringify({ pid: 4242, port: 9010 }), 'garbage']) {
      const dir = scratchDir()
      writeFileSync(join(dir, DATA_DIR_LOCK_FILE), text)
      const lock = acquireDataDirLock(dir, MINE, () => false)
      expect(lock.ok).toBe(true)
      expect(readDataDirLock(dir)?.pid).toBe(process.pid)
    }
  })

  it('别人的锁不替它删', () => {
    const dir = scratchDir()
    const lock = acquireDataDirLock(dir, MINE)
    writeFileSync(join(dir, DATA_DIR_LOCK_FILE), JSON.stringify({ pid: 4242 }))
    if (lock.ok) lock.release()
    expect(readDataDirLock(dir)?.pid).toBe(4242)
  })

  it('启动命令优先取 pnpm 的脚本', () => {
    expect(launchCommand({ npm_lifecycle_script: 'tsx watch server/main.ts' }, ['node', 'x'])).toBe(
      'tsx watch server/main.ts',
    )
    expect(launchCommand({}, ['/opt/app/dfs', 'server.js'])).toBe('/opt/app/dfs server.js')
  })
})
