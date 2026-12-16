import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { StoredRelease } from '@dfs/updater/check-record'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ControlReply } from '../control-socket.ts'
import { makeWritable } from '../service/install.ts'
import type { HealthReport } from './health.ts'
import type { ServerLayout } from './layout.ts'
import { readSwitch, type SwitchRecord, writeSwitch } from './switch-record.ts'
import { BusyError, bootResume, leaveRecovery, resume, runSwitch, type SwitchDeps, SwitchError } from './switcher.ts'

const OLD = '0.5.0+20261216T000000Z.aaaa'
const NEW = '0.5.0+20261217T000000Z.bbbb'

let root: string

function versionJson(release: string) {
  const [version, build] = release.split('+')
  return JSON.stringify({ name: 'dfs-console-server', version, build, edition: 'personal' })
}

function makeDb(file: string, version: number) {
  mkdirSync(join(file, '..'), { recursive: true })
  const db = new DatabaseSync(file)
  db.exec(`CREATE TABLE IF NOT EXISTS t (x); PRAGMA user_version = ${version}`)
  db.close()
}

function userVersion(file: string) {
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    return (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
  } finally {
    db.close()
  }
}

function packageFile(release: string) {
  const staging = join(root, 'staging', release)
  mkdirSync(join(staging, 'dfs-console-server'), { recursive: true })
  writeFileSync(join(staging, 'dfs-console-server', 'version.json'), versionJson(release))
  const file = join(root, `${release}.tar.zst`)
  execFileSync('tar', ['--zstd', '-cf', file, '-C', staging, 'dfs-console-server'])
  const bytes = readFileSync(file)
  return {
    file,
    release: {
      version: release,
      notes: '',
      url: file,
      publishedAt: null,
      migration: null,
      package: {
        platform: 'linux',
        arch: 'x64',
        kind: 'server',
        name: basename(file),
        url: file,
        size: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      },
    } as StoredRelease,
  }
}

function layout(): ServerLayout {
  const stateDir = join(root, 'state')
  return {
    packageRoot: join(root, 'prog', 'versions', OLD),
    release: OLD,
    prefix: join(root, 'prog'),
    stateDir,
    dataDir: join(root, 'data'),
    unit: 'dfs-iso-0191-test',
    port: 9018,
    channel: join(root, 'channel'),
    switchFile: join(stateDir, 'update-switch.json'),
    lockFile: join(stateDir, 'update.lock'),
    logFile: join(stateDir, 'update.log'),
    checkFile: join(stateDir, 'update-check.json'),
    downloads: join(stateDir, 'updates'),
  }
}

interface Fake {
  deps: SwitchDeps
  log: string[]
  calls: string[]
  state: { active: boolean; running: string | null; maintenance: boolean }
  onStart: (running: string) => void
  late: string[]
}

function fakeDeps(prepared: { release: StoredRelease | null; file: string | null }, health?: () => HealthReport): Fake {
  const lay = layout()
  const fake: Fake = {
    log: [],
    calls: [],
    state: { active: true, running: OLD, maintenance: false },
    onStart: () => {},
    late: [],
    deps: undefined as unknown as SwitchDeps,
  }
  const current = () => basename(readlinkSync(join(lay.prefix, 'current')))
  fake.deps = {
    layout: lay,
    log: (line) => fake.log.push(line),
    systemctl: async (args) => {
      fake.calls.push(args.join(' '))
      if (args[0] === 'is-active') return { ok: fake.state.active, out: fake.state.active ? 'active' : 'inactive' }
      if (args[0] === 'stop') fake.state = { active: false, running: null, maintenance: false }
      if (args[0] === 'start') {
        fake.state = { active: true, running: current(), maintenance: false }
        fake.onStart(current())
      }
      return { ok: true, out: '' }
    },
    control: async <T>(path: string, body?: unknown): Promise<ControlReply<T>> => {
      fake.calls.push(body === undefined ? `control ${path}` : `control ${path} ${JSON.stringify(body)}`)
      if (!fake.state.active) return { ok: false, reason: 'absent', message: 'absent' }
      if (path === 'update-prepare') return { ok: true, value: { ...prepared, error: null } as T }
      if (path === 'maintenance-begin') {
        fake.state.maintenance = true
        return { ok: true, value: { reasons: [], drained: true } as T }
      }
      if (path === 'maintenance-check') return { ok: true, value: { reasons: fake.late } as T }
      if (path === 'maintenance-end') {
        fake.state.maintenance = false
        return { ok: true, value: { ok: true } as T }
      }
      if (path === 'health')
        return {
          ok: true,
          value: (health?.() ?? {
            release: fake.state.running ?? '',
            plugins: [{ id: 'editor', state: 'running', reason: null }],
            databases: [{ name: 'console.db', version: 1, error: null }],
          }) as T,
        }
      return { ok: false, reason: 'failed', message: path }
    },
    pageStatus: async () => 200,
    prepareHere: async () => ({ ...prepared, error: null }),
    blockingText: (reasons) => reasons.join(', '),
    verifyTimeoutMs: 300,
  }
  return fake
}

