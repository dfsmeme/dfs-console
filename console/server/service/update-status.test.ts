import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { copyOf, setAmbientLanguage, textLanguage } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import { serverUpdateCopy } from '../copy/server-update.ts'
import { serviceCopy } from '../copy/service.ts'
import { SWITCH_FILE } from '../server-update/switch-record.ts'
import { HANDOFF_EXIT, resumeExitLine } from './exit-codes.ts'
import { type RegRun, RUN_VALUE, runItemCommand, windowsLoginItem } from './login-item.ts'
import { managedLogin } from './managed-login.ts'
import { supervisedServiceManager } from './supervised-service.ts'
import { SUPERVISOR_FILE } from './supervisor.ts'
import { bootFailure, reportUpdateStatus, statusManager } from './update-status.ts'

describe('启动钩子的日志', () => {
  it.each(['zh', 'en'] as const)('%s 区分拒绝接续和启动失败，不能收录命令输出', (language) => {
    const original = textLanguage()
    try {
      setAmbientLanguage(language)
      const result = { status: HANDOFF_EXIT, signal: null, stderr: 'private-output ENOENT' }
      const hint = bootFailure(result, 'state')
      expect(hint).toBe(copyOf(serverUpdateCopy).handoff(join('state', 'update-switch.json')))
      expect(hint).not.toContain('update --resume')
      const retry = copyOf(serverUpdateCopy).resumeExited
      expect(resumeExitLine(HANDOFF_EXIT, null, retry)).toBe(`exit ${HANDOFF_EXIT}`)
      expect(resumeExitLine(1, null, retry)).toBe(`exit 1 ${retry}`)
      expect(resumeExitLine(null, 'SIGTERM', retry)).toBe(`SIGTERM ${retry}`)
      expect(bootFailure({ ...result, status: 1 }, 'state')).toBe(copyOf(serverUpdateCopy).resumeFailed('ENOENT'))
      expect(bootFailure({ ...result, status: 0 }, 'state')).toBeNull()
      expect(bootFailure({ status: null, signal: 'SIGTERM', stderr: 'private-output' }, 'state')).toBe(
        copyOf(serverUpdateCopy).resumeFailed('SIGTERM'),
      )
    } finally {
      setAmbientLanguage(original)
    }
  })
})

describe('只读换版状态', () => {
  it('非零结果区分已停、自启关闭和无法查询，不把失败当成已停', async () => {
    const run = statusManager(async ([, out]) => ({ ok: false, out: out ?? '' }))
    await expect(run(['is-active', 'inactive'])).resolves.toEqual({ ok: false, out: 'inactive' })
    await expect(run(['is-active', 'failed'])).resolves.toEqual({ ok: false, out: 'failed' })
    await expect(run(['is-enabled', 'disabled'])).resolves.toEqual({ ok: false, out: 'disabled' })
    for (const action of ['show', 'is-active', 'is-enabled'])
      await expect(run([action, 'unavailable'])).rejects.toThrow('unavailable')
  })

  it('没有换版记录时只报管理器错误，不推测存在交接', async () => {
    const stateDir = mkdtempSync(join(tmpdir(), 'update-status-'))
    try {
      const lines: string[] = []
      const result = reportUpdateStatus(
        stateDir,
        null,
        (line) => lines.push(line),
        async () => {
          throw new Error('denied')
        },
      )
      await expect(result).rejects.toThrow(copyOf(serviceCopy).statusManagerFailed('denied'))
      expect(lines).toEqual([])
      expect(readdirSync(stateDir)).toEqual([])
    } finally {
      rmSync(stateDir, { recursive: true, force: true })
    }
  })

  it.each(['zh', 'en'] as const)('%s 缺当前包、管理器也拒绝时保留交接提醒，另报管理器错误', async (language) => {
    const original = textLanguage()
    const stateDir = mkdtempSync(join(tmpdir(), 'update-status-'))
    try {
      setAmbientLanguage(language)
      const copy = copyOf(serverUpdateCopy)
      const file = join(stateDir, SWITCH_FILE)
      const raw = JSON.stringify({ id: 'r1', step: 'verified', from: 'A', to: 'B', fromDir: 'A', toDir: 'B' })
      writeFileSync(file, raw)
      const lines: string[] = []
      const result = reportUpdateStatus(
        stateDir,
        null,
        (line) => lines.push(line),
        async () => {
          throw new Error('manager unavailable')
        },
      )
      await expect(result).rejects.toThrow(copyOf(serviceCopy).statusManagerFailed('manager unavailable'))
      expect(lines).toEqual([copy.statusSwitch('verified', 'A', 'B'), copy.handoff(file)])
      expect(readFileSync(file, 'utf8')).toBe(raw)
      expect(readdirSync(stateDir)).toEqual([SWITCH_FILE])
    } finally {
      rmSync(stateDir, { recursive: true, force: true })
      setAmbientLanguage(original)
    }
  })
})

