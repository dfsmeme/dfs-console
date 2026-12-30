import { execFileSync } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { copyOf } from '@dfs/contracts'
import { publicKeyOf } from '@dfs/updater/envelope'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MaintenanceView } from '../../shared/api.ts'
import { serverUpdateCopy } from '../copy/server-update.ts'
import { detachedRun } from '../service/detached-run.ts'
import { writePointer } from '../service/pointer.ts'
import { reportUpdateStatus } from '../service/update-status.ts'
import type { ServerLayout } from './layout.ts'
import { MaintenanceLock } from './maintenance.ts'
import { recoveryInfo, recoveryLanguage, serveRecovery } from './recovery.ts'
import { RECOVERY_HEADER, recoveryTag } from './recovery-tag.ts'
import { resumeHolder, resumeKey, startResume } from './resume-guard.ts'
import { failedRelease, ServerUpdates } from './server-updates.ts'
import {
  needsHandoff,
  readSwitch,
  type SwitchRecord,
  stepIndex,
  unverifiedReturn,
  writeSwitch,
} from './switch-record.ts'
import { bootResume } from './switcher.ts'
import { canStartForUpdate, takeLock } from './update-lock.ts'
import { resumerCommand, spawnResumer, watchOrphanSwitch } from './watch.ts'

const WAIT = { timeout: 8000 }
let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'dfs-update-side-'))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

function layout(): ServerLayout {
  const stateDir = join(root, 'state')
  return {
    packageRoot: join(root, 'prog', 'versions', 'A'),
    release: 'A',
    edition: 'personal',
    platform: 'linux',
    arch: 'x64',
    prefix: join(root, 'prog'),
    stateDir,
    dataDir: join(root, 'data'),
    unit: 'dfs-iso-0191-side',
    port: 0,
    channel: join(root, 'channel'),
    switchFile: join(stateDir, 'update-switch.json'),
    lockFile: join(stateDir, 'update.lock'),
    logFile: join(stateDir, 'update.log'),
    checkFile: join(stateDir, 'update-check.json'),
    downloads: join(stateDir, 'updates'),
  }
}

function record(step: SwitchRecord['step']): SwitchRecord {
  const recovery = step === 'recovery'
  const failed = recovery || step === 'rolling-back'
  const backup = join(root, 'data', 'backups', 'update-x')
  const reason = failed ? '插件 editor 没起来' : null
  const from = step === 'switched' ? '0.5.0+A' : 'A'
  const to = step === 'switched' ? '0.5.0+B' : 'B'
  return {
    id: 'r1',
    resumeProtocol: 1,
    step,
    from,
    to,
    fromDir: from,
    toDir: to,
    previousDir: null,
    startedAt: 1,
    updatedAt: 3,
    switchedAt: stepIndex(step) >= stepIndex('switched') ? 2 : null,
    backup: stepIndex(step) >= stepIndex('snapshotted') ? backup : null,
    databases: stepIndex(step) >= stepIndex('stopped') ? { 'console.db': 5 } : null,
    reason,
    verdict: failed
      ? { compatible: !recovery, newer: recovery ? ['console.db'] : [], missing: [], unreadable: [] }
      : null,
    outcome: recovery
      ? { kind: 'kept-new', from: 'A', to, reason, at: 3, backups: backup, log: layout().logFile }
      : null,
  }
}

function pointToCandidate(lay: ServerLayout) {
  const { to, from } = record('switched')
  const dir = join(lay.prefix, 'versions', to)
  mkdirSync(lay.packageRoot, { recursive: true })
  for (const release of [from, to]) {
    const root = join(lay.prefix, 'versions', release)
    mkdirSync(root, { recursive: true })
    const [version, build] = release.split('+')
    writeFileSync(
      join(root, 'version.json'),
      JSON.stringify({
        name: 'dfs-console-server',
        version,
        build,
        edition: lay.edition,
        platform: lay.platform,
        arch: lay.arch,
      }),
    )
  }
  writePointer(lay.prefix, 'current', to, 'link')
  writePointer(lay.prefix, 'previous', from, 'link')
  return { ...lay, packageRoot: dir, release: to }
}