function installOld() {
  const lay = layout()
  mkdirSync(join(lay.prefix, 'versions', OLD), { recursive: true })
  writeFileSync(join(lay.prefix, 'versions', OLD, 'version.json'), versionJson(OLD))
  symlinkSync(join('versions', OLD), join(lay.prefix, 'current'))
  mkdirSync(lay.stateDir, { recursive: true })
  makeDb(join(lay.dataDir, 'console.db'), 5)
  makeDb(join(lay.dataDir, 'data', 'editor', 'editor.db'), 2)
}

function linkOf(name: 'current' | 'previous') {
  try {
    return basename(readlinkSync(join(layout().prefix, name)))
  } catch {
    return null
  }
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'dfs-switch-'))
  installOld()
})

afterEach(() => {
  if (existsSync(root)) makeWritable(root)
  rmSync(root, { recursive: true, force: true })
})

describe('换版', () => {
  it('上维护锁、拍快照、停旧版、换 current、新版核验通过后放开写入，旧版本留一份', async () => {
    const pkg = packageFile(NEW)
    const fake = fakeDeps(pkg)
    mkdirSync(layout().downloads, { recursive: true })
    writeFileSync(join(layout().downloads, basename(pkg.file)), 'x')
    const outcome = await runSwitch(fake.deps, { confirm: false })
    expect(outcome?.kind).toBe('installed')
    expect(linkOf('current')).toBe(NEW)
    expect(linkOf('previous')).toBe(OLD)
    expect(fake.state.maintenance).toBe(false)
    expect(existsSync(layout().downloads)).toBe(false)
    const record = readSwitch(layout().switchFile) as SwitchRecord
    expect(record.step).toBe('done')
    expect(record.databases).toEqual({ 'console.db': 5, 'data/editor/editor.db': 2 })
    expect(existsSync(join(record.backup as string, 'console.db'))).toBe(true)
    expect(existsSync(join(record.backup as string, 'data', 'editor', 'editor.db'))).toBe(true)
    const order = fake.calls.filter((call) => /maintenance|stop|^start/.test(call))
    expect(order).toEqual([
      `control maintenance-begin {"to":"${NEW}"}`,
      'stop dfs-iso-0191-test.service',
      'start --no-block dfs-iso-0191-test.service',
      'control maintenance-end',
    ])
  })

  it('已是最新就不动', async () => {
    const fake = fakeDeps({ release: null, file: null })
    expect(await runSwitch(fake.deps, { confirm: false })).toBeNull()
    expect(readSwitch(layout().switchFile)).toBeNull()
    expect(linkOf('current')).toBe(OLD)
  })

  it('包和清单对不上就不换', async () => {
    const pkg = packageFile(NEW)
    writeFileSync(pkg.file, 'tampered')
    const fake = fakeDeps(pkg)
    await expect(runSwitch(fake.deps, { confirm: false })).rejects.toThrow(SwitchError)
    expect(linkOf('current')).toBe(OLD)
    expect(fake.calls).not.toContain('control maintenance-begin')
  })

  it('不可逆的迁移要在主机上加 --confirm 才换', async () => {
    const pkg = packageFile(NEW)
    pkg.release.irreversible = true
    pkg.release.migration = '库升到 6，旧版本读不了'
    const fake = fakeDeps(pkg)
    await expect(runSwitch(fake.deps, { confirm: false })).rejects.toThrow(/库升到 6/)
    expect(linkOf('current')).toBe(OLD)
    expect(await runSwitch(fakeDeps(pkg).deps, { confirm: true })).toMatchObject({ kind: 'installed' })
  })

  it('主机在忙就放开维护锁、不换', async () => {
    const pkg = packageFile(NEW)
    const fake = fakeDeps(pkg)
    const control = fake.deps.control
    fake.deps.control = async <T>(path: string, body?: unknown, timeout?: number): Promise<ControlReply<T>> =>
      path === 'maintenance-begin'
        ? { ok: true, value: { reasons: ['turn', 'activity'], drained: true } as T }
        : control<T>(path, body, timeout)
    await expect(runSwitch(fake.deps, { confirm: false })).rejects.toThrow(/turn/)
    expect(fake.calls).toContain('control maintenance-end')
    expect(linkOf('current')).toBe(OLD)
    expect(readSwitch(layout().switchFile)?.step).toBe('done')
  })

  it('自动安装：拿锁时有人在用也不换，告诉服务原因', async () => {
    const pkg = packageFile(NEW)
    const fake = fakeDeps(pkg)
    const control = fake.deps.control
    fake.deps.control = async <T>(path: string, body?: unknown, timeout?: number): Promise<ControlReply<T>> =>
      path === 'maintenance-begin'
        ? { ok: true, value: { reasons: ['activity'], drained: true } as T }
        : control<T>(path, body, timeout)
    await expect(runSwitch(fake.deps, { confirm: false, auto: true })).rejects.toThrow(BusyError)
    expect(fake.calls).toContain('control maintenance-end {"block":"activity"}')
    expect(linkOf('current')).toBe(OLD)
  })

  it('自动安装：停服务前那一刻变忙，放锁、删掉这次的快照、不换，上次换版的结果留着', async () => {
    const earlier = {
      kind: 'installed' as const,
      from: 'A',
      to: OLD,
      at: 1,
      reason: null,
      backups: null,
      log: null,
    }
    writeSwitch(layout().switchFile, {
      id: 'r0',
      step: 'done',
      from: 'A',
      to: OLD,
      fromDir: 'A',
      toDir: OLD,
      previousDir: null,
      startedAt: 1,
      updatedAt: 1,
      switchedAt: 1,
      backup: null,
      databases: null,
      reason: null,
      verdict: null,
      outcome: earlier,
    })
    const pkg = packageFile(NEW)
    const fake = fakeDeps(pkg)
    fake.late = ['unsaved']
    await expect(runSwitch(fake.deps, { confirm: false, auto: true })).rejects.toThrow(BusyError)
    const order = fake.calls.filter((call) => /maintenance|stop|^start/.test(call))
    expect(order).toEqual([
      `control maintenance-begin {"to":"${NEW}"}`,
      'control maintenance-check',
      'control maintenance-end {"block":"unsaved"}',
    ])
    expect(linkOf('current')).toBe(OLD)
    expect(fake.state.active).toBe(true)
    const record = readSwitch(layout().switchFile) as SwitchRecord
    expect(record).toMatchObject({ step: 'done', outcome: earlier })
    expect(existsSync(record.backup as string)).toBe(false)
  })

  it('自动安装：空着就照常换，停服务前再查一次', async () => {
    const pkg = packageFile(NEW)
    const fake = fakeDeps(pkg)
    expect(await runSwitch(fake.deps, { confirm: false, auto: true })).toMatchObject({ kind: 'installed' })
    const order = fake.calls.filter((call) => /maintenance|stop|^start/.test(call))
    expect(order.slice(0, 3)).toEqual([
      `control maintenance-begin {"to":"${NEW}"}`,
      'control maintenance-check',
      'stop dfs-iso-0191-test.service',
    ])
  })

  it('自动安装从不换要确认的版本，给了 --confirm 也不换', async () => {
    const pkg = packageFile(NEW)
    pkg.release.permission = '要读摄像头'
    const fake = fakeDeps(pkg)
    await expect(runSwitch(fake.deps, { confirm: true, auto: true })).rejects.toThrow(/要读摄像头/)
    expect(fake.calls.some((call) => call.startsWith('control maintenance-begin'))).toBe(false)
    expect(linkOf('current')).toBe(OLD)
  })

  it('新版起不来、库没动：自动换回旧版，删掉新版目录', async () => {
    const pkg = packageFile(NEW)
    const fake = fakeDeps(pkg, () => ({ release: OLD, plugins: [], databases: [] }))
    const seenByOld: (string | undefined)[] = []
    fake.onStart = (running) => {
      if (running === OLD) seenByOld.push(readSwitch(layout().switchFile)?.step)
    }
    const outcome = await runSwitch(fake.deps, { confirm: false })
    expect(outcome?.kind).toBe('rolled-back')
    expect(seenByOld).toEqual(['done'])
    expect(linkOf('current')).toBe(OLD)
    expect(linkOf('previous')).toBeNull()
    expect(existsSync(join(layout().prefix, 'versions', NEW))).toBe(false)
    expect(fake.state).toMatchObject({ active: true, running: OLD })
  })

  it('新版迁移了库再坏：进恢复模式，库和快照都不动', async () => {
    const pkg = packageFile(NEW)
    const fake = fakeDeps(pkg, () => ({
      release: NEW,
      plugins: [{ id: 'editor', state: 'failed', reason: 'boom' }],
      databases: [],
    }))
    fake.onStart = (running) => {
      if (running === NEW) makeDb(join(layout().dataDir, 'console.db'), 6)
    }
    const outcome = await runSwitch(fake.deps, { confirm: false })
    expect(outcome?.kind).toBe('kept-new')
    const record = readSwitch(layout().switchFile) as SwitchRecord
    expect(record.step).toBe('recovery')
    expect(record.verdict?.newer).toEqual(['console.db'])
    expect(userVersion(join(layout().dataDir, 'console.db'))).toBe(6)
    expect(userVersion(join(record.backup as string, 'console.db'))).toBe(5)
    expect(linkOf('current')).toBe(OLD)
    expect(existsSync(join(layout().prefix, 'versions', NEW))).toBe(true)
  })

  it('库少了或读不了：不换回旧版', async () => {
    const pkg = packageFile(NEW)
    const fake = fakeDeps(pkg, () => ({ release: OLD, plugins: [], databases: [] }))
    fake.onStart = (running) => {
      if (running === NEW) rmSync(join(layout().dataDir, 'data', 'editor', 'editor.db'))
    }
    expect((await runSwitch(fake.deps, { confirm: false }))?.kind).toBe('kept-new')
    expect(readSwitch(layout().switchFile)?.verdict?.missing).toEqual(['data/editor/editor.db'])
  })

  it('恢复模式下不再换；库对上了才离开恢复模式', async () => {
    const pkg = packageFile(NEW)
    const fake = fakeDeps(pkg, () => ({
      release: NEW,
      plugins: [],
      databases: [{ name: 'x', version: null, error: 'bad' }],
    }))
    fake.onStart = (running) => {
      if (running === NEW) makeDb(join(layout().dataDir, 'console.db'), 6)
    }
    await runSwitch(fake.deps, { confirm: false })
    await expect(runSwitch(fake.deps, { confirm: false })).rejects.toThrow(SwitchError)
    await expect(leaveRecovery(fake.deps)).rejects.toThrow(/console\.db/)
    const record = readSwitch(layout().switchFile) as SwitchRecord
    const restored = join(root, 'restored.db')
    execFileSync('cp', [join(record.backup as string, 'console.db'), restored])
    execFileSync('mv', [restored, join(layout().dataDir, 'console.db')])
    expect((await leaveRecovery(fake.deps))?.kind).toBe('rolled-back')
    expect(readSwitch(layout().switchFile)?.step).toBe('done')
    expect(existsSync(join(layout().prefix, 'versions', NEW))).toBe(false)
    expect(linkOf('previous')).toBeNull()
  })

  it('读不了的库在换版前就算不兼容', async () => {
    const file = join(layout().dataDir, 'data', 'editor', 'editor.db')
    const pkg = packageFile(NEW)
    const fake = fakeDeps(pkg, () => ({ release: OLD, plugins: [], databases: [] }))
    fake.onStart = (running) => {
      if (running === NEW) chmodSync(file, 0)
    }
    expect((await runSwitch(fake.deps, { confirm: false }))?.kind).toBe('kept-new')
    expect(readSwitch(layout().switchFile)?.verdict?.unreadable).toEqual(['data/editor/editor.db'])
    chmodSync(file, 0o600)
  })
})

