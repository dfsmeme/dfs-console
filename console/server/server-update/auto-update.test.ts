import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { IdleReason } from '@dfs/contracts/desktop'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MaintenanceView } from '../../shared/api.ts'
import { AutoUpdate, type ReadyRelease, readAutoUpdate, writeAutoUpdate } from './auto-update.ts'
import type { ServerLayout } from './layout.ts'
import { MaintenanceLock } from './maintenance.ts'
import { type SwitchRecord, writeSwitch } from './switch-record.ts'

const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime()

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'dfs-auto-update-'))
  vi.useFakeTimers({ now: at(16, 12) })
})

afterEach(() => {
  vi.useRealTimers()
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
    unit: 'dfs-iso-0191-auto',
    port: 0,
    channel: join(root, 'channel'),
    switchFile: join(stateDir, 'update-switch.json'),
    lockFile: join(stateDir, 'update.lock'),
    logFile: join(stateDir, 'update.log'),
    checkFile: join(stateDir, 'update-check.json'),
    trialCheckFile: join(stateDir, 'trial-check.json'),
    downloads: join(stateDir, 'updates'),
  }
}

function setup(options: { ready?: () => ReadyRelease | null; idle?: () => IdleReason[]; verify?: () => boolean } = {}) {
  const views: (MaintenanceView | null)[] = []
  const runs: string[][] = []
  const idleCalls: boolean[] = []
  const lock = new MaintenanceLock({ writing: () => 0, publish: (view) => views.push(view) })
  const auto = new AutoUpdate({
    layout: layout(),
    ready: options.ready ?? (() => ({ version: 'B', confirm: false })),
    verify: async () => options.verify?.() ?? true,
    idle: async () => {
      idleCalls.push(lock.locked)
      return options.idle?.() ?? []
    },
    lock,
    run: async (_unit, command) => {
      runs.push(command)
      return { ok: true, out: '' }
    },
    log: () => {},
    onChange: () => {},
    settleMs: 1000,
    watchMs: 60_000,
  })
  return { auto, lock, views, runs, idleCalls }
}

async function runUntil(time: number) {
  await vi.advanceTimersByTimeAsync(time - Date.now())
}

