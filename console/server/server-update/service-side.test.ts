import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { MaintenanceView } from '../../shared/api.ts'
import type { ServerLayout } from './layout.ts'
import { MaintenanceLock } from './maintenance.ts'
import { recoveryInfo, recoveryLanguage, serveRecovery } from './recovery.ts'
import { failedRelease } from './server-updates.ts'
import { type SwitchRecord, writeSwitch } from './switch-record.ts'
import { watchOrphanSwitch } from './watch.ts'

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
  return {
    id: 'r1',
    step,
    from: 'A',
    to: 'B',
    fromDir: 'A',
    toDir: 'B',
    previousDir: null,
    startedAt: 1,
    updatedAt: 1,
    switchedAt: 2,
    backup: join(root, 'data', 'backups', 'update-x'),
    databases: { 'console.db': 5 },
    reason: '插件 editor 没起来',
    verdict: { compatible: false, newer: ['console.db'], missing: [], unreadable: [] },
    outcome: null,
  }
}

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
      writeSwitch(lay.switchFile, record('recovery'))
      await watch.tick()
      await watch.tick()
      expect(spawned).toHaveLength(1)
    } finally {
      watch.stop()
    }
  })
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
    server = await serveRecovery({ port: 0, info, language: recoveryLanguage })
    const address = server.address() as AddressInfo
    expect(address.address).toBe('127.0.0.1')
    const zh = await fetch(`http://127.0.0.1:${address.port}/anything`, { headers: { 'accept-language': 'zh-CN' } })
    expect(zh.status).toBe(503)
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
