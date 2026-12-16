import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { IdleReason, MaintenanceBlock, UpdateOutcome } from '@dfs/contracts/desktop'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Maintenance, nextWindow, windowAt, writeMaintenance } from './maintenance.ts'

const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime()
const MINUTE = 60_000

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'maintenance-'))
  vi.useFakeTimers({ now: at(16, 12) })
})

afterEach(() => {
  vi.useRealTimers()
  rmSync(dir, { recursive: true, force: true })
})

function setup(
  options: {
    idle?: () => IdleReason[]
    verify?: () => boolean
    pending?: () => { version: string } | null
    available?: () => boolean
    install?: () => boolean | MaintenanceBlock
  } = {},
) {
  const calls = { idle: 0, verify: 0, install: 0, changes: 0 }
  const logs: string[] = []
  const make = () =>
    new Maintenance({
      settingsFile: join(dir, 'update-settings.json'),
      recordFile: join(dir, 'maintenance.json'),
      current: '0.1.0',
      timeZone: 'Asia/Shanghai',
      available: options.available ?? (() => true),
      pending: options.pending ?? (() => ({ version: '0.2.0' })),
      idle: async () => {
        calls.idle++
        return options.idle?.() ?? []
      },
      verify: async () => {
        calls.verify++
        return options.verify?.() ?? true
      },
      install: async () => {
        calls.install++
        return options.install?.() ?? true
      },
      onChange: () => calls.changes++,
      onLog: (line) => logs.push(line),
    })
  return { make, calls, logs }
}

async function runUntil(time: number) {
  await vi.advanceTimersByTimeAsync(time - Date.now())
}

describe('凌晨维护的时段', () => {
  it('按本机时间从整点开始两小时，结束那一刻不算', () => {
    expect(windowAt(at(16, 3, 30), 3)).toEqual({ start: at(16, 3), end: at(16, 5) })
    expect(windowAt(at(16, 4, 59), 3)).toEqual({ start: at(16, 3), end: at(16, 5) })
    expect(windowAt(at(16, 5), 3)).toBeNull()
    expect(windowAt(at(16, 2, 59), 3)).toBeNull()
  })

  it('跨午夜的时段算到前一天开始的那一段', () => {
    expect(windowAt(at(17, 0, 30), 23)).toEqual({ start: at(16, 23), end: at(17, 1) })
    expect(nextWindow(at(16, 5), 3)).toEqual({ start: at(17, 3), end: at(17, 5) })
    expect(nextWindow(at(16, 2), 3)).toEqual({ start: at(16, 3), end: at(16, 5) })
  })
})

