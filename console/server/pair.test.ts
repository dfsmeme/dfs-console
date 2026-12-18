import { execFile } from 'node:child_process'
import { existsSync, linkSync, mkdirSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { promisify } from 'node:util'
import { expect, it } from 'vitest'
import { ControlSocket } from './control-socket.ts'
import { readDataDirLock, takeDataLock } from './data-dir-lock.ts'
import { tempDir } from './testing.ts'

function pair(dir: string) {
  return promisify(execFile)(process.execPath, ['pair.ts'], {
    cwd: new URL('.', import.meta.url),
    env: {
      HOME: dir,
      USERPROFILE: dir,
      DFS_CONSOLE_HOME: dir,
      DFS_CONSOLE_TAILSCALE: 'off',
      PORT: '43331',
      XDG_RUNTIME_DIR: tmpdir(),
    },
  })
}

it('源码配对先委托运行中的工作台，拿不到锁不写，离线关库后放锁', async () => {
  const tmp = tempDir()
  const lock = takeDataLock(tmp.dir, 43331, 'service')
  const socket = new ControlSocket({
    dataDir: tmp.dir,
    env: { XDG_RUNTIME_DIR: tmpdir() },
    handlers: { pair: () => ({ text: 'delegated' }) },
  })
  const file = join(tmp.dir, 'console.db')
  try {
    await socket.start()
    expect((await pair(tmp.dir)).stdout.trim()).toBe('delegated')
    socket.close()
    await expect(pair(tmp.dir)).rejects.toMatchObject({ code: 1 })
    expect(lock.owns(tmp.dir)).toBe(true)
    expect(existsSync(file)).toBe(false)
    lock.release()
    await pair(tmp.dir)
    expect(readDataDirLock(tmp.dir)).toBeNull()
    const db = new DatabaseSync(file, { readOnly: true })
    try {
      expect(db.prepare('SELECT COUNT(*) AS n FROM pairing_codes').get()?.n).toBe(1)
    } finally {
      db.close()
    }
  } finally {
    socket.close()
    lock.release()
    tmp.remove()
  }
}, 20000)

it.skipIf(process.platform === 'win32')(
  '另一目录只把数据库链接过来时，离线配对不能绕开原目录的写锁',
  async () => {
    const tmp = tempDir()
    const lock = takeDataLock(tmp.dir, 43331, 'service')
    const file = join(tmp.dir, 'console.db')
    const db = new DatabaseSync(file)
    try {
      db.exec('CREATE TABLE marker(id INTEGER PRIMARY KEY)')
      for (const link of [symlinkSync, linkSync]) {
        const alias = join(tmp.dir, link.name)
        mkdirSync(alias)
        link(file, join(alias, 'console.db'))
        await expect(pair(alias)).rejects.toMatchObject({ code: 1 })
        expect(lock.owns(tmp.dir)).toBe(true)
        expect(db.prepare('SELECT name FROM sqlite_schema').all()).toEqual([{ name: 'marker' }])
        expect(readDataDirLock(alias)).toBeNull()
      }
    } finally {
      db.close()
      lock.release()
      tmp.remove()
    }
  },
  20000,
)
