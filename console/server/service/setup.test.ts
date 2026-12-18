import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { copyOf } from '@dfs/contracts'
import { dataCompatible } from '@dfs/updater/data'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { serviceCopy } from '../copy/service.ts'
import { switchFileIn } from '../server-update/layout.ts'
import * as switches from '../server-update/switch-record.ts'
import { SWITCH_STEPS, type SwitchRecord, writeSwitch } from '../server-update/switch-record.ts'
import { readInstallRecord } from './install.ts'
import { readPointer, writePointer } from './pointer.ts'
import { setupPackage } from './setup.ts'
import { checkSetup } from './setup-check.ts'

const [A, B, C, D] = ['a', 'b', 'c', 'd'].map((id) => `0.6.0+20261217T010203Z.${id.repeat(12)}`)
let root: string
let prefix: string
let state: string
let file: string
let versions: string
const manager = {
  running: vi.fn(async () => true),
  stop: vi.fn(async () => {}),
  start: vi.fn(async () => {}),
}

const service = vi.fn(() => manager)

function unpack(name: string) {
  const dir = join(versions, name)
  const [version, build] = name.split('+')
  mkdirSync(dir, { recursive: true })
  writeFileSync(
    join(dir, 'version.json'),
    JSON.stringify({ version, build, platform: 'win32', arch: 'x64', edition: 'release' }),
  )
}

function setup(name: string, log: (line: string) => void = () => {}) {
  return setupPackage({
    prefix,
    packageRoot: join(versions, name),
    platform: 'win32',
    dataDir: join(prefix, 'data'),
    service,
    log,
  })
}

function record(): SwitchRecord {
  return {
    id: 'abc123',
    step: 'rolling-back',
    from: B,
    fromDir: B,
    to: C,
    toDir: C,
    previousDir: A,
    startedAt: 1,
    updatedAt: 3,
    switchedAt: 2,
    backup: join(prefix, 'backup'),
    databases: { 'console.db': 2 },
    reason: 'error',
    verdict: { compatible: true, newer: [], missing: [], unreadable: [] },
    outcome: null,
  }
}

function installed(): SwitchRecord {
  return {
    ...record(),
    step: 'done',
    reason: null,
    verdict: null,
    outcome: { kind: 'installed', from: B, to: C, at: 3, reason: null, log: null, backups: null },
  }
}

function canceled(backup: string | null = null): SwitchRecord {
  return { ...installed(), startedAt: 5, updatedAt: 6, switchedAt: null, backup, databases: null, outcome: null }
}

function prepare(current = C, previous = B) {
  for (const name of [A, B, C]) unpack(name)
  writePointer(prefix, 'current', current, 'file')
  writePointer(prefix, 'previous', previous, 'file')
  mkdirSync(state)
  mkdirSync(join(prefix, 'data'))
  writeFileSync(join(prefix, 'data', 'keep'), 'data')
  writeFileSync(
    join(prefix, 'install.json'),
    JSON.stringify({
      unit: 'test',
      unitDir: '',
      port: 9010,
      stateDir: state,
      dataDir: join(prefix, 'data'),
      linkDir: null,
    }),
  )
}

function snapshot() {
  return readdirSync(root, { recursive: true, encoding: 'utf8' })
    .sort()
    .map((name) => {
      const path = join(root, name)
      const info = lstatSync(path)
      return [name, info.ino, info.ctimeMs, info.isFile() ? readFileSync(path, 'utf8') : null]
    })
}

async function blocked(name = D, location?: string) {
  const before = snapshot()
  const message = location ? copyOf(serviceCopy).setupBlocked(location) : /换版|update/
  expect(() => checkSetup(prefix)).toThrow(message)
  await expect(setup(name)).rejects.toThrow(message)
  expect(snapshot()).toEqual(before)
  expect(service).not.toHaveBeenCalled()
  expect(manager.running).not.toHaveBeenCalled()
  expect(manager.stop).not.toHaveBeenCalled()
  expect(manager.start).not.toHaveBeenCalled()
}

async function blockedReinstall(current = C, location?: string) {
  await blocked(current, location)
  unpack(D)
  await blocked(D, location)
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), '服务 安装-'))
  prefix = join(root, '安装目录')
  state = join(root, '外置状态目录')
  file = switchFileIn(state)
  versions = join(prefix, 'versions')
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.clearAllMocks()
  rmSync(root, { recursive: true, force: true })
})

