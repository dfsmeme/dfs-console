import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { copyOf, setAmbientLanguage, textLanguage } from '@dfs/contracts'
import type { StoredRelease } from '@dfs/updater/check-record'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ControlReply } from '../control-socket.ts'
import { serverUpdateCopy } from '../copy/server-update.ts'
import { serviceCopy } from '../copy/service.ts'
import { makeWritable } from '../service/install.ts'
import { checkedManager } from '../service/managed-login.ts'
import { pointerStyle, readPointer, writePointer } from '../service/pointer.ts'
import { supervisedServiceManager } from '../service/supervised-service.ts'
import { supervisorFiles, writeSupervisor } from '../service/supervisor.ts'
import { systemctlResult } from '../service/systemd.ts'
import type { HealthReport } from './health.ts'
import { packageLayout, type ServerLayout } from './layout.ts'
import { recoveryTag } from './recovery-tag.ts'
import { serviceStartup } from './startup.ts'
import {
  completeStep,
  needsHandoff,
  readSwitch,
  type SwitchRecord,
  stepIndex,
  unverifiedReturn,
  writeSwitch,
} from './switch-record.ts'
import {
  BusyError,
  bootResume,
  leaveRecovery,
  pruneVersions,
  resume,
  runSwitch,
  type SwitchDeps,
  SwitchError,
} from './switcher.ts'
import { canStartForUpdate, takeLock } from './update-lock.ts'

const OLD = '0.5.0+20261216T000000Z.aaaa'
const NEW = '0.5.0+20261217T000000Z.bbbb'

let root: string
let platform = 'linux'

const style = () => pointerStyle(platform)

function versionJson(release: string, edition = 'personal') {
  const [version, build] = release.split('+')
  return JSON.stringify({ name: 'dfs-console-server', version, build, edition, platform, arch: 'x64' })
}

function makeDb(file: string, version: number) {
  mkdirSync(join(file, '..'), { recursive: true })
  const db = new DatabaseSync(file)
  db.exec(`PRAGMA synchronous = OFF; CREATE TABLE IF NOT EXISTS t (x); PRAGMA user_version = ${version}`)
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

function packageFile(release: string, edition = 'personal') {
  const staging = join(root, 'staging', release)
  mkdirSync(join(staging, 'dfs-console-server'), { recursive: true })
  writeFileSync(join(staging, 'dfs-console-server', 'version.json'), versionJson(release, edition))
  const file = join(root, `${release}.tar.zst`)
  execFileSync('tar', ['--zstd', '-cf', file, '-C', staging, 'dfs-console-server'])
  return storedPackage(file, release)
}

function storedPackage(file: string, release: string) {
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
        platform,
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
    edition: 'personal',
    platform,
    arch: 'x64',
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
  const current = () => readPointer(lay.prefix, 'current', style()) ?? ''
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
          value: ((fake.state.running === NEW ? health?.() : undefined) ?? {
            release: fake.state.running ?? '',
            plugins: [{ id: 'editor', state: 'running', reason: null }],
            databases: [{ name: 'console.db', version: 1, error: null }],
          }) as T,
        }
      return { ok: false, reason: 'failed', message: path }
    },
    serviceId: async () => (fake.state.active ? fake.state.running : null),
    pageStatus: async () => {
      const record = readSwitch(lay.switchFile)
      return record?.step === 'recovery' ? { status: 503, recovery: recoveryTag(record.id, OLD) } : { status: 200 }
    },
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
  writePointer(lay.prefix, 'current', OLD, style())
  mkdirSync(lay.stateDir, { recursive: true })
  makeDb(join(lay.dataDir, 'console.db'), 5)
  makeDb(join(lay.dataDir, 'data', 'editor', 'editor.db'), 2)
}

function linkOf(name: 'current' | 'previous') {
  return readPointer(layout().prefix, name, style())
}