describe('跨版启动', () => {
  it('旧命令正常换版时只允许对应候选启动，不移交完成权', () => {
    const lay = pointToCandidate(layout())
    const row = record('switched')
    delete row.resumeProtocol
    writeSwitch(lay.switchFile, row)
    expect(canStartForUpdate(lay, row)).toBe(false)
    writeFileSync(lay.lockFile, JSON.stringify({ pid: process.pid, at: 1 }))
    expect(canStartForUpdate(lay, row)).toBe(true)
    expect(canStartForUpdate({ ...lay, release: 'C' }, row)).toBe(false)
    expect(canStartForUpdate({ ...lay, packageRoot: layout().packageRoot }, row)).toBe(false)
    writePointer(lay.prefix, 'current', row.fromDir, 'link')
    expect(canStartForUpdate(lay, row)).toBe(false)
    writePointer(lay.prefix, 'current', row.toDir, 'link')
    expect(canStartForUpdate(lay, { ...row, toDir: 'C' })).toBe(false)
    expect(canStartForUpdate(lay, { ...row, switchedAt: null })).toBe(false)
    expect(canStartForUpdate(lay, { ...row, resumeProtocol: 2 })).toBe(false)
    expect(takeLock(lay.lockFile)).toEqual({ ok: false, reason: 'handoff' })
    for (const step of ['stopped', 'rolling-back', 'verified', 'recovery'] as const)
      expect(canStartForUpdate(lay, { ...row, step })).toBe(false)
    writeFileSync(lay.lockFile, JSON.stringify({ pid: process.pid, at: 3 }))
    expect(canStartForUpdate(lay, row)).toBe(false)
    writeFileSync(lay.lockFile, '{')
    expect(canStartForUpdate(lay, row)).toBe(false)
    expect(readSwitch(lay.switchFile)).toEqual(row)
    rmSync(lay.lockFile)
    expect(canStartForUpdate(lay, record('switched'))).toBe(true)
    expect(canStartForUpdate(lay, { ...row, step: 'done' })).toBe(true)
  })
  it.each([
    ['prepared', 'startedAt'],
    ['locked', 'previousDir'],
    ['snapshotted', 'backup'],
    ['stopped', 'databases'],
    ['switched', 'switchedAt'],
    ['verified', 'updatedAt'],
    ['rolling-back', 'verdict'],
    ['recovery', 'outcome'],
  ] as const)('%s 缺少 %s 不接管', (step, field) => {
    const lay = layout()
    const row = record(step)
    expect(needsHandoff(lay.switchFile, row)).toBe(false)
    writeSwitch(lay.switchFile, { ...row, [field]: undefined })
    expect(needsHandoff(lay.switchFile, readSwitch(lay.switchFile))).toBe(true)
    expect(takeLock(lay.lockFile, { layout: lay })).toEqual({ ok: false, reason: 'handoff' })
    expect(existsSync(lay.lockFile)).toBe(false)
  })

  it('管理器查询出错仍展示接续归属，不把未知状态当作回退失败', async () => {
    const lay = pointToCandidate(layout())
    const lines: string[] = []
    const log = (line: string) => lines.push(line)
    const denied = async () => {
      throw new Error('denied')
    }
    const row: SwitchRecord = { ...record('switched'), step: 'verified' }
    writeSwitch(lay.switchFile, row)
    writePointer(lay.prefix, 'current', row.from, 'link')
    await expect(reportUpdateStatus(lay.stateDir, lay, log, denied)).rejects.toThrow('denied')
    expect(lines).toEqual([expect.stringContaining('verified'), expect.stringContaining('dfs-console status')])
    expect(readSwitch(lay.switchFile)).toEqual(row)
    lines.length = 0
    writeSwitch(lay.switchFile, record('rolling-back'))
    await expect(reportUpdateStatus(lay.stateDir, lay, log, denied)).rejects.toThrow('denied')
    expect(lines).toEqual([expect.stringContaining('rolling-back')])
    lines.length = 0
    await reportUpdateStatus(lay.stateDir, lay, log, async () => ({ ours: false }))
    expect(lines).toEqual([expect.stringContaining('rolling-back'), expect.stringContaining(lay.logFile)])
  })

  it.each(['rolled-back', 'not-installed'] as const)('旧版的 %s 不能证明服务就绪', (kind) => {
    const row = record('done')
    row.outcome = { kind, from: 'A', to: 'B', at: 1, reason: null, log: null, backups: null }
    expect(unverifiedReturn(row)).toBe(false)
    expect(unverifiedReturn({ ...row, startedAt: 2 })).toBe(true)
    expect(unverifiedReturn({ ...row, to: 'C' })).toBe(true)
    delete row.resumeProtocol
    expect(unverifiedReturn(row)).toBe(true)
    row.outcome.kind = 'installed'
    expect(unverifiedReturn(row)).toBe(false)
  })
})