describe('凌晨维护', () => {
  it('默认关，开始时间默认 03:00、时长 2 小时；改了存起来', () => {
    const { make } = setup()
    const first = make()
    expect(first.state()).toMatchObject({ enabled: false, startHour: 3, hours: 2, deferredNights: 0, last: null })
    first.set({ enabled: true, startHour: 4 })
    expect(make().state()).toMatchObject({ enabled: true, startHour: 4 })
    const saved = JSON.parse(readFileSync(join(dir, 'update-settings.json'), 'utf8'))
    expect(saved.maintenance).toEqual({ enabled: true, startHour: 4 })
  })

  it('没打开、或者档位不是自动下载并安装时什么都不做', async () => {
    let available = false
    const { make, calls } = setup({ available: () => available })
    const maintenance = make()
    maintenance.start()
    await runUntil(at(16, 3, 30) + 24 * 60 * MINUTE)
    expect(calls.idle).toBe(0)
    maintenance.set({ enabled: true })
    await runUntil(at(17, 4))
    expect(calls.idle).toBe(0)
    expect(maintenance.state().available).toBe(false)
    available = true
    expect(maintenance.state().available).toBe(true)
    maintenance.stop()
  })

  it('时段里空着就核对包、再查一次空闲，都过了才装，记下这一次', async () => {
    const { make, calls, logs } = setup()
    const maintenance = make()
    maintenance.set({ enabled: true })
    maintenance.start()
    await runUntil(at(17, 2, 59))
    expect(calls.idle).toBe(0)
    await runUntil(at(17, 3))
    expect(calls).toMatchObject({ idle: 2, verify: 1, install: 1 })
    expect(logs).toEqual(['维护时段：主机空着，装 v0.2.0'])
    const record = JSON.parse(readFileSync(join(dir, 'maintenance.json'), 'utf8'))
    expect(record.attempt).toEqual({ at: at(17, 3), from: '0.1.0', to: '0.2.0' })
    maintenance.stop()
  })

  it('装完下次打开核验通过：写上次维护，顺延清零', async () => {
    const { make } = setup()
    const before = make()
    before.set({ enabled: true })
    before.start()
    await runUntil(at(17, 3))
    before.stop()
    const after = make()
    const outcome: UpdateOutcome = {
      kind: 'installed',
      from: '0.1.0',
      to: '0.2.0',
      at: at(17, 3, 2),
      reason: null,
      backups: null,
      log: null,
    }
    after.outcome(outcome)
    expect(after.state()).toMatchObject({ last: { at: at(17, 3, 2), from: '0.1.0', to: '0.2.0' }, deferredNights: 0 })
  })

  it('装了但新版启动失败换回：写原因，不算维护过', async () => {
    const { make } = setup()
    const before = make()
    before.set({ enabled: true })
    before.start()
    await runUntil(at(17, 3))
    before.stop()
    const after = make()
    after.outcome({
      kind: 'rolled-back',
      from: '0.1.0',
      to: '0.2.0',
      at: at(17, 3, 3),
      reason: '服务退出了',
      backups: null,
      log: null,
    })
    expect(after.state()).toMatchObject({ last: null, lastBlock: 'rolled-back' })
  })

  it('启动时读到的旧结果不算，只认比这次维护新的', async () => {
    const { make } = setup()
    const maintenance = make()
    const old: UpdateOutcome = {
      kind: 'installed',
      from: '0.0.9',
      to: '0.1.0',
      at: at(10, 9),
      reason: null,
      backups: null,
      log: null,
    }
    maintenance.outcome(old, false)
    expect(maintenance.state().last).toBeNull()
  })

  it('忙就不装，每 10 分钟再看；时段过了算顺延一晚', async () => {
    let busy: IdleReason[] = ['turn']
    const { make, calls, logs } = setup({ idle: () => busy })
    const maintenance = make()
    maintenance.set({ enabled: true })
    maintenance.start()
    await runUntil(at(17, 3))
    expect(calls).toMatchObject({ idle: 1, verify: 0, install: 0 })
    expect(logs).toEqual(['维护时段：这次不装，有对话在跑，10 分钟后再看'])
    await runUntil(at(17, 3, 10))
    expect(calls.idle).toBe(2)
    await runUntil(at(17, 4, 50))
    expect(calls.idle).toBe(12)
    expect(maintenance.state().deferredNights).toBe(0)
    await runUntil(at(17, 5))
    expect(calls.idle).toBe(12)
    expect(maintenance.state()).toMatchObject({ deferredNights: 1, lastBlock: 'turn', lastBlockAt: at(17, 4, 50) })
    busy = ['activity']
    await runUntil(at(18, 5))
    await runUntil(at(19, 5))
    expect(maintenance.state()).toMatchObject({ deferredNights: 3, lastBlock: 'activity' })
    busy = []
    await runUntil(at(20, 3))
    expect(calls.install).toBe(1)
    maintenance.stop()
  })

  it('核对包前空着、停服务前变忙就不装', async () => {
    let checks = 0
    const { make, calls } = setup({ idle: () => (++checks === 2 ? ['upload'] : []) })
    const maintenance = make()
    maintenance.set({ enabled: true })
    maintenance.start()
    await runUntil(at(17, 3))
    expect(calls).toMatchObject({ idle: 2, verify: 1, install: 0 })
    expect(maintenance.state().lastBlock).toBe('upload')
    maintenance.stop()
  })

  it('包核对不过不装，写原因', async () => {
    const { make, calls } = setup({ verify: () => false })
    const maintenance = make()
    maintenance.set({ enabled: true })
    maintenance.start()
    await runUntil(at(17, 3))
    expect(calls).toMatchObject({ verify: 1, install: 0 })
    expect(maintenance.state().lastBlock).toBe('package')
    maintenance.stop()
  })

  it('没有要装的新版不算顺延，之前顺延的清零', async () => {
    let pending: { version: string } | null = { version: '0.2.0' }
    const { make, calls } = setup({ idle: () => ['render'], pending: () => pending })
    const maintenance = make()
    maintenance.set({ enabled: true })
    maintenance.start()
    await runUntil(at(18, 5))
    expect(maintenance.state().deferredNights).toBe(2)
    pending = null
    const before = calls.idle
    await runUntil(at(19, 5))
    expect(calls.idle).toBe(before)
    expect(maintenance.state().deferredNights).toBe(0)
    maintenance.stop()
  })

  it('程序没开着也照样算顺延：下次读到时段已经过了', async () => {
    const { make } = setup({ idle: () => ['write'] })
    const first = make()
    first.set({ enabled: true })
    first.start()
    await runUntil(at(17, 3, 30))
    first.stop()
    await runUntil(at(17, 12))
    expect(make().state()).toMatchObject({ deferredNights: 1, lastBlock: 'write' })
  })

  it('在时段里打开就马上看一次', async () => {
    vi.setSystemTime(at(17, 3, 25))
    const { make, calls } = setup()
    const maintenance = make()
    maintenance.start()
    maintenance.set({ enabled: true })
    await vi.advanceTimersByTimeAsync(0)
    expect(calls.install).toBe(1)
    maintenance.stop()
  })

  it('装的一方拿锁后再查变忙：放下这一次，记原因，10 分钟后再看', async () => {
    let answer: boolean | MaintenanceBlock = 'unsaved'
    const { make, calls } = setup({ install: () => answer })
    const maintenance = make()
    maintenance.set({ enabled: true })
    maintenance.start()
    await runUntil(at(17, 3))
    expect(calls.install).toBe(1)
    expect(maintenance.state()).toMatchObject({ lastBlock: 'unsaved', lastBlockAt: at(17, 3) })
    const record = JSON.parse(readFileSync(join(dir, 'maintenance.json'), 'utf8'))
    expect(record.attempt).toBeNull()
    answer = true
    await runUntil(at(17, 3, 10))
    expect(calls.install).toBe(2)
    maintenance.stop()
  })

  it('换版进程在停服务前变忙放下：记原因、不算这一次', async () => {
    const { make } = setup()
    const maintenance = make()
    maintenance.set({ enabled: true })
    maintenance.start()
    await runUntil(at(17, 3))
    maintenance.abandon('activity')
    expect(maintenance.state()).toMatchObject({ lastBlock: 'activity', last: null })
    expect(JSON.parse(readFileSync(join(dir, 'maintenance.json'), 'utf8')).attempt).toBeNull()
    await runUntil(at(17, 5))
    expect(maintenance.state().deferredNights).toBe(1)
    maintenance.stop()
  })

  it('别的进程改了设置文件，重读后照新的来', async () => {
    const { make, calls } = setup()
    const maintenance = make()
    maintenance.start()
    writeMaintenance(join(dir, 'update-settings.json'), { enabled: true, startHour: 13 })
    maintenance.reload()
    expect(maintenance.state()).toMatchObject({ enabled: true, startHour: 13 })
    await runUntil(at(16, 13))
    expect(calls.install).toBe(1)
    maintenance.stop()
  })
})