describe('Windows 服务包 setup', () => {
  it.each(SWITCH_STEPS.filter((step) => step !== 'done'))(
    '%s 时在解包前拦截，已解包也不动指针、安装记录和回退版本',
    async (step) => {
      prepare()
      writeSwitch(file, { ...record(), step })
      const before = snapshot()
      expect(() => checkSetup(prefix)).toThrow(/换版|update/)
      expect(snapshot()).toEqual(before)
      unpack(D)
      await blocked()
    },
  )

  it.each([A, B, C])('回退时重装已有构建 %s 也不允许覆盖', async (name) => {
    prepare()
    writeSwitch(file, record())
    await blocked(name)
  })

  it.each(['{', 'null', '{"step":"done"}', '{"step":"unknown"}'])('记录损坏或无法识别 %s', async (text) => {
    prepare()
    unpack(D)
    writeFileSync(file, text)
    await blocked()
  })

  it('只改成 done、缺字段、目标不符或未知协议不能证明已完成', async () => {
    prepare()
    unpack(D)
    for (const patch of [
      { ...record(), step: 'done' },
      { id: undefined },
      { fromDir: C },
      { startedAt: 4 },
      { outcome: null },
      { resumeProtocol: 2 },
    ]) {
      writeFileSync(file, JSON.stringify({ ...installed(), ...patch }))
      await blocked()
    }
  })

  it('已存在的记录读不出时，不能当成没换过版', async () => {
    prepare()
    unpack(D)
    writeSwitch(file, installed())
    vi.spyOn(switches, 'readSwitch').mockReturnValue(null)
    await blocked()
  })

  it.each([undefined, 1])(
    '登记为空的外置目录时，默认目录中的恢复记录仍保护候选构建（协议 %s）',
    async (resumeProtocol) => {
      prepare(B, resumeProtocol ? A : B)
      const dir = join(prefix, 'state')
      const row = record()
      const recovery = {
        ...row,
        resumeProtocol,
        step: 'recovery',
        verdict: dataCompatible({ 'console.db': 2 }, { 'console.db': 3 }),
        outcome: {
          kind: 'kept-new',
          from: B,
          to: C,
          at: 3,
          reason: row.reason,
          backups: row.backup,
          log: join(dir, 'update.log'),
        },
      } as const
      writeSwitch(switchFileIn(dir), recovery)
      await blockedReinstall(B, switchFileIn(dir))
    },
  )

  it('外置目录已完成时，默认记录损坏或终态矛盾仍中止并指出原记录', async () => {
    prepare()
    writeSwitch(file, installed())
    const original = switchFileIn(join(prefix, 'state'))
    writeSwitch(original, { ...installed(), outcome: null })
    await blockedReinstall(C, original)
    writeFileSync(original, '{')
    await blocked(D, original)
  })

  it('默认记录也已完成时，重装仍沿用外置目录，保留默认记录', async () => {
    prepare()
    const original = switchFileIn(join(prefix, 'state'))
    writeSwitch(original, installed())
    const saved = readFileSync(original, 'utf8')
    expect(checkSetup(prefix)?.stateDir).toBe(state)
    unpack(D)
    await setup(D)
    expect(readInstallRecord(prefix)?.stateDir).toBe(state)
    expect(readPointer(prefix, 'current', 'file')).toBe(D)
    expect(readFileSync(original, 'utf8')).toBe(saved)
  })

  it('登记的状态目录已丢失时，不猜测或创建目录，也不清理回退构建', async () => {
    prepare()
    writeSwitch(file, record())
    const install = readInstallRecord(prefix)
    writeFileSync(join(prefix, 'install.json'), JSON.stringify({ ...install, stateDir: join(prefix, '不存在') }))
    await blockedReinstall()
  })

  it.each(['current', 'previous'])('没有安装记录且只剩 %s 指针时，不按初装处理', async (name) => {
    prepare()
    writeSwitch(file, record())
    rmSync(join(prefix, 'install.json'))
    rmSync(join(prefix, name === 'current' ? 'previous' : 'current'))
    await blockedReinstall()
  })

  it('没有安装记录时，悬空的指针也算已有安装的痕迹', async () => {
    unpack(D)
    symlinkSync(join(prefix, 'missing'), join(prefix, 'previous'))
    await blocked()
  })

  it('状态目录不是目录时不能确定有没有换版记录', async () => {
    prepare()
    unpack(D)
    rmSync(state, { recursive: true })
    writeFileSync(state, 'invalid')
    await blocked()
  })

  it('目录或悬空链接占用记录路径时也中止', async () => {
    prepare()
    unpack(D)
    mkdirSync(file)
    await blocked()
    rmSync(file, { recursive: true })
    symlinkSync(join(prefix, 'missing'), file)
    await blocked()
  })

  it('没有安装记录时仍查默认目录，安装记录损坏时不猜状态目录', async () => {
    unpack(D)
    const path = switchFileIn(join(prefix, 'state'))
    writeSwitch(path, record())
    await blocked()
    rmSync(path)
    writeFileSync(join(prefix, 'install.json'), '{')
    await blocked()
  })

  it('安装记录里的数据目录和端口要能用于停启原服务', async () => {
    prepare()
    unpack(D)
    const original = readInstallRecord(prefix)
    for (const patch of [
      { dataDir: 'relative' },
      { dataDir: join(prefix, 'data\0bad') },
      { stateDir: join(prefix, 'state\0bad') },
      { port: undefined },
      { port: '9010' },
      { port: 0 },
      { port: 65536 },
      { port: 1.5 },
    ]) {
      writeFileSync(join(prefix, 'install.json'), JSON.stringify({ ...original, ...patch }))
      await blocked()
    }
  })

  it('初装、同版本不同构建、同构建重装，使用文件指针，只在换构建时停启', async () => {
    expect(checkSetup(prefix)).toBeNull()
    unpack(A)
    expect(checkSetup(prefix)).toBeNull()
    manager.running.mockResolvedValueOnce(false)
    await setup(A)
    expect(readFileSync(join(prefix, 'current'), 'utf8')).toBe(`${A}\r\n`)
    expect(readPointer(prefix, 'previous', 'file')).toBeNull()
    expect(readInstallRecord(prefix)?.stateDir).toBe(join(prefix, 'state'))
    unpack(B)
    await setup(B)
    await setup(B)
    expect(readPointer(prefix, 'current', 'file')).toBe(B)
    expect(readPointer(prefix, 'previous', 'file')).toBe(A)
    expect(readdirSync(versions).sort()).toEqual([A, B])
    expect(manager.stop).toHaveBeenCalledTimes(1)
    expect(manager.start).toHaveBeenCalledTimes(1)
  })

  it.each([true, false])('重启结束后才报告安装成功（重启成功 %s）', async (ok) => {
    prepare()
    unpack(D)
    const log = vi.fn()
    const success = copyOf(serviceCopy).setupDone(D, join(prefix, 'data'))
    let reportedEarly = false
    manager.start.mockImplementationOnce(async () => {
      await Promise.resolve()
      reportedEarly = log.mock.calls.some(([line]) => line === success)
      if (!ok) throw new Error('restart failed')
    })
    if (ok) {
      await setup(D, log)
      expect(log).toHaveBeenCalledWith(success)
    } else {
      await expect(setup(D, log)).rejects.toThrow('restart failed')
      expect(log).not.toHaveBeenCalledWith(success)
    }
    expect(reportedEarly).toBe(false)
    expect(manager.start).toHaveBeenCalledTimes(1)
  })

  it('换版已完成，重装只保留本次和上一次的构建，沿用原状态目录', async () => {
    prepare()
    writeSwitch(file, installed())
    const old = readFileSync(file, 'utf8')
    checkSetup(prefix)
    unpack(D)
    await setup(D)
    expect(readPointer(prefix, 'current', 'file')).toBe(D)
    expect(readPointer(prefix, 'previous', 'file')).toBe(C)
    expect(readdirSync(versions).sort()).toEqual([C, D])
    expect(readFileSync(file, 'utf8')).toBe(old)
    expect(readInstallRecord(prefix)?.stateDir).toBe(state)
  })

  it('回退判定与库清单矛盾时保留现场，允许旧版退出恢复后留下原判定', async () => {
    prepare(B, A)
    unpack(D)
    const row = record()
    const outcome = {
      kind: 'rolled-back',
      from: B,
      to: C,
      at: 3,
      reason: row.reason,
      log: join(state, 'log'),
      backups: row.backup,
    } as const
    const done = { ...row, step: 'done', outcome } as const
    const db = { 'console.db': 2 }
    const clean = dataCompatible(db, db)
    for (const verdict of [
      { ...clean, compatible: false },
      { ...clean, newer: ['console.db'] },
      { ...clean, missing: ['console.db'] },
      { ...clean, unreadable: ['console.db'] },
      { ...clean, compatible: false, missing: [''] },
      { ...clean, compatible: false, unreadable: ['console.db\0'] },
    ]) {
      writeSwitch(file, { ...done, verdict })
      await blocked()
    }
    const incompatible: Record<string, number>[] = [{}, { 'console.db': -1 }, { 'console.db': 3 }]
    for (const after of incompatible) {
      writeSwitch(file, { ...done, verdict: dataCompatible(db, after) })
      checkSetup(prefix)
    }
    const repaired = { ...done, resumeProtocol: 1, reason: '服务启动失败，管理器未提供原因。' }
    writeSwitch(file, { ...repaired, outcome: { ...outcome, reason: repaired.reason } })
    await setup(D)
    expect(readPointer(prefix, 'previous', 'file')).toBe(B)
  })

  it.each([false, true])('遇忙沿用其他版本的结果时核对类型和字段（已快照 %s）', async (snapshotted) => {
    prepare(B, A)
    unpack(D)
    const row = canceled(snapshotted ? join(prefix, 'backup') : null)
    const ok = { kind: 'installed', from: A, to: B, at: 4, reason: null, log: null, backups: null } as const
    const failed = { ...ok, kind: 'not-installed', reason: 'interrupted', log: join(state, 'log') } as const
    const rollback = { ...failed, kind: 'rolled-back', backups: join(prefix, 'old') } as const
    for (const outcome of [
      { ...ok, to: A },
      { ...ok, at: 6 },
      { ...ok, reason: 'error' },
      { ...ok, log: failed.log },
      { ...ok, backups: rollback.backups },
      { ...failed, reason: '  ' },
      { ...failed, log: null },
      { ...rollback, backups: null },
      { ...rollback, reason: null },
      { ...failed, log: join(state, 'log\0bad') },
      { ...rollback, backups: join(prefix, 'old\0bad') },
    ]) {
      writeSwitch(file, { ...row, outcome })
      await blocked()
    }
    for (const outcome of [ok, failed, rollback]) {
      writeSwitch(file, { ...row, outcome })
      checkSetup(prefix)
      writeSwitch(file, { ...row, outcome: { ...outcome, at: row.startedAt } })
      checkSetup(prefix)
    }
    await setup(D)
    expect(readPointer(prefix, 'previous', 'file')).toBe(B)
  })

  it('同毫秒同一组版本按本次未安装核验，已记录库版本就不能沿用旧结果', async () => {
    prepare(B, A)
    unpack(D)
    const row = canceled(join(prefix, 'backup'))
    const failed = {
      kind: 'not-installed',
      from: B,
      to: C,
      at: row.startedAt,
      reason: 'interrupted',
      log: join(state, 'log'),
      backups: row.backup,
    } as const
    for (const outcome of [
      { ...failed, backups: null },
      { ...failed, kind: 'rolled-back' as const },
      { ...failed, kind: 'installed' as const, reason: null, log: null, backups: null },
    ]) {
      writeSwitch(file, { ...row, outcome })
      await blocked()
    }
    const stopped = { ...row, databases: {} }
    writeSwitch(file, { ...stopped, outcome: { ...failed, at: 4 } })
    await blocked()
    writeSwitch(file, { ...stopped, outcome: { ...failed, from: A } })
    await blocked()
    writeSwitch(file, { ...stopped, outcome: failed })
    checkSetup(prefix)
  })

  it.each([undefined, 1])('协议 %s 允许取消、未安装和已有的成功结果', (resumeProtocol) => {
    prepare()
    const prior = { ...installed(), resumeProtocol }
    writeSwitch(file, prior)
    checkSetup(prefix)
    const busy = { ...canceled(), resumeProtocol, outcome: prior.outcome }
    writeSwitch(file, busy)
    checkSetup(prefix)
    for (const backup of [null, join(prefix, 'backup')]) {
      const row = { ...canceled(backup), resumeProtocol }
      writeSwitch(file, row)
      checkSetup(prefix)
      writeSwitch(file, {
        ...row,
        outcome: {
          kind: 'not-installed',
          from: B,
          to: C,
          at: 6,
          reason: 'interrupted',
          log: join(state, 'log'),
          backups: backup,
        },
      })
      checkSetup(prefix)
    }
  })

  it('不能用含空字符的备份路径确认终态', async () => {
    prepare()
    unpack(D)
    writeSwitch(file, { ...installed(), backup: join(prefix, 'backup\0bad') })
    await blocked()
  })
})
