import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  linkSync,
  lstatSync,
  readdirSync,
  readFileSync,
  renameSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { DATA_DIR_LOCK_FILE } from '@dfs/contracts/desktop'
import { afterEach, describe, expect, it } from 'vitest'
import {
  acquireDataDirLock,
  launchCommand,
  lockState,
  OWNER_GUARD,
  readDataDirLock,
  uncertainLockMessage,
} from './data-dir-lock.ts'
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

function leaveInterrupted(dir: string) {
  execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      [
        "import {acquireDataDirLock} from './data-dir-lock.ts'",
        `const result=acquireDataDirLock(${JSON.stringify(dir)},${JSON.stringify(MINE)})`,
        'if (!result.ok) process.exit(1)',
      ].join('\n'),
    ],
    { cwd: new URL('.', import.meta.url) },
  )
}

describe('数据目录的锁', () => {
  it.each(['', '-wal', '-journal', '-shm'])('只有异常互斥文件 %s 时状态说明路径，保留原件并拒绝启动', (suffix) => {
    const dir = scratchDir()
    const file = join(dir, OWNER_GUARD + suffix)
    writeFileSync(file, 'invalid')
    const ino = lstatSync(file).ino
    expect(lockState(dir)).toBe('unknown')
    expect(uncertainLockMessage(dir)).toContain(file)
    expect(acquireDataDirLock(dir, MINE)).toMatchObject({ ok: false, unsafe: true })
    expect(lstatSync(file).ino).toBe(ino)
    expect(readFileSync(file, 'utf8')).toBe('invalid')
    expect(existsSync(join(dir, DATA_DIR_LOCK_FILE))).toBe(false)
    if (suffix) expect(existsSync(join(dir, OWNER_GUARD))).toBe(false)
  })

  it.each(['已释放', '强退', '不兼容'])('外部 WAL 格式的互斥库（%s）只提示，不补边文件也不覆盖', (mode) => {
    const dir = scratchDir()
    if (mode === '强退') leaveInterrupted(dir)
    else {
      const held = acquireDataDirLock(dir, MINE)
      expect(held.ok).toBe(true)
      if (held.ok) held.release()
    }
    const file = join(dir, OWNER_GUARD)
    const db = new DatabaseSync(file)
    try {
      db.exec('PRAGMA journal_mode=WAL')
      if (mode === '不兼容') db.exec('DROP TABLE console_owner')
    } finally {
      db.close()
    }
    const snapshot = () =>
      readdirSync(dir, { recursive: true, encoding: 'utf8' }).map((name) => {
        const path = join(dir, name)
        const stat = lstatSync(path)
        return [name, stat.ino, stat.mtimeMs, stat.isFile() ? readFileSync(path) : null]
      })
    const initial = snapshot()
    const state = lockState(dir)
    expect(snapshot()).toEqual(initial)
    expect(state).toBe('unknown')
    expect(uncertainLockMessage(dir)).toContain(file)
    expect(acquireDataDirLock(dir, MINE)).toMatchObject({ ok: false, unsafe: true })
    expect(snapshot()).toEqual(initial)
  })

  it('查询本进程活动锁后，外部进程仍拿不到互斥库的写锁', () => {
    const dir = scratchDir()
    const held = acquireDataDirLock(dir, MINE)
    expect(held.ok).toBe(true)
    if (!held.ok) return
    const probe = () =>
      execFileSync(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          [
            "import {DatabaseSync} from 'node:sqlite'",
            'const db=new DatabaseSync(process.argv[1])',
            "try {db.exec('BEGIN IMMEDIATE');console.log('free')} catch(e){if(e.errcode!==5)throw e;console.log('busy')} finally{db.close()}",
          ].join('\n'),
          join(dir, OWNER_GUARD),
        ],
        { encoding: 'utf8' },
      ).trim()
    try {
      expect(lockState(dir)).toBe('active')
      expect(probe()).toBe('busy')
    } finally {
      held.release()
    }
    expect(lockState(dir)).toBe('free')
    expect(probe()).toBe('free')
  })

  it('没人占着时占上，退出时放开', () => {
    const dir = scratchDir()
    const lock = acquireDataDirLock(dir, MINE)
    expect(lock.ok).toBe(true)
    expect(lockState(dir)).toBe('active')
    expect(readDataDirLock(dir)).toMatchObject({ pid: process.pid, port: 9013, kind: 'desktop' })
    if (lock.ok) lock.release()
    expect(readDataDirLock(dir)).toBeNull()
    expect(lockState(dir)).toBe('free')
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

  it('进程消失或旧版只写了一部分锁时不抢占', () => {
    for (const text of [JSON.stringify({ pid: 4242, port: 9010 }), 'garbage']) {
      const dir = scratchDir()
      writeFileSync(join(dir, DATA_DIR_LOCK_FILE), text)
      const lock = acquireDataDirLock(dir, MINE, () => false)
      expect(lock).toMatchObject({ ok: false, unsafe: true })
      expect(readFileSync(join(dir, DATA_DIR_LOCK_FILE), 'utf8')).toBe(text)
    }
  })

  it('判断旧进程是否还活着时，旧版接走了锁，不能删掉它的新锁', () => {
    const dir = scratchDir()
    const file = join(dir, DATA_DIR_LOCK_FILE)
    writeFileSync(file, JSON.stringify({ pid: 4242 }))
    const result = acquireDataDirLock(dir, MINE, () => {
      writeFileSync(file, JSON.stringify({ pid: 5252 }))
      return false
    })
    expect(result.ok).toBe(false)
    expect(readDataDirLock(dir)?.pid).toBe(5252)
  })

  it.skipIf(process.platform === 'win32')('别名指向同一份锁，重复释放不能删除新一轮的锁', () => {
    const dir = scratchDir()
    const alias = join(dir, 'alias')
    symlinkSync(dir, alias)
    const first = acquireDataDirLock(dir, MINE)
    expect(first.ok).toBe(true)
    expect(acquireDataDirLock(alias, MINE).ok).toBe(false)
    if (!first.ok) return
    first.release()
    const next = acquireDataDirLock(alias, MINE)
    expect(next.ok).toBe(true)
    first.release()
    expect(readDataDirLock(dir)?.instanceId).not.toBe(first.instanceId)
    expect(readDataDirLock(dir)?.pid).toBe(process.pid)
    if (next.ok) next.release()
  })

  it('新版进程来不及释放时，新程序拿到互斥锁才接续', () => {
    const dir = scratchDir()
    leaveInterrupted(dir)
    expect(lockState(dir)).toBe('interrupted')
    const prior = readDataDirLock(dir)
    expect(prior?.instanceId).toBeTruthy()
    const lock = acquireDataDirLock(dir, MINE)
    expect(lock.ok).toBe(true)
    if (!lock.ok) return
    expect(lock.instanceId).not.toBe(prior?.instanceId)
    lock.release()
  })

  it.each([
    '字段残缺',
    'UUID 无效',
    '非法类型',
    '改写命令',
    '替换记录',
    '替换互斥库',
    '缺失互斥库',
    '空互斥库',
    '记录硬链接',
    '互斥库硬链接',
  ])('不能接管或替换来源不明的锁（%s）', (change) => {
    const dir = scratchDir()
    leaveInterrupted(dir)
    const file = join(dir, DATA_DIR_LOCK_FILE, 'owner.json')
    const guard = join(dir, OWNER_GUARD)
    const record = JSON.parse(readFileSync(file, 'utf8'))
    const { pid, startedAt, instanceId } = record
    const backup = join(dir, 'original')
    if (change === '字段残缺') writeFileSync(file, JSON.stringify({ pid, startedAt, instanceId }))
    if (change === 'UUID 无效') writeFileSync(file, JSON.stringify({ ...record, instanceId: '-'.repeat(36) }))
    if (change === '非法类型')
      writeFileSync(file, JSON.stringify({ ...record, port: '12', command: false, cwd: 0, kind: 'other' }))
    if (change === '改写命令') writeFileSync(file, JSON.stringify({ ...record, command: 'different' }))
    if (change === '替换记录' || change === '替换互斥库') {
      const path = change === '替换记录' ? file : guard
      renameSync(path, backup)
      copyFileSync(backup, path)
    }
    if (change === '缺失互斥库') unlinkSync(guard)
    if (change === '空互斥库') writeFileSync(guard, '')
    if (change === '记录硬链接') linkSync(file, backup)
    if (change === '互斥库硬链接') linkSync(guard, backup)
    const snapshot = (path: string) => (existsSync(path) ? [lstatSync(path).ino, readFileSync(path)] : null)
    const original = [snapshot(file), snapshot(guard)]
    expect(readDataDirLock(dir)?.pid).toBe(pid)
    expect(lockState(dir)).toBe('unknown')
    expect(acquireDataDirLock(dir, MINE)).toMatchObject({ ok: false, unsafe: true })
    expect([snapshot(file), snapshot(guard)]).toEqual(original)
  })

  it('旧程序延迟删锁和最终覆盖都失败，新程序不能因 PID 误判抢走活锁', () => {
    const dir = scratchDir()
    const lock = acquireDataDirLock(dir, MINE)
    expect(lock.ok).toBe(true)
    if (!lock.ok) return
    try {
      const path = join(dir, DATA_DIR_LOCK_FILE)
      expect(() => unlinkSync(path)).toThrow()
      expect(() => writeFileSync(path, 'legacy')).toThrow()
      expect(acquireDataDirLock(dir, MINE, () => false).ok).toBe(false)
      expect(readDataDirLock(dir)?.instanceId).toBe(lock.instanceId)
    } finally {
      lock.release()
    }
  })

  it('别人的锁不替它删', () => {
    const dir = scratchDir()
    const lock = acquireDataDirLock(dir, MINE)
    writeFileSync(join(dir, DATA_DIR_LOCK_FILE, 'owner.json'), JSON.stringify({ pid: 4242 }))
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