describe('维护锁', () => {
  it('开、关都发事件；等进行中的写请求做完，超时回 false', async () => {
    let writing = 1
    const views: (MaintenanceView | null)[] = []
    const lock = new MaintenanceLock({ writing: () => writing, publish: (view) => views.push(view), now: () => 7 })
    expect(lock.locked).toBe(false)
    lock.begin('update', 'B')
    expect(lock.locked).toBe(true)
    expect(await lock.drain(150)).toBe(false)
    setTimeout(() => {
      writing = 0
    }, 50)
    expect(await lock.drain(2000)).toBe(true)
    lock.end()
    lock.end()
    expect(views).toEqual([{ reason: 'update', to: 'B', since: 7 }, null])
  })
})

describe('换版进程不在了', () => {
  it('启动命令到登记进程号之间也算正在接续，发起失败可重新判断', () => {
    const lay = layout()
    const row = record('stopped')
    writeSwitch(lay.switchFile, row)
    const launch = () => {
      expect(resumeHolder(lay.lockFile)).toBe('busy')
      throw new Error('ENOENT')
    }
    expect(() => startResume(lay.lockFile, lay.switchFile, resumeKey(row), launch)).toThrow('ENOENT')
    expect(resumeHolder(lay.lockFile)).toBeNull()
    expect(readSwitch(lay.switchFile)).toEqual(row)
  })
  it('监视进程正写派发记录时不阻塞观察，退出后从头算两次空闲', async () => {
    const lay = layout()
    writeSwitch(lay.switchFile, record('stopped'))
    const spawn = vi.fn(async () => ({ ok: true, out: '' }))
    const watch = watchOrphanSwitch({ layout: lay, log: vi.fn(), spawn, intervalMs: 60_000 })
    const db = new DatabaseSync(`${lay.lockFile}.resume.sqlite`)
    try {
      db.exec('CREATE TABLE running (id INTEGER PRIMARY KEY, pid INTEGER NOT NULL)')
      await watch.tick()
      db.exec('BEGIN EXCLUSIVE')
      await watch.tick()
      await watch.tick()
      db.exec('ROLLBACK')
      await watch.tick()
      expect(spawn).not.toHaveBeenCalled()
      await watch.tick()
      expect(spawn).toHaveBeenCalledTimes(1)
    } finally {
      db.close()
      watch.stop()
    }
  })
  it('真实派发失败就记录一次，不会循环提交', async () => {
    const lay = layout()
    const log = vi.fn()
    const spawn = vi.fn(async () => ({ ok: false, out: 'ENOENT' }))
    writeSwitch(lay.switchFile, record('stopped'))
    const watch = watchOrphanSwitch({ layout: lay, log, spawn, intervalMs: 60_000 })
    try {
      for (let i = 0; i < 7; i++) await watch.tick()
      expect(spawn).toHaveBeenCalledTimes(1)
      expect(log).toHaveBeenCalledTimes(1)
      expect(log).toHaveBeenCalledWith(expect.stringContaining('ENOENT'))
      expect(readSwitch(lay.switchFile)).toEqual(record('stopped'))
    } finally {
      watch.stop()
    }
  })
  it.each(['旧事务', '候选错位'])('%s即使连续空闲也不派发，保留记录并只提示一次', async (reason) => {
    const lay = layout()
    const row = record('switched')
    if (reason === '旧事务') delete row.resumeProtocol
    writeSwitch(lay.switchFile, row)
    const spawn = vi.fn(async () => ({ ok: true, out: '' }))
    const log = vi.fn()
    const watch = watchOrphanSwitch({ layout: lay, log, spawn, intervalMs: 60_000 })
    try {
      for (let i = 0; i < 4; i++) await watch.tick()
      expect(spawn).not.toHaveBeenCalled()
      expect(log).toHaveBeenCalledTimes(1)
      expect(log).toHaveBeenCalledWith(expect.stringContaining(lay.switchFile))
      expect(readSwitch(lay.switchFile)).toEqual(row)
    } finally {
      watch.stop()
    }
  })
  it('记录开着、没人拿锁，连着两次就交给续跑的进程，只交一次；恢复模式不管', async () => {
    const lay = layout()
    mkdirSync(lay.stateDir, { recursive: true })
    const spawned: string[][] = []
    const watch = watchOrphanSwitch({
      layout: lay,
      log: () => {},
      spawn: async (_unit, command) => {
        spawned.push(command)
        return { ok: true, out: '' }
      },
      intervalMs: 60_000,
    })
    try {
      await watch.tick()
      expect(spawned).toEqual([])
      writeSwitch(lay.switchFile, record('locked'))
      writeFileSync(lay.lockFile, JSON.stringify({ pid: process.pid, at: 1 }))
      await watch.tick()
      await watch.tick()
      expect(spawned).toEqual([])
      rmSync(lay.lockFile)
      await watch.tick()
      await watch.tick()
      await watch.tick()
      expect(spawned).toHaveLength(1)
      expect(spawned[0]?.slice(1)).toEqual(['update', '--resume', '--prefix', lay.prefix])
      writeSwitch(lay.switchFile, record('stopped'))
      await watch.tick()
      expect(spawned).toHaveLength(1)
      pointToCandidate(lay)
      writeSwitch(lay.switchFile, record('switched'))
      await watch.tick()
      expect(spawned).toHaveLength(1)
      await watch.tick()
      expect(spawned).toHaveLength(2)
      writeSwitch(lay.switchFile, record('locked'))
      await watch.tick()
      await watch.tick()
      expect(spawned).toHaveLength(2)
      writeSwitch(lay.switchFile, record('recovery'))
      await watch.tick()
      await watch.tick()
      expect(spawned).toHaveLength(2)
    } finally {
      watch.stop()
    }
  })
})