describe('常驻主机的自动安装', () => {
  it('默认关、03:00 起 2 小时；设置存在状态目录，主机上改了服务重读', () => {
    const { auto } = setup()
    expect(auto.maintenance.state()).toMatchObject({ enabled: false, startHour: 3, hours: 2, available: true })
    writeAutoUpdate(layout(), { enabled: true, startHour: 13 })
    auto.reload()
    expect(auto.maintenance.state()).toMatchObject({ enabled: true, startHour: 13 })
    expect(readAutoUpdate(layout())).toEqual({ enabled: true, startHour: 13 })
  })

  it('要确认的版本、换不上的那一版、换版进行中都不算有要装的', () => {
    let ready: ReadyRelease | null = { version: 'B', confirm: true }
    const { auto, lock } = setup({ ready: () => ready })
    expect(auto.pending()).toBeNull()
    ready = { version: 'B', confirm: false }
    expect(auto.pending()).toEqual({ version: 'B' })
    lock.begin('update', 'B')
    expect(auto.pending()).toBeNull()
    lock.end()
    const record: SwitchRecord = {
      id: 'r',
      step: 'locked',
      from: 'A',
      to: 'B',
      fromDir: 'A',
      toDir: 'B',
      previousDir: null,
      startedAt: 1,
      updatedAt: 1,
      switchedAt: null,
      backup: null,
      databases: null,
      reason: null,
      verdict: null,
      outcome: null,
    }
    writeSwitch(layout().switchFile, record)
    expect(auto.pending()).toBeNull()
    writeSwitch(layout().switchFile, {
      ...record,
      step: 'done',
      outcome: { kind: 'rolled-back', from: 'A', to: 'B', at: 1, reason: 'x', backups: null, log: null },
    })
    expect(auto.pending()).toBeNull()
  })

  it('时段里空着：先上锁通知页面，锁着再查一次空闲和包，都过了才另起换版进程', async () => {
    const { auto, lock, views, runs, idleCalls } = setup()
    writeAutoUpdate(layout(), { enabled: true, startHour: 3 })
    auto.reload()
    auto.start()
    await runUntil(at(17, 3, 1))
    expect(views).toEqual([{ reason: 'update', to: 'B', since: at(17, 3) }])
    expect(idleCalls).toEqual([false, false, true])
    expect(runs).toEqual([
      [join(layout().packageRoot, 'bin', 'dfs-console'), 'update', '--scheduled', '--prefix', join(root, 'prog')],
    ])
    expect(lock.locked).toBe(true)
    auto.stop()
  })

  it('锁上后变忙：立刻放锁，记原因，10 分钟后再看', async () => {
    const { auto, lock, views, runs } = setup({ idle: () => (lock.locked ? ['activity'] : []) })
    writeAutoUpdate(layout(), { enabled: true, startHour: 3 })
    auto.reload()
    auto.start()
    await runUntil(at(17, 3, 1))
    expect(runs).toEqual([])
    expect(lock.locked).toBe(false)
    expect(views.at(-1)).toBeNull()
    expect(auto.maintenance.state()).toMatchObject({ lastBlock: 'activity', last: null })
    await runUntil(at(17, 3, 11))
    expect(views.filter(Boolean)).toHaveLength(2)
    auto.stop()
  })

  it('换版进程起来后没动静：过一阵放开锁、记包的原因', async () => {
    const { auto, lock } = setup()
    writeAutoUpdate(layout(), { enabled: true, startHour: 3 })
    auto.reload()
    auto.start()
    await runUntil(at(17, 3, 1))
    expect(lock.locked).toBe(true)
    await runUntil(at(17, 3, 2) + 60_000)
    expect(lock.locked).toBe(false)
    expect(auto.maintenance.state().lastBlock).toBe('package')
    auto.stop()
  })

  it('新版起来时换版还没收尾：换版进程收尾放锁后才记成上次维护', async () => {
    const { auto } = setup()
    writeAutoUpdate(layout(), { enabled: true, startHour: 3 })
    auto.reload()
    auto.start()
    await runUntil(at(17, 3, 1))
    auto.stop()
    const record: SwitchRecord = {
      id: 'r',
      step: 'switched',
      from: 'A',
      to: 'B',
      fromDir: 'A',
      toDir: 'B',
      previousDir: null,
      startedAt: at(17, 3, 1),
      updatedAt: at(17, 3, 1),
      switchedAt: at(17, 3, 1),
      backup: null,
      databases: null,
      reason: null,
      verdict: null,
      outcome: null,
    }
    writeSwitch(layout().switchFile, record)
    const { auto: restarted } = setup()
    expect(restarted.maintenance.state()).toMatchObject({ last: null })
    const done = at(17, 3, 2)
    writeSwitch(layout().switchFile, {
      ...record,
      step: 'done',
      outcome: { kind: 'installed', from: 'A', to: 'B', at: done, reason: null, backups: null, log: null },
    })
    restarted.refresh()
    expect(restarted.maintenance.state()).toMatchObject({ last: { from: 'A', to: 'B', at: done } })
  })

  it('换版进程在停服务前变忙放弃：记原因、不算维护过；连着 3 晚忙就写已顺延 3 晚', async () => {
    const busy: IdleReason[] = ['upload']
    const { auto } = setup({ idle: () => busy })
    writeAutoUpdate(layout(), { enabled: true, startHour: 3 })
    auto.reload()
    auto.start()
    auto.abandon('unsaved')
    expect(auto.maintenance.state()).toMatchObject({ lastBlock: 'unsaved', last: null })
    await runUntil(at(17, 5))
    await runUntil(at(18, 5))
    await runUntil(at(19, 5))
    expect(auto.maintenance.state()).toMatchObject({
      deferredNights: 3,
      lastBlock: 'upload',
      lastBlockAt: at(19, 4, 50),
    })
    auto.stop()
  })
})