describe('看护进程和登录项的只读状态', () => {
  async function check(
    registry: (prefix: string) => Awaited<ReturnType<RegRun>>,
    enabled: boolean | null,
    state?: string,
  ) {
    const prefix = mkdtempSync(join(tmpdir(), 'managed-status-'))
    try {
      const target = { prefix, stateDir: prefix, unit: 'test', dataDir: join(prefix, 'data'), port: 34000 }
      const file = join(prefix, SWITCH_FILE)
      const supervisor = join(prefix, SUPERVISOR_FILE)
      if (state === 'directory') mkdirSync(supervisor)
      else if (state !== undefined) writeFileSync(supervisor, state)
      writeFileSync(join(prefix, 'install.json'), JSON.stringify(target))
      const raw = JSON.stringify({ id: 'r', step: 'verified', from: 'A', to: 'B', fromDir: 'A', toDir: 'B' })
      writeFileSync(file, raw)
      const calls: string[] = []
      const manager = statusManager(
        supervisedServiceManager({
          ...target,
          platform: 'win32',
          control: { path: 'unused', tokenFile: 'unused' },
          alive: () => false,
          loginItem: windowsLoginItem(prefix, async ([verb]) => {
            calls.push(verb ?? '')
            return registry(prefix)
          }),
        }),
      )
      const lines: string[] = []
      const login = managedLogin({ ...target, manager }, undefined, 'win32')
      const result = reportUpdateStatus(
        prefix,
        null,
        (line) => lines.push(line),
        async () => ({ ours: false, enabled: await login.enabled() }),
      )
      const copy = copyOf(serverUpdateCopy)
      if (enabled === null) {
        await expect(result).rejects.toThrow(copyOf(serviceCopy).statusManagerFailed('').trim())
      } else await expect(result).resolves.toEqual({ ours: false, enabled })
      expect(lines).toEqual([copy.statusSwitch('verified', 'A', 'B'), copy.handoff(file)])
      expect(readFileSync(file, 'utf8')).toBe(raw)
      if (state !== undefined) {
        await expect(manager(['show'])).rejects.toThrow()
        if (state !== 'directory') expect(readFileSync(supervisor, 'utf8')).toBe(state)
        expect(calls).toEqual([])
      } else expect(calls).toEqual(['query'])
    } finally {
      rmSync(prefix, { recursive: true, force: true })
    }
  }

  it('确定没有登录项时才显示关闭', () => check(() => ({ ok: false, out: '', missing: true }), false))
  it('确认登录命令属于本安装时显示开启', () =>
    check((prefix) => ({ ok: true, out: `${RUN_VALUE} REG_SZ ${runItemCommand(prefix)}` }), true))
  it.each(['denied', '', '   '])('登录项查询失败 %j 时另报无法核实并保留交接', (out) =>
    check(() => ({ ok: false, out }), null),
  )
  it('缺少值名和类型的输出不能证明登录项已启用', () =>
    check((prefix) => ({ ok: true, out: runItemCommand(prefix) }), null))
  it('其他安装的登录项不能证明本安装已启用', () =>
    check(() => ({ ok: true, out: `${RUN_VALUE} REG_SZ ${runItemCommand('other')}` }), null))
  const active = { pid: 42, phase: 'running', serverPid: 43, reason: null, at: 0 }
  it.each([
    'directory',
    '{',
    '{"pid":42,"phase":"running"}',
    JSON.stringify({ ...active, phase: 'invalid' }),
    JSON.stringify({ ...active, pid: 0 }),
    JSON.stringify({ ...active, pid: 2147483648 }),
    JSON.stringify({ ...active, serverPid: 2147483648 }),
    JSON.stringify({ ...active, phase: 'stopping', serverPid: 42 }),
    JSON.stringify({ ...active, phase: 'stopping', serverPid: 2147483648 }),
    JSON.stringify({ ...active, serverPid: 0 }),
    JSON.stringify({ ...active, serverPid: 42 }),
    JSON.stringify({ ...active, at: 'unknown' }),
    JSON.stringify({ ...active, reason: 7 }),
  ])('看护记录无法核实时保留交接和原记录 %s', (state) =>
    check(() => ({ ok: false, out: '', missing: true }), null, state),
  )
})