function waitingCommand(lay: ServerLayout, code: number) {
  const command = join(lay.packageRoot, 'bin', 'dfs-console')
  mkdirSync(join(lay.packageRoot, 'bin'), { recursive: true })
  writeFileSync(
    command,
    [
      '#!/bin/sh',
      'echo dispatch >> "$0.count"',
      'i=0',
      'while test ! -f "$0.go" && test $i -lt 250; do /bin/sleep 0.02; i=$((i+1)); done',
      `exit ${code}`,
    ].join('\n'),
    { mode: 0o700 },
  )
  return command
}

function passThroughSystemdRun() {
  writeFileSync(
    join(root, 'systemd-run'),
    '#!/bin/sh\nwhile :; do case "$1" in --*) shift;; *) break;; esac; done\n"$@" </dev/null >/dev/null 2>&1 &\n',
    { mode: 0o700 },
  )
}

function registrationCleared(lay: ServerLayout) {
  const db = new DatabaseSync(`${lay.lockFile}.resume.sqlite`, { readOnly: true })
  try {
    expect(db.prepare('SELECT pid FROM running').all()).toEqual([])
    expect(db.prepare('SELECT ticket FROM claim').all()).toEqual([])
  } finally {
    db.close()
  }
}

function detachedLeft() {
  const all = execFileSync('/bin/ps', ['-A', '-ww', '-o', 'args='], { encoding: 'utf8', maxBuffer: 1 << 26 })
  return all.split('\n').filter((line) => line.includes(root))
}