describe('半路停下后续上', () => {
  const STEPS = ['prepared', 'locked', 'snapshotted', 'stopped'] as const

  function openRecord(step: SwitchRecord['step']): SwitchRecord {
    mkdirSync(join(layout().prefix, 'versions', NEW), { recursive: true })
    writeFileSync(join(layout().prefix, 'versions', NEW, 'version.json'), versionJson(NEW))
    const record: SwitchRecord = {
      id: 'r1',
      step,
      from: OLD,
      to: NEW,
      fromDir: OLD,
      toDir: NEW,
      previousDir: null,
      startedAt: 1,
      updatedAt: 1,
      switchedAt: null,
      backup: null,
      databases: { 'console.db': 5, 'data/editor/editor.db': 2 },
      reason: null,
      verdict: null,
      outcome: null,
    }
    writeSwitch(layout().switchFile, record)
    return record
  }

  for (const step of STEPS)
    it(`停在 ${step}：没换，旧版照常起，放开写入`, async () => {
      const fake = fakeDeps({ release: null, file: null })
      if (step === 'stopped') fake.state.active = false
      const outcome = await resume(fake.deps, openRecord(step))
      expect(outcome?.kind).toBe('not-installed')
      expect(linkOf('current')).toBe(OLD)
      expect(fake.state).toMatchObject({ active: true, maintenance: false })
    })

  it('停在 switched：起新版接着核验', async () => {
    const fake = fakeDeps({ release: null, file: null })
    const record = openRecord('switched')
    symlinkSync(join('versions', NEW), join(layout().prefix, 'next'))
    execFileSync('mv', ['-T', join(layout().prefix, 'next'), join(layout().prefix, 'current')])
    fake.state = { active: false, running: null, maintenance: false }
    expect((await resume(fake.deps, record))?.kind).toBe('installed')
    expect(linkOf('current')).toBe(NEW)
  })

  it('停在 rolling-back：换回旧版', async () => {
    const fake = fakeDeps({ release: null, file: null })
    expect((await resume(fake.deps, openRecord('rolling-back')))?.kind).toBe('rolled-back')
    expect(linkOf('current')).toBe(OLD)
    expect(existsSync(join(layout().prefix, 'versions', NEW))).toBe(false)
  })

  it('开机时：停在换 current 之前就撤销，switched 交给续跑的进程，verified 收尾', async () => {
    const fake = fakeDeps({ release: null, file: null })
    for (const step of STEPS) {
      await bootResume(fake.deps, openRecord(step), async () => {
        throw new Error('不该续跑')
      })
      expect(readSwitch(layout().switchFile)?.outcome?.kind).toBe('not-installed')
    }
    const spawned: string[] = []
    await bootResume(fake.deps, openRecord('switched'), async (record) => {
      spawned.push(record.id)
    })
    expect(spawned).toEqual(['r1'])
    expect(readSwitch(layout().switchFile)?.step).toBe('switched')
    await bootResume(fake.deps, openRecord('verified'), async () => {})
    expect(readSwitch(layout().switchFile)?.outcome?.kind).toBe('installed')
  })

  it('开机时在恢复模式：current 指回旧版，记录留着', async () => {
    const fake = fakeDeps({ release: null, file: null })
    symlinkSync(join('versions', NEW), join(layout().prefix, 'next'))
    execFileSync('mv', ['-T', join(layout().prefix, 'next'), join(layout().prefix, 'current')])
    await bootResume(fake.deps, openRecord('recovery'), async () => {})
    expect(linkOf('current')).toBe(OLD)
    expect(readSwitch(layout().switchFile)?.step).toBe('recovery')
  })

  it('留下的旧版本最多一份', async () => {
    const third = '0.5.0+20261218T000000Z.cccc'
    const pkg = packageFile(NEW)
    await runSwitch(fakeDeps(pkg).deps, { confirm: false })
    const next = packageFile(third)
    const fake = fakeDeps(next)
    fake.deps.layout = { ...fake.deps.layout, release: NEW }
    await runSwitch(fake.deps, { confirm: false })
    expect(readdirSync(join(layout().prefix, 'versions')).sort()).toEqual([NEW, third])
  })
})
