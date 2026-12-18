import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, linkSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resumeHolder, startResume } from './resume-guard.ts'
import { lockHolder, takeLock } from './update-lock.ts'

let root: string
let file: string
let transaction: string
const key = 'fixture:stopped'
const source = new URL('./update-lock.ts', import.meta.url).href

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'dfs-update-lock-'))
  file = join(root, 'update.lock')
  transaction = join(root, 'update-switch.json')
  writeFileSync(
    transaction,
    JSON.stringify({
      id: 'fixture',
      resumeProtocol: 1,
      step: 'stopped',
      from: 'A',
      to: 'B',
      fromDir: 'A',
      toDir: 'B',
      previousDir: null,
      startedAt: 1,
      updatedAt: 2,
      switchedAt: null,
      backup: join(root, 'backup'),
      databases: {},
      reason: null,
      verdict: null,
      outcome: null,
    }),
  )
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('换版命令共用准入', () => {
  it.each([undefined, 2])('旧版或未知接续协议 %s 不争锁、不登记、不改记录', (resumeProtocol) => {
    const original = JSON.parse(readFileSync(transaction, 'utf8'))
    const row = JSON.stringify({ ...original, resumeProtocol })
    writeFileSync(transaction, row)
    const owner = JSON.stringify({ pid: process.pid, at: 1 })
    writeFileSync(file, owner)
    const ino = statSync(file).ino
    const refused = { ok: false, reason: 'handoff' }
    expect(takeLock(file)).toEqual(refused)
    expect(takeLock(file, { timeout: 0 })).toEqual(refused)
    expect(takeLock(file, { resume: { file: transaction, key } })).toEqual(refused)
    expect(takeLock(file, { resume: { file: transaction, key }, ticket: 'late' })).toEqual(refused)
    expect(existsSync(`${file}.resume.sqlite`)).toBe(false)
    const launch = vi.fn(() => {
      throw new Error('unexpected launch')
    })
    expect(startResume(file, transaction, key, launch)).toBeNull()
    expect(launch).not.toHaveBeenCalled()
    expect(statSync(file).ino).toBe(ino)
    expect(readFileSync(file, 'utf8')).toBe(owner)
    expect(readFileSync(transaction, 'utf8')).toBe(row)
    rmSync(file)
    expect(takeLock(file)).toEqual(refused)
    expect(startResume(file, transaction, key, launch)).toBeNull()
    expect(existsSync(file)).toBe(false)
    writeFileSync(transaction, JSON.stringify({ ...original, step: 'done', resumeProtocol: undefined }))
    const next = takeLock(file)
    expect(next.ok).toBe(true)
    if (next.ok) next.release()
  })

  it('无法读取的事务不当作首次换版', () => {
    writeFileSync(transaction, '{')
    expect(takeLock(file)).toEqual({ ok: false, reason: 'handoff' })
    expect(readFileSync(transaction, 'utf8')).toBe('{')
    expect(existsSync(file)).toBe(false)
  })

  it('独立进程刚创建空锁时，另一命令和观察器都不能接管', async () => {
    const child = spawn(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `
      import fs from 'node:fs'
      import {syncBuiltinESMExports} from 'node:module'
      const [file,source] = process.argv.slice(1)
      const create = fs.openSync
      fs.openSync = (path,...args) => {
        const fd = create(path,...args)
        if (path === file && args[0] === 'wx') {
          for(let i=0; i<400 && !fs.existsSync(file+'.go'); i++) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,10)
        }
        return fd
      }
      syncBuiltinESMExports()
      const {takeLock} = await import(source)
      const lock = takeLock(file)
      if (!lock.ok) process.exit(3)
      lock.release()
    `,
        file,
        source,
      ],
      { stdio: 'ignore' },
    )
    const exit = once(child, 'exit')
    try {
      await vi.waitFor(() => expect(statSync(file).size).toBe(0))
      const ino = statSync(file).ino
      expect(lockHolder(file)).toBe('unknown')
      expect(resumeHolder(file)).toBe('busy')
      expect(takeLock(file, { timeout: 0 })).toEqual({ ok: false, reason: 'busy' })
      expect(statSync(file).ino).toBe(ino)
    } finally {
      writeFileSync(`${file}.go`, '')
      expect((await exit)[0]).toBe(0)
    }
    expect(existsSync(file)).toBe(false)
  })
  it.each([
    '',
    '{',
    '{}',
    '{"pid":0,"at":1}',
    '{"pid":123}',
    '{"pid":123,"at":1,"id":"bad"}',
    '{"pid":123,"at":1,"other":1}',
  ])('锁不完整或格式不明时保留原件 %s', (text) => {
    writeFileSync(file, text)
    const ino = statSync(file).ino
    expect(lockHolder(file)).toBe('unknown')
    expect(takeLock(file)).toEqual({ ok: false, reason: 'unknown' })
    expect(statSync(file).ino).toBe(ino)
    expect(readFileSync(file, 'utf8')).toBe(text)
  })
  it('完整旧锁只在进程确已退出后可接管，多链接不动', () => {
    const pid = spawnSync(process.execPath, ['-e', '']).pid
    expect(pid).toBeGreaterThan(0)
    writeFileSync(file, JSON.stringify({ pid, at: 1 }))
    linkSync(file, join(root, 'other'))
    expect(takeLock(file)).toEqual({ ok: false, reason: 'unknown' })
    rmSync(join(root, 'other'))
    const lock = takeLock(file)
    expect(lock.ok).toBe(true)
    if (lock.ok) lock.release()
  })
  it('释放时不删内容相同的另一份锁，也不删同进程后取的锁', () => {
    const first = takeLock(file)
    expect(first.ok).toBe(true)
    if (!first.ok) return
    renameSync(file, `${file}.old`)
    writeFileSync(file, readFileSync(`${file}.old`))
    first.release()
    expect(existsSync(file)).toBe(true)
    rmSync(file)
    const next = takeLock(file)
    first.release()
    expect(next.ok).toBe(true)
    expect(existsSync(file)).toBe(true)
    if (next.ok) next.release()
  })
  it('旧退出回调不能清除进程号相同的新登记', async () => {
    const registration = startResume(file, transaction, key, () =>
      spawn(process.execPath, ['-e', ''], { stdio: 'ignore' }),
    )
    if (!registration || registration === 'busy') throw new Error('missing registration')
    await once(registration.child, 'exit')
    const db = new DatabaseSync(`${file}.resume.sqlite`)
    try {
      db.exec("UPDATE claim SET ticket = 'replacement' WHERE id = 1")
      registration.release()
      expect(db.prepare('SELECT pid FROM running').get()?.pid).toBe(registration.child.pid)
      expect(db.prepare('SELECT ticket FROM claim').get()?.ticket).toBe('replacement')
    } finally {
      db.close()
    }
  })
  it('监视进程在登记提交前中断，已启动的子进程没有准入资格', async () => {
    let exit: Promise<unknown[]> | undefined
    expect(() =>
      startResume(file, transaction, key, (ticket) => {
        const child = spawn(
          process.execPath,
          [
            '--input-type=module',
            '-e',
            `
        const [source,file,record,key,ticket] = process.argv.slice(1)
        const {takeLock} = await import(source)
        const lock = takeLock(file,{ticket,resume:{file:record,key}})
        process.exit(!lock.ok && lock.reason === 'unclaimed' ? 0 : 4)
      `,
            source,
            file,
            transaction,
            key,
            ticket,
          ],
          { stdio: 'ignore' },
        )
        exit = once(child, 'exit')
        throw new Error('interrupted')
      }),
    ).toThrow('interrupted')
    expect((await exit)?.[0]).toBe(0)
    expect(existsSync(file)).toBe(false)
    const manual = takeLock(file)
    expect(manual.ok).toBe(true)
    if (manual.ok) manual.release()
  })
})