describe.skipIf(process.platform === 'win32')('自动续跑', { timeout: 30_000 }, () => {
  afterEach(async () => {
    vi.unstubAllEnvs()
    await vi.waitFor(() => expect(detachedLeft()).toEqual([]), WAIT)
  })
  it.each(['linux', 'darwin'] as const)('%s 启动命令未取锁时不并发，早退后观察器只接续一次', async (platform) => {
    const lay = { ...layout(), platform }
    const command = waitingCommand(lay, 37)
    mkdirSync(join(lay.prefix, 'versions', 'B'))
    const candidate = join(lay.prefix, 'versions', 'B', 'version.json')
    writeFileSync(candidate, 'candidate')
    passThroughSystemdRun()
    vi.stubEnv('PATH', root)
    const row = record('stopped')
    writeSwitch(lay.switchFile, row)
    const log = vi.fn()
    const deps = { layout: lay, log }
    const watch = watchOrphanSwitch({ ...deps, intervalMs: 60_000 })
    const dispatches = () => readFileSync(`${command}.count`, 'utf8').trim().split('\n')
    const failures = () => readFileSync(lay.logFile, 'utf8').match(/exit 37/g)
    try {
      await bootResume(deps, row, spawnResumer(lay))
      await vi.waitFor(() => expect(dispatches()).toHaveLength(1), WAIT)
      await watch.tick()
      await watch.tick()
      await watch.tick()
      expect(dispatches()).toHaveLength(1)
      writeFileSync(`${command}.go`, '')
      await vi.waitFor(() => expect(failures()).toHaveLength(1), WAIT)
      await vi.waitFor(() => registrationCleared(lay), WAIT)
      await watch.tick()
      writeFileSync(lay.lockFile, JSON.stringify({ pid: process.pid, at: 1 }))
      await watch.tick()
      await watch.tick()
      rmSync(lay.lockFile)
      await watch.tick()
      expect(dispatches()).toHaveLength(1)
      await watch.tick()
      await vi.waitFor(() => expect(failures()).toHaveLength(2), WAIT)
      for (let i = 0; i < 5; i++) await watch.tick()
      expect(dispatches()).toHaveLength(2)
      expect(readSwitch(lay.switchFile)).toEqual(row)
      expect(readFileSync(candidate, 'utf8')).toBe('candidate')
      expect(log).not.toHaveBeenCalled()
    } finally {
      writeFileSync(`${command}.go`, '')
      watch.stop()
    }
  })
  it.each(['linux', 'darwin'] as const)(
    '%s 命令在途或已写退出日志但登记未删时都不算空闲、不派发，删掉后连着两次空闲才接续一次',
    async (platform) => {
      const lay = { ...layout(), platform }
      const command = waitingCommand(lay, 37)
      passThroughSystemdRun()
      vi.stubEnv('PATH', root)
      const row = record('stopped')
      writeSwitch(lay.switchFile, row)
      const run = detachedRun(platform)
      let attempts = 0
      const log = vi.fn()
      const watch = watchOrphanSwitch({
        layout: lay,
        log,
        intervalMs: 60_000,
        spawn: (...args) => {
          attempts++
          return run(...args)
        },
      })
      const dispatches = () => readFileSync(`${command}.count`, 'utf8').trim().split('\n')
      const failures = () => readFileSync(lay.logFile, 'utf8').match(/exit 37/g)
      try {
        await spawnResumer(lay)(row)
        await vi.waitFor(() => expect(resumeHolder(lay.lockFile)).toBeGreaterThan(0), WAIT)
        for (let i = 0; i < 3; i++) await watch.tick()
        expect(attempts).toBe(0)
        const hold = new DatabaseSync(`${lay.lockFile}.resume.sqlite`)
        try {
          hold.exec('BEGIN EXCLUSIVE')
          writeFileSync(`${command}.go`, '')
          await vi.waitFor(() => expect(failures()).toHaveLength(1), WAIT)
          for (let i = 0; i < 3; i++) await watch.tick()
          expect(resumeHolder(lay.lockFile)).toBe('busy')
          expect(attempts).toBe(0)
        } finally {
          if (hold.isTransaction) hold.exec('ROLLBACK')
          hold.close()
        }
        await vi.waitFor(() => registrationCleared(lay), WAIT)
        await watch.tick()
        expect(attempts).toBe(0)
        await watch.tick()
        expect(attempts).toBe(1)
        await vi.waitFor(() => expect(failures()).toHaveLength(2), WAIT)
        for (let i = 0; i < 5; i++) await watch.tick()
        expect(attempts).toBe(1)
        expect(dispatches()).toHaveLength(2)
        expect(readSwitch(lay.switchFile)).toEqual(row)
        expect(log).not.toHaveBeenCalled()
      } finally {
        writeFileSync(`${command}.go`, '')
        watch.stop()
      }
    },
  )
  it('复核临时遇到换版锁，放开后重新观察两次，实际接续仍只有一次', async () => {
    const lay = { ...layout(), platform: 'darwin' }
    const command = waitingCommand(lay, 37)
    vi.stubEnv('PATH', root)
    writeFileSync(`${command}.go`, '')
    writeSwitch(lay.switchFile, record('stopped'))
    const run = detachedRun(lay.platform)
    let attempts = 0
    const log = vi.fn()
    const watch = watchOrphanSwitch({
      layout: lay,
      log,
      intervalMs: 60_000,
      spawn: async (...args) => {
        if (++attempts !== 1) return run(...args)
        const lock = takeLock(lay.lockFile)
        if (!lock.ok) throw new Error('fixture lock failed')
        try {
          return await run(...args)
        } finally {
          lock.release()
        }
      },
    })
    try {
      await watch.tick()
      await watch.tick()
      expect(attempts).toBe(1)
      expect(existsSync(`${command}.count`)).toBe(false)
      await watch.tick()
      expect(attempts).toBe(1)
      await watch.tick()
      await vi.waitFor(() => expect(readFileSync(lay.logFile, 'utf8')).toContain('exit 37'), WAIT)
      for (let i = 0; i < 4; i++) await watch.tick()
      expect(attempts).toBe(2)
      expect(readFileSync(`${command}.count`, 'utf8')).toBe('dispatch\n')
      expect(log).not.toHaveBeenCalled()
    } finally {
      watch.stop()
    }
  })

  it('Linux 临时单元受理后才复核，已有命令提前退出时仍能独立接续', async () => {
    const lay = layout()
    const command = waitingCommand(lay, 37)
    const manager = join(root, 'systemd-run')
    writeFileSync(
      manager,
      [
        '#!/bin/sh',
        'while :; do case "$1" in --*) shift;; *) break;; esac; done',
        'echo accepted >> "$0.count"',
        '(',
        'i=0',
        'while test ! -f "$0.go" && test $i -lt 250; do /bin/sleep 0.02; i=$((i+1)); done',
        '"$@"',
        'echo returned >> "$0.results"',
        ') </dev/null >/dev/null 2>&1 &',
      ].join('\n'),
      { mode: 0o700 },
    )
    vi.stubEnv('PATH', root)
    const row = record('stopped')
    writeSwitch(lay.switchFile, row)
    const log = vi.fn()
    const watch = watchOrphanSwitch({ layout: lay, log, intervalMs: 60_000 })
    try {
      for (let i = 0; i < 4; i++) await watch.tick()
      expect(readFileSync(`${manager}.count`, 'utf8')).toBe('accepted\n')
      expect(existsSync(`${command}.count`)).toBe(false)
      await spawnResumer({ ...lay, platform: 'darwin' })(row)
      await vi.waitFor(() => expect(readFileSync(`${command}.count`, 'utf8')).toBe('dispatch\n'), WAIT)
      writeFileSync(`${manager}.go`, '')
      await vi.waitFor(() => expect(readFileSync(`${manager}.results`, 'utf8')).toBe('returned\n'), WAIT)
      writeFileSync(`${command}.go`, '')
      await vi.waitFor(() => expect(readFileSync(lay.logFile, 'utf8')).toContain('exit 37'), WAIT)
      await vi.waitFor(() => registrationCleared(lay), WAIT)
      await watch.tick()
      expect(readFileSync(`${manager}.count`, 'utf8')).toBe('accepted\n')
      await watch.tick()
      await vi.waitFor(() => expect(readFileSync(`${manager}.results`, 'utf8')).toBe('returned\nreturned\n'), WAIT)
      for (let i = 0; i < 5; i++) await watch.tick()
      expect(readFileSync(`${manager}.count`, 'utf8')).toBe('accepted\naccepted\n')
      expect(readFileSync(`${command}.count`, 'utf8')).toBe('dispatch\ndispatch\n')
      expect(readFileSync(lay.logFile, 'utf8').match(/exit 37/g)).toHaveLength(2)
      expect(readSwitch(lay.switchFile)).toEqual(row)
      expect(log).not.toHaveBeenCalled()
    } finally {
      writeFileSync(`${manager}.go`, '')
      writeFileSync(`${command}.go`, '')
      watch.stop()
    }
  })
  it('登记清理长时间遇忙也先记一条受控退出日志，失效登记不妨碍后续接续', async () => {
    const lay = { ...layout(), platform: 'darwin' }
    const command = waitingCommand(lay, 37)
    vi.stubEnv('PATH', root)
    const row = record('stopped')
    writeSwitch(lay.switchFile, row)
    await spawnResumer(lay)(row)
    const db = new DatabaseSync(`${lay.lockFile}.resume.sqlite`)
    try {
      db.exec('BEGIN EXCLUSIVE')
      writeFileSync(`${command}.go`, '')
      await vi.waitFor(() => expect(readFileSync(lay.logFile, 'utf8')).toContain('exit 37'), WAIT)
      await new Promise((done) => setTimeout(done, 1350))
      expect(db.prepare('SELECT pid FROM running').get()?.pid).toBeGreaterThan(0)
    } finally {
      db.close()
    }
    expect(resumeHolder(lay.lockFile)).toBeNull()
    expect(readFileSync(lay.logFile, 'utf8').match(/exit 37/g)).toHaveLength(1)
    expect(readSwitch(lay.switchFile)).toEqual(row)
  })
  it('两个入口同时请求时只派一个，已经结束的步骤不再派发', async () => {
    const lay = { ...layout(), platform: 'darwin' }
    const command = waitingCommand(lay, 0)
    vi.stubEnv('PATH', root)
    const row = record('stopped')
    writeSwitch(lay.switchFile, row)
    const deps = { layout: lay, log: vi.fn() }
    const resume = spawnResumer(lay)
    const watch = watchOrphanSwitch({ ...deps, intervalMs: 60_000 })
    try {
      await Promise.all([bootResume(deps, row, resume), resume(row)])
      await vi.waitFor(() => expect(readFileSync(`${command}.count`, 'utf8')).toBe('dispatch\n'), WAIT)
      expect(resumeHolder(lay.lockFile)).toBeGreaterThan(0)
      writeSwitch(lay.switchFile, record('done'))
      writeFileSync(`${command}.go`, '')
      await vi.waitFor(() => expect(resumeHolder(lay.lockFile)).toBeNull(), WAIT)
      await watch.tick()
      await watch.tick()
      await resume(row)
      expect(readFileSync(`${command}.count`, 'utf8')).toBe('dispatch\n')
      expect(deps.log).not.toHaveBeenCalled()
    } finally {
      writeFileSync(`${command}.go`, '')
      watch.stop()
    }
  })
  for (const source of ['boot', 'watch']) {
    it(`${source} 成功派发后命令提前退出，只记录退出码和续跑提示`, async () => {
      const lay = layout()
      lay.platform = 'darwin'
      const command = join(lay.packageRoot, 'bin', 'dfs-console')
      mkdirSync(join(lay.packageRoot, 'bin'), { recursive: true })
      writeFileSync(command, '#!/bin/sh\necho dispatch >> "$0.count"\necho private-output >&2\nexit 37\n', {
        mode: 0o700,
      })
      vi.stubEnv('PATH', root)
      const deps = { layout: lay, log: () => {} }
      const row = record('stopped')
      writeSwitch(lay.switchFile, row)
      if (source === 'boot') await bootResume(deps, row, spawnResumer(lay))
      else {
        const watch = watchOrphanSwitch({ ...deps, intervalMs: 60000 })
        try {
          await watch.tick()
          await watch.tick()
          await watch.tick()
        } finally {
          watch.stop()
        }
      }
      await vi.waitFor(() => expect(readFileSync(lay.logFile, 'utf8')).toContain('exit 37'), WAIT)
      const line = readFileSync(lay.logFile, 'utf8')
      expect(line).toContain('update --resume')
      expect(line).not.toContain('private-output')
      expect(readFileSync(`${command}.count`, 'utf8')).toBe('dispatch\n')
      expect(readSwitch(lay.switchFile)).toEqual(row)
    })
    it.each(['stopped', 'rolling-back'] as const)(
      `%s 从 ${source} 独立调起自己的命令，启动失败保留事务`,
      async (step) => {
        const lay = layout()
        lay.platform = 'darwin'
        const old = lay.packageRoot
        lay.packageRoot = join(lay.prefix, 'versions', 'B')
        mkdirSync(join(old, 'bin'), { recursive: true })
        mkdirSync(join(lay.packageRoot, 'bin'), { recursive: true })
        writeFileSync(join(old, 'bin', 'dfs-console'), '#!/bin/sh\nexit 0\n', { mode: 0o700 })
        vi.stubEnv('PATH', root)
        const log: string[] = []
        const deps = { layout: lay, log: (message: string) => log.push(message) }
        const row = record(step)
        writeSwitch(lay.switchFile, row)
        const dispatch = async () => {
          if (source === 'boot') return bootResume(deps, row, spawnResumer(lay))
          const watch = watchOrphanSwitch({ ...deps, intervalMs: 60000 })
          try {
            await watch.tick()
            await watch.tick()
            await watch.tick()
          } finally {
            watch.stop()
          }
        }
        if (source === 'boot') await expect(dispatch()).rejects.toThrow('update --resume')
        else {
          await dispatch()
          expect(log).toEqual([expect.stringContaining('update --resume')])
        }
        expect(readSwitch(lay.switchFile)).toEqual(row)
        const marker = join(lay.packageRoot, 'bin', 'dfs-console.attempt')
        writeFileSync(join(lay.packageRoot, 'bin', 'dfs-console'), '#!/bin/sh\nprintf "%s\\n" "$@" >> "$0.attempt"\n', {
          mode: 0o700,
        })
        log.length = 0
        await dispatch()
        await vi.waitFor(
          () =>
            expect(readFileSync(marker, 'utf8').trim().split('\n')).toEqual([
              'update',
              '--resume',
              '--prefix',
              lay.prefix,
            ]),
          WAIT,
        )
        expect(log).toEqual([])
        expect(readSwitch(lay.switchFile)).toEqual(row)
      },
    )
  }
})