describe.each(['linux', 'win32'])('%s', (target) => {
  const linuxOnly = it.runIf(target === 'linux')

  beforeEach(() => {
    platform = target
    root = mkdtempSync(join(tmpdir(), 'dfs-switch-'))
    installOld()
  })

  afterEach(() => {
    vi.useRealTimers()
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
      expect(record.resumeProtocol).toBe(1)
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

    linuxOnly('已是最新就不动', async () => {
      const fake = fakeDeps({ release: null, file: null })
      expect(await runSwitch(fake.deps, { confirm: false })).toBeNull()
      expect(readSwitch(layout().switchFile)).toBeNull()
      expect(linkOf('current')).toBe(OLD)
    })

    linuxOnly('包和清单对不上就不换', async () => {
      const pkg = packageFile(NEW)
      writeFileSync(pkg.file, 'tampered')
      const fake = fakeDeps(pkg)
      await expect(runSwitch(fake.deps, { confirm: false })).rejects.toThrow(SwitchError)
      expect(linkOf('current')).toBe(OLD)
      expect(fake.calls).not.toContain('control maintenance-begin')
    })

    linuxOnly('包里写的类别或平台和这台不一样：不换', async () => {
      const fake = fakeDeps(packageFile(NEW, 'release'))
      await expect(runSwitch(fake.deps, { confirm: false })).rejects.toThrow(new RegExp(`${platform}/x64/release`))
      expect(linkOf('current')).toBe(OLD)
      expect(fake.calls).not.toContain('control maintenance-begin')
    })

    linuxOnly('不可逆的迁移要在主机上加 --confirm 才换', async () => {
      const pkg = packageFile(NEW)
      pkg.release.irreversible = true
      pkg.release.migration = '库升到 6，旧版本读不了'
      const fake = fakeDeps(pkg)
      await expect(runSwitch(fake.deps, { confirm: false })).rejects.toThrow(/库升到 6/)
      expect(linkOf('current')).toBe(OLD)
      expect(await runSwitch(fakeDeps(pkg).deps, { confirm: true })).toMatchObject({ kind: 'installed' })
    })

    linuxOnly('主机在忙就放开维护锁、不换', async () => {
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

    linuxOnly('自动安装：拿锁时有人在用也不换，告诉服务原因', async () => {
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

    linuxOnly('自动安装：停服务前那一刻变忙，放锁、删掉这次的快照、不换，上次换版的结果留着', async () => {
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
      expect(record).toMatchObject({ id: 'r0', step: 'done', outcome: earlier, backup: null })
      expect(readdirSync(join(layout().dataDir, 'backups'))).toEqual([])
    })

    linuxOnly('自动安装：空着就照常换，停服务前再查一次', async () => {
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

    linuxOnly('自动安装从不换要确认的版本，给了 --confirm 也不换', async () => {
      const pkg = packageFile(NEW)
      pkg.release.permission = '要读摄像头'
      const fake = fakeDeps(pkg)
      await expect(runSwitch(fake.deps, { confirm: true, auto: true })).rejects.toThrow(/要读摄像头/)
      expect(fake.calls.some((call) => call.startsWith('control maintenance-begin'))).toBe(false)
      expect(linkOf('current')).toBe(OLD)
    })

    linuxOnly.each([false, true])('启动段退出 4 时不报告回退或恢复页成功，库升版 %s', async (changed) => {
      const pkg = packageFile(NEW)
      const fake = fakeDeps(pkg, () => ({ release: OLD, plugins: [], databases: [] }))
      fake.onStart = (release) => {
        if (release === NEW && changed) makeDb(join(layout().dataDir, 'console.db'), 6)
        if (release === OLD) fake.state.active = false
      }
      const manager = fake.deps.systemctl
      fake.deps.systemctl = async (args) => {
        if (args[0] === 'is-active' && fake.state.running === OLD && !fake.state.active)
          return { ok: false, out: 'failed' }
        return manager(args)
      }
      await expect(runSwitch(fake.deps, { confirm: false })).rejects.toThrow(SwitchError)
      const record = readSwitch(layout().switchFile)
      expect(record?.step).toBe(changed ? 'recovery' : 'rolling-back')
      expect(record?.outcome?.kind).not.toBe('rolled-back')
      expect(fake.log.some((line) => line.includes('已换回') || line.includes('打开 http'))).toBe(false)
      expect(existsSync(join(layout().prefix, 'versions', NEW))).toBe(true)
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
      expect(seenByOld).toEqual(['rolling-back'])
      expect(readSwitch(layout().switchFile)?.step).toBe('done')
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

    linuxOnly('库少了或读不了：不换回旧版', async () => {
      const pkg = packageFile(NEW)
      const fake = fakeDeps(pkg, () => ({ release: OLD, plugins: [], databases: [] }))
      fake.onStart = (running) => {
        if (running === NEW) rmSync(join(layout().dataDir, 'data', 'editor', 'editor.db'))
      }
      expect((await runSwitch(fake.deps, { confirm: false }))?.kind).toBe('kept-new')
      expect(readSwitch(layout().switchFile)?.verdict?.missing).toEqual(['data/editor/editor.db'])
    })

    linuxOnly('恢复模式下不再换；库对上了才离开恢复模式', async () => {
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

    linuxOnly('读不了的库在换版前就算不兼容', async () => {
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
      const backup = join(root, 'backup')
      const recovery = step === 'recovery'
      const failed = recovery || step === 'rolling-back'
      const reason = failed ? 'failed' : null
      const record: SwitchRecord = {
        id: 'r1',
        resumeProtocol: 1,
        step,
        from: OLD,
        to: NEW,
        fromDir: OLD,
        toDir: NEW,
        previousDir: null,
        startedAt: 1,
        updatedAt: 3,
        switchedAt: stepIndex(step) >= stepIndex('switched') ? 2 : null,
        backup: stepIndex(step) >= stepIndex('snapshotted') ? backup : null,
        databases: stepIndex(step) >= stepIndex('stopped') ? { 'console.db': 5, 'data/editor/editor.db': 2 } : null,
        reason,
        verdict: failed
          ? { compatible: !recovery, newer: recovery ? ['console.db'] : [], missing: [], unreadable: [] }
          : null,
        outcome: recovery
          ? { kind: 'kept-new', from: OLD, to: NEW, reason, at: 3, backups: backup, log: layout().logFile }
          : null,
      }
      writeSwitch(layout().switchFile, record)
      return record
    }

    linuxOnly.each(['stopped', 'switched', 'verified', 'rolling-back', 'recovery'] as const)(
      '旧版停在 %s 时不接管、不改指针、不删候选和备份',
      async (step) => {
        const fake = fakeDeps({ release: null, file: null })
        const lay = layout()
        const row = openRecord(step)
        delete row.resumeProtocol
        row.backup = join(root, 'backup')
        writeFileSync(row.backup, 'saved')
        writeSwitch(lay.switchFile, row)
        const raw = readFileSync(lay.switchFile, 'utf8')
        writePointer(lay.prefix, 'current', NEW, style())
        writePointer(lay.prefix, 'previous', OLD, style())
        const hint = 'dfs-console status'
        await expect(runSwitch(fake.deps, { confirm: true })).rejects.toThrow(hint)
        await expect(resume(fake.deps, row)).rejects.toThrow(hint)
        await expect(leaveRecovery(fake.deps)).rejects.toThrow(hint)
        await expect(bootResume(fake.deps, row, async () => 'started')).rejects.toThrow(hint)
        pruneVersions(fake.deps)
        expect(fake.calls).toEqual([])
        expect(linkOf('current')).toBe(NEW)
        expect(linkOf('previous')).toBe(OLD)
        expect(readFileSync(lay.switchFile, 'utf8')).toBe(raw)
        expect(readFileSync(row.backup, 'utf8')).toBe('saved')
        expect(readdirSync(join(lay.prefix, 'versions')).sort()).toEqual([OLD, NEW])
      },
    )

    linuxOnly.each(['rolled-back', 'not-installed', 'installed'] as const)(
      '取消换版后仍能识别旧版 %s 的来源',
      async (kind) => {
        const lay = layout()
        const old = openRecord('done')
        delete old.resumeProtocol
        if (kind === 'installed') {
          old.from = old.fromDir = '0.4.0+A'
          old.to = old.toDir = OLD
        }
        old.outcome = { kind, from: old.from, to: old.to, at: 3, reason: null, log: null, backups: null }
        writeSwitch(lay.switchFile, old)
        const file = join(root, 'prepared')
        writeFileSync(file, 'prepared')
        const fake = fakeDeps(storedPackage(file, NEW))
        const control = fake.deps.control
        for (const busy of [true, false]) {
          fake.deps.control = async <T>(path: string, body?: unknown, timeout?: number): Promise<ControlReply<T>> =>
            path === 'maintenance-begin'
              ? { ok: true, value: { reasons: busy ? ['turn'] : [], drained: busy } as T }
              : control<T>(path, body, timeout)
          await expect(runSwitch(fake.deps, { confirm: false, auto: busy })).rejects.toThrow(BusyError)
          const kept = readSwitch(lay.switchFile) as SwitchRecord
          expect(unverifiedReturn(kept)).toBe(kind !== 'installed')
          expect(kept).toEqual(old)
          expect(linkOf('current')).toBe(OLD)
          expect(fake.calls.some((line) => line.startsWith('stop '))).toBe(false)
        }
      },
    )

    linuxOnly.each([
      ['zh', '', 9],
      ['en', '  \t', 9],
      ['zh', '  ', 14],
      ['en', '', 14],
      ['zh', 'refused', 9],
      ['en', 'refused', 14],
    ] as const)('启动失败原因 %s %j，库版本 %i，原服务只按兼容判定启动', async (language, detail, after) => {
      const original = textLanguage()
      try {
        setAmbientLanguage(language)
        const fake = fakeDeps({ release: null, file: null })
        const lay = fake.deps.layout
        const row = openRecord('switched')
        row.databases = { ...row.databases, 'console.db': 9 }
        writeSwitch(lay.switchFile, row)
        makeDb(join(lay.dataDir, 'console.db'), after)
        writeFileSync(join(root, 'backup'), 'preserved')
        writePointer(lay.prefix, 'previous', OLD, style())
        writePointer(lay.prefix, 'current', NEW, style())
        fake.state.active = false
        const manager = fake.deps.systemctl
        const events: string[] = []
        const page = fake.deps.pageStatus
        fake.deps.pageStatus = async (url) => {
          events.push('page')
          return page(url)
        }
        const control = fake.deps.control
        fake.deps.control = async <T>(path: string, body?: unknown, timeout?: number) => {
          events.push(path)
          return control<T>(path, body, timeout)
        }
        const recovery = after > 9
        const step = recovery ? 'recovery' : 'rolling-back'
        const expected = detail.trim() || copyOf(serverUpdateCopy).noStartDetail
        fake.deps.systemctl = async (args) => {
          if (args[0] === 'start') {
            if (events.length === 0) {
              events.push('candidate')
              return { ok: false, out: detail }
            }
            const saved = readSwitch(lay.switchFile) as SwitchRecord
            events.push(saved.step)
            if (!canStartForUpdate(lay, saved)) throw new Error('handoff')
            expect(saved.step).toBe(step)
            expect(saved.reason).toBe(expected)
            expect(completeStep(saved)).toBe(true)
          }
          return manager(args)
        }
        const outcome = await resume(fake.deps, row)
        expect(outcome).toMatchObject({ kind: recovery ? 'kept-new' : 'rolled-back', reason: expected })
        expect(events).toEqual(['candidate', step, ...(recovery ? ['page'] : ['health', 'page', 'maintenance-end'])])
        expect(linkOf('current')).toBe(OLD)
        expect(readSwitch(lay.switchFile)).toMatchObject({
          step: recovery ? 'recovery' : 'done',
          reason: expected,
          outcome,
        })
        expect(existsSync(join(lay.prefix, 'versions', NEW))).toBe(recovery)
        expect(readFileSync(join(root, 'backup'), 'utf8')).toBe('preserved')
        expect(userVersion(join(lay.dataDir, 'console.db'))).toBe(after)
      } finally {
        setAmbientLanguage(original)
      }
    })

    linuxOnly.each(['rolling-back', 'recovery'] as const)(
      '仅补齐本协议完整 %s 的空原因，保留其他不明记录',
      async (step) => {
        const fake = fakeDeps({ release: null, file: null })
        const lay = fake.deps.layout
        const row = openRecord(step)
        row.reason = ''
        if (row.outcome) row.outcome.reason = ''
        if (step === 'recovery') makeDb(join(lay.dataDir, 'console.db'), 14)
        const invalid = [
          { ...row, resumeProtocol: undefined },
          { ...row, resumeProtocol: 2 },
          { ...row, reason: null },
          { ...row, backup: null },
          { ...row, databases: null },
          { ...row, verdict: null },
          { ...row, verdict: { ...row.verdict, newer: step === 'recovery' ? [] : ['console.db'] } },
          { ...row, outcome: { ...row.outcome, reason: 'mismatch' } },
        ]
        for (const bad of invalid) {
          writeSwitch(lay.switchFile, bad as SwitchRecord)
          const raw = readFileSync(lay.switchFile, 'utf8')
          const read = readSwitch(lay.switchFile) as SwitchRecord
          expect(needsHandoff(lay.switchFile, read)).toBe(true)
          await expect(resume(fake.deps, read)).rejects.toThrow('dfs-console status')
          expect(readFileSync(lay.switchFile, 'utf8')).toBe(raw)
        }
        expect(fake.calls).toEqual([])
        writeSwitch(lay.switchFile, row)
        const raw = readFileSync(lay.switchFile, 'utf8')
        expect(completeStep(row)).toBe(false)
        expect(needsHandoff(lay.switchFile, row)).toBe(false)
        expect(readFileSync(lay.switchFile, 'utf8')).toBe(raw)
        const outcome = await resume(fake.deps, row)
        const reason = copyOf(serverUpdateCopy).noStartDetail
        expect(outcome?.reason).toBe(reason)
        expect(readSwitch(lay.switchFile)).toMatchObject({ reason, outcome: { reason } })
      },
    )

    it.each(['受理后写入失败', '中断', '拒绝', '成功'] as const)('经看护管理器启动%s时保留实际结果', async (mode) => {
      const fake = fakeDeps({ release: null, file: null })
      const lay = fake.deps.layout
      const row = openRecord('switched')
      writePointer(lay.prefix, 'current', NEW, style())
      writePointer(lay.prefix, 'previous', OLD, style())
      writeFileSync(join(lay.prefix, 'install.json'), JSON.stringify(lay))
      writeFileSync(join(root, 'backup'), 'saved')
      fake.state.active = false
      const platform = target === 'linux' ? 'darwin' : 'win32'
      const temporary = `${supervisorFiles(lay.stateDir).state}.${process.pid}.tmp`
      const requests: string[] = []
      const adapter = supervisedServiceManager({
        ...lay,
        platform,
        control: { path: 'unused', tokenFile: 'unused' },
        ask: async () => {
          throw new Error('unexpected control')
        },
        loginItem: { enabled: async () => false, set: async () => {} },
        alive: (pid) => pid === 42,
        spawn: async () => {
          const release = linkOf('current') ?? ''
          requests.push(release)
          if (requests.length === 1) {
            if (mode === '中断') throw new Error('interrupted')
            if (mode === '拒绝') return { error: '' }
            if (mode === '受理后写入失败') {
              mkdirSync(temporary)
              return { pid: 42 }
            }
          }
          writeSupervisor(lay.stateDir, { pid: 42, serverPid: 43, phase: 'running', at: 1, reason: null })
          fake.state.running = release
          fake.state.active = true
          return { pid: 42 }
        },
      })
      fake.deps.systemctl = checkedManager(
        {
          ...lay,
          manager: async (args) => {
            try {
              return await adapter(args)
            } finally {
              if (existsSync(temporary)) rmSync(temporary, { recursive: true })
            }
          },
        },
        platform,
      )
      const events: string[] = []
      const page = fake.deps.pageStatus
      fake.deps.pageStatus = async (url) => {
        events.push('page')
        return page(url)
      }
      const control = fake.deps.control
      fake.deps.control = async <T>(path: string, body?: unknown, timeout?: number) => {
        events.push(path)
        return control<T>(path, body, timeout)
      }
      const original = readSwitch(lay.switchFile)
      const result = await resume(fake.deps, row).catch((error: Error) => error.message)
      const unknown = mode === '受理后写入失败' || mode === '中断'
      const rollback = mode === '拒绝'
      const saved = readSwitch(lay.switchFile)
      expect({
        requests,
        events,
        step: saved?.step,
        current: linkOf('current'),
        candidate: existsSync(join(lay.prefix, 'versions', NEW)),
      }).toEqual({
        requests: rollback ? [NEW, OLD] : [NEW],
        events: unknown ? [] : ['health', 'page', 'maintenance-end'],
        step: unknown ? 'switched' : 'done',
        current: rollback ? OLD : NEW,
        candidate: !rollback,
      })
      if (unknown) {
        expect(result).toBe(copyOf(serverUpdateCopy).startUnknown)
        expect(saved).toEqual(original)
      } else expect(result).toMatchObject({ kind: rollback ? 'rolled-back' : 'installed' })
      expect(readFileSync(join(root, 'backup'), 'utf8')).toBe('saved')
    })

    linuxOnly('Linux 启动只将正常非零退出视为明确失败，中断与超时保留原步骤', async () => {
      expect(systemctlResult('start', null, '')).toEqual({ ok: true, out: '' })
      expect(systemctlResult('start', { code: 1 }, '')).toEqual({ ok: false, out: '' })
      for (const error of [
        { code: 1, killed: true },
        { signal: 'SIGTERM' },
        { code: 'ETIMEDOUT' },
        { code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' },
        { code: 0 },
        { code: null },
        {},
      ]) {
        const fake = fakeDeps({ release: null, file: null })
        const lay = fake.deps.layout
        const row = openRecord('switched')
        writePointer(lay.prefix, 'current', NEW, style())
        writePointer(lay.prefix, 'previous', OLD, style())
        fake.state.active = false
        let starts = 0
        const manager = fake.deps.systemctl
        fake.deps.systemctl = async (args) => {
          if (args[0] === 'start') {
            starts++
            return systemctlResult('start', error, 'private')
          }
          return manager(args)
        }
        await expect(resume(fake.deps, row)).rejects.toThrow(copyOf(serverUpdateCopy).startUnknown)
        expect(readSwitch(lay.switchFile)?.step).toBe('switched')
        expect(linkOf('current')).toBe(NEW)
        expect(starts).toBe(1)
        expect(fake.calls.some((call) => call.startsWith('control'))).toBe(false)
      }
    })

    linuxOnly('启动结果未知时不当成拒绝或成功', async () => {
      const fake = fakeDeps({ release: null, file: null })
      const lay = fake.deps.layout
      const row = openRecord('switched')
      writePointer(lay.prefix, 'current', NEW, style())
      writePointer(lay.prefix, 'previous', OLD, style())
      fake.state.active = false
      const manager = fake.deps.systemctl
      fake.deps.systemctl = async (args) => {
        if (args[0] === 'start') throw new Error('no response')
        return manager(args)
      }
      await expect(resume(fake.deps, row)).rejects.toThrow(copyOf(serverUpdateCopy).startUnknown)
      expect(readSwitch(lay.switchFile)).toEqual(row)
      expect(linkOf('current')).toBe(NEW)
      expect(fake.calls.some((line) => line.startsWith('control '))).toBe(false)
    })

    linuxOnly('新步骤读不回时不落盘或回指', async () => {
      const fake = fakeDeps({ release: null, file: null })
      const lay = fake.deps.layout
      const row = openRecord('switched')
      writePointer(lay.prefix, 'current', NEW, style())
      writePointer(lay.prefix, 'previous', OLD, style())
      fake.state.active = false
      fake.deps.now = () => 1
      const manager = fake.deps.systemctl
      fake.deps.systemctl = async (args) => (args[0] === 'start' ? { ok: false, out: '' } : manager(args))
      await expect(resume(fake.deps, row)).rejects.toThrow('dfs-console status')
      expect(readSwitch(lay.switchFile)).toEqual(row)
      expect(row.step).toBe('switched')
      expect(linkOf('current')).toBe(NEW)
      expect(fake.calls).not.toContain('control maintenance-end')
    })

    function installedCandidate(change: string, step: 'switched' | 'verified') {
      const row = openRecord(step)
      const lay = layout()
      writeFileSync(
        join(lay.prefix, 'install.json'),
        JSON.stringify({ unit: lay.unit, stateDir: lay.stateDir, dataDir: lay.dataDir, port: lay.port }),
      )
      writePointer(lay.prefix, 'current', NEW, style())
      writePointer(lay.prefix, 'previous', OLD, style())
      const dir = join(lay.prefix, 'versions', NEW)
      const version = JSON.parse(versionJson(NEW))
      if (change === 'edition') version.edition = 'release'
      if (change === 'arch') version.arch = 'arm64'
      if (change === 'platform') version.platform = 'darwin'
      writeFileSync(join(dir, 'version.json'), JSON.stringify(version))
      const original = join(lay.packageRoot, 'version.json')
      if (change === 'missing') rmSync(original)
      if (change === 'wrong') writeFileSync(original, versionJson(NEW))
      if (change === 'incomplete')
        writeFileSync(original, JSON.stringify({ ...JSON.parse(versionJson(OLD)), arch: undefined }))
      const candidate = packageLayout(dir)
      if (!candidate) throw new Error('missing layout')
      return { candidate, row }
    }

    linuxOnly.each(['edition', 'arch', 'platform', 'missing', 'wrong', 'incomplete'])(
      '候选重建布局时原包与 %s 不符，拒绝取锁和收尾',
      async (field) => {
        const { candidate, row } = installedCandidate(field, 'verified')
        const fake = fakeDeps({ release: null, file: null })
        fake.deps.layout = candidate
        const extra = join(candidate.prefix, 'versions', 'extra')
        mkdirSync(extra)
        expect(canStartForUpdate(candidate, row)).toBe(false)
        expect(takeLock(candidate.lockFile, { layout: candidate })).toEqual({ ok: false, reason: 'handoff' })
        await expect(bootResume(fake.deps, row, async () => 'started')).rejects.toThrow('dfs-console status')
        await expect(resume(fake.deps, row)).rejects.toThrow('dfs-console status')
        expect(readSwitch(candidate.switchFile)).toEqual(row)
        expect(existsSync(extra)).toBe(true)
        expect(fake.calls).toEqual([])
        const old = { ...row, step: 'switched' as const, resumeProtocol: undefined }
        writeSwitch(candidate.switchFile, old)
        writeFileSync(candidate.lockFile, JSON.stringify({ pid: process.pid, at: 1 }))
        expect(canStartForUpdate(candidate, old)).toBe(false)
      },
    )

    it('候选重建布局时与原包一致，可收尾且不重验', async () => {
      const { candidate, row } = installedCandidate('same', 'verified')
      const fake = fakeDeps({ release: null, file: null })
      fake.deps.layout = candidate
      expect(canStartForUpdate(candidate, row)).toBe(true)
      await bootResume(fake.deps, row, async () => 'started')
      expect(readSwitch(candidate.switchFile)?.outcome?.kind).toBe('installed')
      expect(fake.calls).toEqual([])
    })

    linuxOnly.each(['edition', 'arch', 'platform', 'missing'])(
      '复用现有候选缺少独立依据 %s，进入维护前拒绝',
      async (field) => {
        const { candidate } = installedCandidate(field, 'switched')
        writePointer(candidate.prefix, 'current', OLD, style())
        rmSync(candidate.switchFile)
        const file = join(root, 'prepared')
        writeFileSync(file, 'prepared')
        const fake = fakeDeps(storedPackage(file, NEW))
        const control = fake.deps.control
        fake.deps.control = async <T>(path: string, body?: unknown, timeout?: number) => {
          if (path === 'maintenance-begin') throw new Error('unexpected maintenance')
          return control<T>(path, body, timeout)
        }
        await expect(runSwitch(fake.deps, { confirm: false })).rejects.toThrow(SwitchError)
        expect(existsSync(candidate.switchFile)).toBe(false)
        expect(linkOf('current')).toBe(OLD)
        expect(existsSync(candidate.packageRoot)).toBe(true)
      },
    )

    it.each([
      'fields',
      'pointer',
      ...(target === 'linux' ? ['missing', 'invalid', 'install', 'lost', 'state', 'data', 'port'] : []),
    ])('托管开库前拦住布局异常 %s', (issue) => {
      const { candidate, row } = installedCandidate('same', 'switched')
      const prefix = candidate.prefix
      const metadata = join(candidate.packageRoot, 'version.json')
      const install = join(prefix, 'install.json')
      const config = { dataDir: candidate.dataDir, port: candidate.port }
      if (issue === 'missing') rmSync(metadata)
      if (issue === 'invalid') writeFileSync(metadata, '{')
      if (issue === 'fields')
        writeFileSync(metadata, JSON.stringify({ ...JSON.parse(versionJson(NEW)), platform: undefined }))
      if (issue === 'install') writeFileSync(install, '{')
      if (issue === 'lost') rmSync(install)
      if (issue === 'state')
        writeFileSync(
          install,
          JSON.stringify({ ...JSON.parse(readFileSync(install, 'utf8')), stateDir: join(root, 'lost') }),
        )
      if (issue === 'data') config.dataDir = join(root, 'other')
      if (issue === 'port') config.port++
      if (issue === 'pointer') writePointer(prefix, 'current', OLD, style())
      const raw = readFileSync(candidate.switchFile, 'utf8')
      expect(() => serviceStartup(candidate.packageRoot, true, config)).toThrow()
      expect(serviceStartup(candidate.packageRoot, false, config)).toEqual({ layout: null, record: null })
      expect(readFileSync(candidate.switchFile, 'utf8')).toBe(raw)
      expect(readSwitch(candidate.switchFile)).toEqual(row)
    })

    linuxOnly('托管开库前区分受检、恢复、源码和未安装程序', () => {
      const { candidate, row } = installedCandidate('same', 'switched')
      expect(serviceStartup(candidate.packageRoot, true, candidate)).toEqual({ layout: candidate, record: row })
      const recovery = openRecord('recovery')
      writePointer(candidate.prefix, 'current', OLD, style())
      expect(serviceStartup(layout().packageRoot, true, candidate).record).toEqual(recovery)
      expect(() => serviceStartup(candidate.packageRoot, true, candidate)).toThrow()
      for (const dir of [
        join(root, 'src'),
        join(root, 'download', 'package'),
        join(root, 'untouched', 'versions', NEW),
      ])
        expect(serviceStartup(dir, true, candidate)).toEqual({ layout: null, record: null })
    })

    linuxOnly('托管开库前无未结记录也要能核对当前包，恢复步骤不可由候选开库', () => {
      const { candidate } = installedCandidate('same', 'switched')
      openRecord('stopped')
      expect(() => serviceStartup(candidate.packageRoot, true, candidate)).toThrow('dfs-console status')
      writeFileSync(candidate.switchFile, '{')
      expect(() => serviceStartup(candidate.packageRoot, true, candidate)).toThrow('dfs-console status')
      rmSync(candidate.switchFile)
      expect(serviceStartup(candidate.packageRoot, true, candidate).record).toBeNull()
      rmSync(join(candidate.packageRoot, 'version.json'))
      expect(() => serviceStartup(candidate.packageRoot, true, candidate)).toThrow(
        copyOf(serviceCopy).invalidServiceLayout(candidate.prefix),
      )
    })

    linuxOnly('核对回退页面时记录已被换掉，不再写完成、清理版本或解维护', async () => {
      const fake = fakeDeps({ release: null, file: null })
      const row = openRecord('rolling-back')
      const replacement = { ...row, id: 'other' }
      fake.deps.pageStatus = async () => {
        writeSwitch(layout().switchFile, replacement)
        return { status: 200 }
      }
      await expect(resume(fake.deps, row)).rejects.toThrow(SwitchError)
      expect(readSwitch(layout().switchFile)).toEqual(replacement)
      expect(fake.calls).not.toContain('control maintenance-end')
      expect(existsSync(join(layout().prefix, 'versions', NEW))).toBe(true)
    })

    linuxOnly.each(['rolling-back', 'recovery'] as const)('启动清理保留 %s 记录涉及的所有版本', (step) => {
      const fake = fakeDeps({ release: null, file: null })
      const record = openRecord(step)
      const third = 'previous-copy'
      mkdirSync(join(layout().prefix, 'versions', third))
      record.previousDir = third
      writeSwitch(layout().switchFile, record)
      pruneVersions(fake.deps)
      expect(readdirSync(join(layout().prefix, 'versions')).sort()).toEqual([OLD, NEW, third])
    })

    linuxOnly('回退页应答前失去服务不能提交结果或删掉候选', async () => {
      const fake = fakeDeps({ release: null, file: null })
      fake.deps.pageStatus = async () => {
        fake.state.active = false
        return { status: 200 }
      }
      await expect(resume(fake.deps, openRecord('rolling-back'))).rejects.toThrow(SwitchError)
      expect(readSwitch(layout().switchFile)?.step).toBe('rolling-back')
      expect(existsSync(join(layout().prefix, 'versions', NEW))).toBe(true)
      expect(fake.calls).not.toContain('control maintenance-end')
    })

    linuxOnly('回退应答后进程号和端口未变，但实例标识改变也要拒绝', async () => {
      const fake = fakeDeps({ release: null, file: null })
      let instance = 'A'
      fake.deps.serviceId = async () => instance
      fake.deps.pageStatus = async () => {
        instance = 'B'
        return { status: 200 }
      }
      await expect(resume(fake.deps, openRecord('rolling-back'))).rejects.toThrow(SwitchError)
      expect(readSwitch(layout().switchFile)?.step).toBe('rolling-back')
      expect(existsSync(join(layout().prefix, 'versions', NEW))).toBe(true)
      expect(fake.calls).not.toContain('control maintenance-end')
    })

    linuxOnly.each(['拒绝启动', '启动后失败'])('停在 stopped，原程序%s，记录保留到下次续跑', async (failure) => {
      const fake = fakeDeps({ release: null, file: null })
      fake.state.active = false
      let observed: string | undefined
      fake.onStart = () => {
        observed = readSwitch(layout().switchFile)?.step
        if (failure === '拒绝启动') throw new Error('refused')
        fake.state.active = false
      }
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
      await Promise.all([expect(resume(fake.deps, openRecord('stopped'))).rejects.toThrow(), vi.runAllTimersAsync()])
      expect(observed).toBe('stopped')
      expect(readSwitch(layout().switchFile)?.step).toBe('stopped')
      expect(fake.calls).not.toContain('control maintenance-end')
    })

    linuxOnly('启动钩子遇到 stopped 委托重开核验，保留事务', async () => {
      const fake = fakeDeps({ release: null, file: null })
      const steps: string[] = []
      await bootResume(fake.deps, openRecord('stopped'), async (record) => {
        steps.push(record.step)
        return 'started'
      })
      expect(readSwitch(layout().switchFile)?.step).toBe('stopped')
      expect(steps).toEqual(['stopped'])
    })

    linuxOnly.each([undefined, recoveryTag('r1', 'other'), recoveryTag('other', OLD)])(
      '普通或其他轮次的 503 不是本次恢复页（%s）',
      async (recovery) => {
        const fake = fakeDeps({ release: null, file: null })
        fake.deps.pageStatus = async () => ({ status: 503, recovery })
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
        await Promise.all([
          expect(resume(fake.deps, openRecord('recovery'))).rejects.toThrow(SwitchError),
          vi.runAllTimersAsync(),
        ])
        expect(readSwitch(layout().switchFile)?.step).toBe('recovery')
      },
    )

    for (const step of STEPS)
      linuxOnly(`停在 ${step}：没换，旧版照常起，放开写入`, async () => {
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
      writePointer(layout().prefix, 'previous', OLD, style())
      writePointer(layout().prefix, 'current', NEW, style())
      fake.state = { active: false, running: null, maintenance: false }
      expect((await resume(fake.deps, record))?.kind).toBe('installed')
      expect(linkOf('current')).toBe(NEW)
    })

    linuxOnly('回退前遇旧版残锁，不启动、不移动占位文件、不报告成功', async () => {
      const fake = fakeDeps({ release: null, file: null })
      const record = openRecord('rolling-back')
      fake.state.active = false
      const lock = join(layout().dataDir, 'console.lock')
      writeFileSync(lock, '{"pid":2147483647}')
      await expect(resume(fake.deps, record)).rejects.toThrow(/console.lock/)
      expect(fake.calls.some((line) => line.startsWith('start '))).toBe(false)
      expect(readFileSync(lock, 'utf8')).toBe('{"pid":2147483647}')
      expect(readSwitch(layout().switchFile)?.step).toBe('rolling-back')
    })

    linuxOnly('恢复时自启单元对不上，不向其他服务发停止', async () => {
      const fake = fakeDeps({ release: null, file: null })
      fake.deps.serviceId = async () => null
      const record = openRecord('rolling-back')
      writePointer(layout().prefix, 'current', NEW, style())
      await expect(resume(fake.deps, record)).rejects.toThrow(SwitchError)
      expect(fake.calls.some((line) => line.startsWith('stop '))).toBe(false)
      expect(linkOf('current')).toBe(NEW)
    })

    it('停在 rolling-back：换回旧版', async () => {
      const fake = fakeDeps({ release: null, file: null })
      expect((await resume(fake.deps, openRecord('rolling-back')))?.kind).toBe('rolled-back')
      expect(linkOf('current')).toBe(OLD)
      expect(existsSync(join(layout().prefix, 'versions', NEW))).toBe(false)
    })

    linuxOnly('开机时由独立进程确认旧版或新版就绪，已经核验过的直接收尾', async () => {
      const fake = fakeDeps({ release: null, file: null })
      for (const step of STEPS) {
        const requested: string[] = []
        await bootResume(fake.deps, openRecord(step), async (record) => {
          requested.push(record.step)
          return 'started'
        })
        expect(requested).toEqual([step])
        expect(readSwitch(layout().switchFile)?.step).toBe(step)
        expect(readSwitch(layout().switchFile)?.outcome).toBeNull()
      }
      const spawned: string[] = []
      writePointer(layout().prefix, 'previous', OLD, style())
      writePointer(layout().prefix, 'current', NEW, style())
      await bootResume(fake.deps, openRecord('switched'), async (record) => {
        spawned.push(record.id)
        return 'started'
      })
      expect(spawned).toEqual(['r1'])
      expect(readSwitch(layout().switchFile)?.step).toBe('switched')
      await bootResume(fake.deps, openRecord('verified'), async () => {
        throw new Error('unexpected dispatch')
      })
      expect(readSwitch(layout().switchFile)?.outcome?.kind).toBe('installed')
    })

    linuxOnly.each(['boot', 'resume', 'auto'] as const)('verified 目标就位后 %s 沿用原核验结果收尾', async (entry) => {
      const fake = fakeDeps({ release: null, file: null })
      const lay = fake.deps.layout
      const row = openRecord('verified')
      writePointer(lay.prefix, 'current', NEW, style())
      writePointer(lay.prefix, 'previous', OLD, style())
      fake.state.running = NEW
      fake.deps.pageStatus = async () => {
        throw new Error('unexpected check')
      }
      const serving = { ...lay, release: NEW, packageRoot: join(lay.prefix, 'versions', NEW) }
      expect(canStartForUpdate(serving, row)).toBe(true)
      expect(canStartForUpdate(lay, row)).toBe(false)
      if (entry === 'boot')
        await bootResume(fake.deps, row, async () => {
          throw new Error('unexpected dispatch')
        })
      else if (entry === 'auto') await runSwitch(fake.deps, { auto: true, confirm: false })
      else await resume(fake.deps, row)
      expect(readSwitch(lay.switchFile)).toMatchObject({ step: 'done', outcome: { kind: 'installed', to: NEW } })
      expect(linkOf('current')).toBe(NEW)
      expect(readdirSync(join(lay.prefix, 'versions')).sort()).toEqual([OLD, NEW])
      expect(fake.calls).toEqual(entry === 'boot' ? [] : ['control maintenance-end'])
    })

    it.each([
      '指针',
      '上一版',
      ...(target === 'linux'
        ? ['目标缺失', '版本', '类别', '元数据缺失', '切换时间', '起止时间', '备份', '库记录', '步骤结果']
        : []),
      ...(process.platform === 'win32' ? [] : ['目标替身', '指针替身']),
    ])('verified 的%s不符时保留原件', async (fault) => {
      const fake = fakeDeps({ release: null, file: null })
      const lay = fake.deps.layout
      const row = openRecord('verified')
      const target = join(lay.prefix, 'versions', NEW)
      const metadata = join(target, 'version.json')
      const other = join(root, NEW)
      const saved = join(root, 'backup')
      writeFileSync(saved, 'saved')
      mkdirSync(lay.downloads)
      mkdirSync(join(lay.prefix, 'versions', 'extra'))
      writePointer(lay.prefix, 'previous', fault === '上一版' ? null : OLD, style())
      writePointer(lay.prefix, 'current', fault === '指针' ? OLD : NEW, style())
      if (fault === '目标缺失') renameSync(target, other)
      if (fault === '版本') writeFileSync(metadata, versionJson(OLD))
      if (fault === '类别') writeFileSync(metadata, versionJson(NEW, 'release'))
      if (fault === '元数据缺失') rmSync(metadata)
      if (fault === '切换时间') row.switchedAt = null
      if (fault === '起止时间') row.updatedAt = 1
      if (fault === '备份') row.backup = null
      if (fault === '库记录') row.databases = null
      if (fault === '步骤结果') row.reason = 'unexpected'
      if (fault === '目标替身') {
        renameSync(target, other)
        symlinkSync(other, target)
      }
      if (fault === '指针替身') {
        rmSync(join(lay.prefix, 'current'))
        if (style() === 'link') mkdirSync(other)
        else writeFileSync(other, NEW)
        symlinkSync(other, join(lay.prefix, 'current'))
      }
      writeSwitch(lay.switchFile, row)
      const owner = JSON.stringify({ pid: process.pid, at: 1 })
      writeFileSync(lay.lockFile, owner)
      const raw = readFileSync(lay.switchFile, 'utf8')
      const versions = readdirSync(join(lay.prefix, 'versions'))
      const pointers = [linkOf('current'), linkOf('previous')]
      const refused = { ok: false, reason: 'handoff' }
      expect(takeLock(lay.lockFile, { layout: lay })).toEqual(refused)
      expect(takeLock(lay.lockFile, { layout: lay, ticket: 'pending' })).toEqual(refused)
      expect(canStartForUpdate({ ...lay, release: NEW, packageRoot: target }, row)).toBe(false)
      await expect(runSwitch(fake.deps, { confirm: false, auto: true })).rejects.toThrow('dfs-console status')
      await expect(resume(fake.deps, row)).rejects.toThrow('dfs-console status')
      await expect(bootResume(fake.deps, row, async () => 'started')).rejects.toThrow('dfs-console status')
      pruneVersions(fake.deps)
      expect(readFileSync(lay.switchFile, 'utf8')).toBe(raw)
      expect(readFileSync(lay.lockFile, 'utf8')).toBe(owner)
      expect(existsSync(`${lay.lockFile}.resume.sqlite`)).toBe(false)
      expect(readFileSync(saved, 'utf8')).toBe('saved')
      expect(existsSync(lay.downloads)).toBe(true)
      expect(readdirSync(join(lay.prefix, 'versions'))).toEqual(versions)
      expect([linkOf('current'), linkOf('previous')]).toEqual(pointers)
      expect(fake.calls).toEqual([])
    })

    it('核验应答期间指针回到原版，保留 switched 和候选，不解维护', async () => {
      const fake = fakeDeps({ release: null, file: null })
      const lay = fake.deps.layout
      const row = openRecord('switched')
      writePointer(lay.prefix, 'current', NEW, style())
      writePointer(lay.prefix, 'previous', OLD, style())
      fake.state.running = NEW
      fake.deps.pageStatus = async () => {
        writePointer(lay.prefix, 'current', OLD, style())
        return { status: 200 }
      }
      await expect(resume(fake.deps, row)).rejects.toThrow('dfs-console status')
      expect(readSwitch(lay.switchFile)).toEqual(row)
      expect(fake.calls.filter((line) => line === 'control health')).toHaveLength(1)
      expect(fake.calls).not.toContain('control maintenance-end')
      expect(existsSync(join(lay.prefix, 'versions', NEW))).toBe(true)
    })

    linuxOnly.each(['boot', 'resume'] as const)('verified 错位时 %s 不收尾或清理', async (entry) => {
      const fake = fakeDeps({ release: null, file: null })
      const row = openRecord('verified')
      row.switchedAt = row.startedAt
      row.backup = join(root, 'backup')
      mkdirSync(row.backup)
      writeFileSync(join(row.backup, 'saved'), 'backup')
      writeSwitch(layout().switchFile, row)
      writePointer(layout().prefix, 'previous', OLD, style())
      mkdirSync(layout().downloads)
      writeFileSync(join(layout().downloads, 'package'), 'download')
      const result = entry === 'boot' ? bootResume(fake.deps, row, async () => 'started') : resume(fake.deps, row)
      await expect(result).rejects.toThrow('dfs-console status')
      expect(readSwitch(layout().switchFile)?.step).toBe('verified')
      expect(existsSync(join(layout().prefix, 'versions', NEW))).toBe(true)
      expect(readFileSync(join(row.backup, 'saved'), 'utf8')).toBe('backup')
      expect(readFileSync(join(layout().downloads, 'package'), 'utf8')).toBe('download')
      expect(fake.calls).toEqual([])
    })

    function interruptedRecovery(reason: string) {
      const fake = fakeDeps({ release: null, file: null })
      const lay = fake.deps.layout
      const row = openRecord('recovery')
      row.reason = reason
      if (row.outcome) row.outcome.reason = reason
      writeSwitch(lay.switchFile, row)
      writeFileSync(join(root, 'backup'), 'saved')
      writeFileSync(join(lay.prefix, 'install.json'), JSON.stringify(lay))
      makeDb(join(lay.dataDir, 'console.db'), 14)
      writePointer(lay.prefix, 'previous', OLD, style())
      writePointer(lay.prefix, 'current', NEW, style())
      fake.state.active = false
      const lock = takeLock(lay.lockFile, { layout: lay })
      if (!lock.ok) throw new Error('missing lock')
      const deps = { ...fake.deps, ownsLock: () => lock.owns() }
      return { deps, lay, row, lock, fake }
    }
    linuxOnly.each(['', 'detail'])('手动持锁，恢复记录已写但未回指 %j，只核验本次恢复页', async (reason) => {
      const { deps, lay, row, lock, fake } = interruptedRecovery(reason)
      if (reason) deps.layout = { ...lay, packageRoot: join(lay.prefix, 'versions', NEW), release: NEW }
      const manager = deps.systemctl
      const events: string[] = []
      deps.systemctl = async (args) => {
        if (args[0] === 'start') {
          events.push('start')
          const other = takeLock(lay.lockFile, { layout: lay, timeout: 0 })
          expect(other).toEqual({ ok: false, reason: process.pid })
          events.push('boot busy')
          const actual = join(lay.prefix, 'versions', linkOf('current') ?? '')
          expect(serviceStartup(actual, true, lay).record?.step).toBe('recovery')
        }
        return manager(args)
      }
      deps.pageStatus = async () => {
        events.push('recovery')
        return { status: 503, recovery: recoveryTag(row.id, OLD) }
      }
      try {
        expect((await resume(deps, row))?.kind).toBe('kept-new')
        expect(events).toEqual(['start', 'boot busy', 'recovery'])
        expect(linkOf('current')).toBe(OLD)
        expect(readSwitch(lay.switchFile)).toMatchObject({
          step: 'recovery',
          reason: reason || copyOf(serverUpdateCopy).noStartDetail,
        })
        expect(fake.calls.some((call) => call.startsWith('control'))).toBe(false)
        expect(existsSync(join(lay.prefix, 'versions', NEW))).toBe(true)
        expect(readFileSync(join(root, 'backup'), 'utf8')).toBe('saved')
        expect(userVersion(join(lay.dataDir, 'console.db'))).toBe(14)
      } finally {
        lock.release()
      }
    })
    it.each([
      '指针错位',
      '前版错位',
      ...(target === 'linux' ? ['换锁', '换记录', '换候选', '占用', '未知', '已启动'] : []),
    ])('手动回指前遇到%s，不写原因、不切换或启动', async (issue) => {
      const { deps, lay, row, lock, fake } = interruptedRecovery('')
      const manager = deps.systemctl
      const replacement = { ...row, id: 'other' }
      let changed = false
      deps.systemctl = async (args) => {
        if (args[0] === 'is-active' && !changed) {
          changed = true
          if (issue === '换锁') {
            const text = readFileSync(lay.lockFile, 'utf8')
            renameSync(lay.lockFile, `${lay.lockFile}.old`)
            writeFileSync(lay.lockFile, text)
          }
          if (issue === '换记录') writeSwitch(lay.switchFile, replacement)
          if (issue === '换候选')
            writeFileSync(join(lay.prefix, 'versions', NEW, 'version.json'), versionJson(NEW, 'release'))
          if (issue === '指针错位') writePointer(lay.prefix, 'current', 'third', style())
          if (issue === '前版错位') writePointer(lay.prefix, 'previous', NEW, style())
          if (issue === '占用') writeFileSync(join(lay.dataDir, 'console.lock'), '{')
          if (issue === '未知') return { ok: false, out: 'unavailable' }
          if (issue === '已启动') return { ok: true, out: 'active' }
        }
        return manager(args)
      }
      try {
        await expect(resume(deps, row)).rejects.toThrow()
        expect(changed).toBe(true)
        expect(readSwitch(lay.switchFile)).toMatchObject({
          step: 'recovery',
          id: issue === '换记录' ? 'other' : 'r1',
          reason: '',
        })
        expect(linkOf('current')).toBe(issue === '指针错位' ? 'third' : NEW)
        expect(fake.calls.some((call) => /^(start|stop|control)/.test(call))).toBe(false)
        expect(existsSync(join(lay.prefix, 'versions', NEW))).toBe(true)
        expect(readFileSync(join(root, 'backup'), 'utf8')).toBe('saved')
      } finally {
        lock.release()
      }
      expect(existsSync(lay.lockFile)).toBe(issue === '换锁')
    })

    linuxOnly.each(['before', 'reset', 'page'] as const)('手动恢复时失去换版锁 %s，不越过下一步', async (moment) => {
      const { deps, lay, row, lock, fake } = interruptedRecovery('detail')
      const manager = deps.systemctl
      if (moment === 'before') lock.release()
      deps.systemctl = async (args) => {
        if (moment === 'reset' && args[0] === 'reset-failed') lock.release()
        return manager(args)
      }
      deps.pageStatus = async () => {
        if (moment === 'page') lock.release()
        return { status: 503, recovery: recoveryTag(row.id, OLD) }
      }
      try {
        await expect(resume(deps, row)).rejects.toThrow('dfs-console status')
        expect(linkOf('current')).toBe(moment === 'before' ? NEW : OLD)
        expect(fake.calls.filter((call) => call.startsWith('start'))).toHaveLength(moment === 'page' ? 1 : 0)
        expect(fake.calls.some((call) => call.startsWith('control'))).toBe(false)
        expect(readSwitch(lay.switchFile)).toEqual(row)
        expect(existsSync(join(lay.prefix, 'versions', NEW))).toBe(true)
        expect(readFileSync(join(root, 'backup'), 'utf8')).toBe('saved')
      } finally {
        lock.release()
      }
    })

    it('开机时在恢复模式：current 指回旧版，记录留着', async () => {
      const { deps, row, lock } = interruptedRecovery('detail')
      try {
        await bootResume(deps, row, async () => {
          throw new Error('unexpected dispatch')
        })
        expect(linkOf('current')).toBe(OLD)
        expect(readSwitch(layout().switchFile)?.step).toBe('recovery')
      } finally {
        lock.release()
      }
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
})
