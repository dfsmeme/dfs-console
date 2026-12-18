import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { tempDir } from '../testing.ts'
import type { LoginItem } from './login-item.ts'
import { writePointer } from './pointer.ts'
import { superviseCommand, supervisedServiceManager } from './supervised-service.ts'
import { readSupervisor, supervisorFiles, unitStateOf, writeSupervisor } from './supervisor.ts'

const temps: ReturnType<typeof tempDir>[] = []
afterEach(() => {
  for (const temp of temps.splice(0)) temp.remove()
})

function setup(options: { exitOnShutdown?: boolean; platform?: string; startedPid?: number } = {}) {
  const temp = tempDir()
  temps.push(temp)
  const prefix = join(temp.dir, 'prog')
  const stateDir = join(prefix, 'state')
  mkdirSync(join(prefix, 'versions', '0.6.0+a'), { recursive: true })
  writePointer(prefix, 'current', '0.6.0+a', 'file')
  const live = new Set<number>()
  const calls: string[] = []
  let enabled = false
  const loginItem: LoginItem = {
    enabled: async () => enabled,
    set: async (on) => {
      enabled = on
    },
  }
  writeFileSync(join(prefix, 'console.lock'), JSON.stringify({ instanceId: 'id', pid: 101, kind: 'service' }))
  const manager = supervisedServiceManager({
    dataDir: prefix,
    platform: options.platform,
    prefix,
    stateDir,
    control: { path: 'pipe', tokenFile: 'token' },
    loginItem,
    alive: (pid) => live.has(pid),
    spawn: async (command) => {
      calls.push(`spawn ${command.slice(-3).join(' ')}`)
      live.add(100)
      return { pid: options.startedPid ?? 100 }
    },
    ask: (async (_target: unknown, path: string) => {
      calls.push(`control ${path}`)
      if (path === '/service-owner') return { ok: true, value: { prefix, pid: 101, parentPid: 100, instanceId: 'id' } }
      if (options.exitOnShutdown !== false) {
        live.delete(100)
        live.delete(101)
      }
      return { ok: true, value: {} }
    }) as never,
    sleep: async () => {},
    graceMs: 5,
  })
  return { prefix, stateDir, manager, live, calls }
}

describe.each(['darwin', 'win32'])('%s 看护进程号', (platform) => {
  const active = { pid: 42, serverPid: 43, phase: 'running' as const, reason: null, at: 0 }
  const limit = 2147483647

  it.each([
    { ...active, pid: limit + 1 },
    { ...active, serverPid: limit + 1 },
    { ...active, phase: 'stopping' as const, serverPid: 42 },
    { ...active, phase: 'stopping' as const, serverPid: limit + 1 },
  ])('异常记录 %j 不按已停或正在停止处理', async (state) => {
    const { stateDir, manager, calls, live } = setup({ platform })
    const file = supervisorFiles(stateDir).state
    mkdirSync(stateDir, { recursive: true })
    const text = JSON.stringify(state)
    writeFileSync(file, text)
    if (state.phase === 'stopping') live.add(state.pid)
    let probes = 0
    expect(() =>
      unitStateOf(state, () => {
        probes++
        return false
      }),
    ).toThrow()
    expect(probes).toBe(0)
    for (const verb of ['is-active', 'show', 'start', 'stop', 'reset-failed', 'status'])
      await expect(manager([verb, '--no-block'])).rejects.toThrow(file)
    expect(readFileSync(file, 'utf8')).toBe(text)
    expect(calls).toEqual([])
  })
  it.each([0, limit + 1])('受理后进程号 %d 不明确，不能记作已启动', async (startedPid) => {
    const { stateDir, manager, calls } = setup({ platform, startedPid })
    expect(await manager(['start', '--no-block'])).toMatchObject({ ok: false, unconfirmed: true })
    expect(calls).toHaveLength(1)
    expect(readSupervisor(stateDir)).toBeNull()
  })
  it('初装前或只有看护文件缺失可视作未运行，已有安装丢失整个状态目录则不能确认', async () => {
    const { stateDir, prefix, manager, calls } = setup({ platform })
    expect((await manager(['is-active'])).out).toBe('inactive')
    writeFileSync(join(prefix, 'install.json'), JSON.stringify({ stateDir, prefix }))
    for (const verb of ['is-active', 'show', 'start', 'stop', 'reset-failed', 'status'])
      await expect(manager([verb, '--no-block'])).rejects.toThrow(stateDir)
    expect(existsSync(stateDir)).toBe(false)
    expect(calls).toEqual([])
    mkdirSync(stateDir)
    expect((await manager(['is-active'])).out).toBe('inactive')
  })
  it('范围上限有效，停止中允许尚无子进程或有不同的子进程', async () => {
    const { stateDir, manager, live } = setup({ platform })
    live.add(limit)
    writeSupervisor(stateDir, { ...active, pid: limit })
    expect((await manager(['is-active'])).out).toBe('active')
    for (const serverPid of [0, 43]) {
      writeSupervisor(stateDir, { ...active, pid: limit, phase: 'stopping', serverPid })
      expect((await manager(['is-active'])).out).toBe('deactivating')
    }
    live.add(42)
    writeSupervisor(stateDir, { ...active, serverPid: limit })
    expect((await manager(['show'])).out).toBe(String(limit))
  })
})