it('前版命令仍在时也由发现中断的版本来核验，不交给旧安装续跑', () => {
  const lay = layout()
  mkdirSync(join(lay.packageRoot, 'bin'), { recursive: true })
  writeFileSync(join(lay.packageRoot, 'bin', 'dfs-console'), 'previous')
  lay.packageRoot = join(lay.prefix, 'versions', 'B')
  expect(resumerCommand(lay)[0]).toBe(join(lay.packageRoot, 'bin', 'dfs-console'))
})

describe('恢复模式页', () => {
  let server: Server | null = null

  afterEach(() => {
    server?.close()
    server = null
  })

  it('只在本机回 503，写明哪个库、备份、日志和手动恢复的命令', async () => {
    const lay = layout()
    const info = recoveryInfo(record('recovery'), lay)
    expect(info.databases).toEqual([join(lay.dataDir, 'console.db')])
    const tag = recoveryTag('switch', 'owner')
    server = await serveRecovery({ port: 0, info, language: recoveryLanguage, tag })
    const address = server.address() as AddressInfo
    expect(address.address).toBe('127.0.0.1')
    const zh = await fetch(`http://127.0.0.1:${address.port}/anything`, { headers: { 'accept-language': 'zh-CN' } })
    expect(zh.status).toBe(503)
    expect(zh.headers.get(RECOVERY_HEADER)).toBe(tag)
    const html = await zh.text()
    for (const text of [join(lay.dataDir, 'console.db'), info.backup as string, lay.logFile, '--leave-recovery'])
      expect(html).toContain(text)
    const en = await fetch(`http://127.0.0.1:${address.port}/`, { headers: { 'accept-language': 'en-US' } })
    expect(await en.text()).toContain('lang="en"')
  })
})