describe('Windows 上的服务管理（看护进程 + 登录项）', () => {
  it('起：经当前版本的 node 拉起看护进程，马上记成"在起"，已在跑就不再起第二份', async () => {
    const { prefix, stateDir, manager, calls } = setup()
    expect(superviseCommand(prefix, 'win32').slice(-3)).toEqual(['supervise', '--prefix', prefix])
    expect(superviseCommand(prefix, 'win32')[0]).toBe(join(prefix, 'versions', '0.6.0+a', 'node/node.exe'))
    expect(superviseCommand(prefix, 'win32')[1]).toBe(
      join(prefix, 'versions', '0.6.0+a', 'app/console/dist-release/service.js'),
    )
    expect(superviseCommand(prefix, 'darwin')[0]).toBe(join(prefix, 'current', 'bin', 'dfs-console'))
    expect((await manager(['is-active'])).out).toBe('inactive')
    expect((await manager(['start', '--no-block'])).ok).toBe(true)
    expect(readSupervisor(stateDir)).toMatchObject({ pid: 100, phase: 'starting' })
    expect((await manager(['is-active'])).out).toBe('activating')
    await manager(['start'])
    expect(calls.filter((call) => call.startsWith('spawn'))).toHaveLength(1)
  })

  it('MainPID 是服务进程（看护进程在跑时），对得上数据目录锁里的 pid', async () => {
    const { stateDir, manager, live } = setup()
    live.add(100)
    writeSupervisor(stateDir, { pid: 100, phase: 'running', serverPid: 101, reason: null, at: 0 })
    expect((await manager(['show', '-p', 'MainPID', '--value'])).out).toBe('101')
    expect((await manager(['is-active'])).out).toBe('active')
    live.delete(100)
    expect((await manager(['show', '-p', 'MainPID', '--value'])).out).toBe('0')
  })

  it('停：核验看护进程和持锁实例后让服务自己退，不写全局停止标记', async () => {
    const { stateDir, manager, live, calls } = setup()
    live.add(100)
    live.add(101)
    writeSupervisor(stateDir, { pid: 100, phase: 'running', serverPid: 101, reason: null, at: 0 })
    expect((await manager(['stop'])).ok).toBe(true)
    expect(calls).toEqual(['control /service-owner', 'control /supervised-shutdown'])
    expect(existsSync(supervisorFiles(stateDir).stop)).toBe(false)
  })

  it('停：服务不理，超时失败，不按记录的 PID 杀进程树', async () => {
    const { stateDir, manager, live, calls } = setup({ exitOnShutdown: false })
    live.add(100)
    live.add(101)
    writeSupervisor(stateDir, { pid: 100, phase: 'running', serverPid: 101, reason: null, at: 0 })
    expect((await manager(['stop'])).ok).toBe(false)
    expect(calls).toEqual(['control /service-owner', 'control /supervised-shutdown'])
    expect(readSupervisor(stateDir)?.phase).toBe('running')
    expect(live.has(100)).toBe(true)
    expect(live.has(101)).toBe(true)
    expect(existsSync(supervisorFiles(stateDir).stop)).toBe(false)
  })

  it('旧启动记录的 PID 被复用，未拿到对应服务的锁就拒绝', async () => {
    const { stateDir, manager, live, calls } = setup()
    live.add(100)
    writeSupervisor(stateDir, { pid: 100, phase: 'starting', serverPid: 0, reason: null, at: 0 })
    expect((await manager(['stop'])).ok).toBe(false)
    expect(calls).toEqual([])
    expect(existsSync(supervisorFiles(stateDir).stop)).toBe(false)
  })

  it('失败状态：reset-failed 清掉；登录项就是 is-enabled、enable、disable', async () => {
    const { stateDir, manager } = setup()
    writeSupervisor(stateDir, { pid: 100, phase: 'failed', serverPid: 0, reason: 'exit 3', at: 0 })
    expect((await manager(['is-active'])).out).toBe('failed')
    expect((await manager(['status'])).out).toContain('exit 3')
    await manager(['reset-failed'])
    expect((await manager(['is-active'])).out).toBe('inactive')
    expect((await manager(['is-enabled'])).out).toBe('disabled')
    await manager(['enable'])
    expect((await manager(['is-enabled'])).out).toBe('enabled')
    await manager(['disable'])
    expect((await manager(['is-enabled'])).out).toBe('disabled')
    expect((await manager(['daemon-reload'])).ok).toBe(true)
    expect((await manager(['mask'])).ok).toBe(false)
  })
})