describe('没换上的那一版', () => {
  it('换回或停在恢复模式的那一版记下来，装上了的不记', () => {
    const base = { from: 'A', to: 'B', at: 1, reason: null, backups: null, log: null }
    expect(failedRelease({ ...base, kind: 'rolled-back' })).toBe('B')
    expect(failedRelease({ ...base, kind: 'kept-new' })).toBe('B')
    expect(failedRelease({ ...base, kind: 'installed' })).toBeNull()
    expect(failedRelease(null)).toBeNull()
  })
})

describe('发布版的服务包', () => {
  it('不查通道，写明要装新版服务包；不读旧试用包留下的记录', () => {
    const lay = { ...layout(), edition: 'release' }
    mkdirSync(join(lay.stateDir, 'trial-0123abcd'), { recursive: true })
    const left = join(lay.stateDir, 'trial-check.json')
    writeFileSync(left, '{"seen":{"sequence":9999999999,"digest":"x"}}')
    mkdirSync(lay.packageRoot, { recursive: true })
    const publicKey = publicKeyOf(generateKeyPairSync('ed25519').privateKey)
    writeFileSync(join(lay.packageRoot, 'server-keys.json'), JSON.stringify({ keys: [{ publicKey }] }))
    expect(new ServerUpdates({ ...lay, edition: 'personal' }, () => {}).updater).not.toBeNull()
    const updates = new ServerUpdates(lay, () => {})
    expect(updates.updater).toBeNull()
    expect(updates.problem).toBe(copyOf(serverUpdateCopy).noChannel)
    expect(readFileSync(left, 'utf8')).toContain('9999999999')
    expect(existsSync(join(lay.stateDir, 'trial-0123abcd'))).toBe(true)
  })
})
