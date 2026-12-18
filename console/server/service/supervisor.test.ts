import { spawn } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { tempDir } from '../testing.ts'
import {
  exitDecision,
  readSupervisor,
  serverEnv,
  supervise,
  supervisorFiles,
  unitStateOf,
  writeSupervisor,
} from './supervisor.ts'
import { RESTART_BURST } from './unit.ts'

const temps: ReturnType<typeof tempDir>[] = []
afterEach(() => {
  for (const temp of temps.splice(0)) temp.remove()
})

function stateDir() {
  const temp = tempDir()
  temps.push(temp)
  return temp.dir
}

function exits(code: number) {
  return () => spawn(process.execPath, ['-e', `process.exit(${code})`], { stdio: 'ignore' })
}

describe('看护进程（Windows 上替 systemd 拉起服务）', () => {
  it('正常退出、要停时不重起；数据目录被占、库打不开（3、4）不重起；其余有限次重起', () => {
    const now = 1_000_000
    expect(exitDecision({ code: 0, stopRequested: false, starts: [now], now })).toBe('stop')
    expect(exitDecision({ code: 1, stopRequested: true, starts: [now], now })).toBe('stop')
    expect(exitDecision({ code: 3, stopRequested: false, starts: [now], now })).toBe('fail')
    expect(exitDecision({ code: 4, stopRequested: false, starts: [now], now })).toBe('fail')
    expect(exitDecision({ code: 1, stopRequested: false, starts: [now], now })).toBe('restart')
    const burst = Array.from({ length: RESTART_BURST }, (_, i) => now - i * 1000)
    expect(exitDecision({ code: 1, stopRequested: false, starts: burst, now })).toBe('fail')
    const old = burst.map((at) => at - 10 * 60_000)
    expect(exitDecision({ code: 1, stopRequested: false, starts: old, now })).toBe('restart')
  })

  it('重启时另一工作台已持锁，不再运行旧命令或启动服务', async () => {
    const dir = stateDir()
    let calls = 0
    const result = await supervise({
      stateDir: dir,
      blocked: () => (calls ? 'occupied' : null),
      beforeStart: () => {
        calls++
      },
      startServer: exits(1),
      log: () => {},
      sleep: async () => {},
    })
    expect(result).toMatchObject({ phase: 'failed', reason: 'occupied' })
    expect(calls).toBe(1)
  })

  it('一直崩：重起到上限就停在失败，不再拉', async () => {
    const dir = stateDir()
    let started = 0
    const final = await supervise({
      stateDir: dir,
      startServer: () => {
        started += 1
        return exits(1)()
      },
      log: () => {},
      sleep: async () => {},
    })
    expect(started).toBe(RESTART_BURST)
    expect(final.phase).toBe('failed')
    expect(readSupervisor(dir)).toMatchObject({ phase: 'failed', reason: 'exit 1' })
  })

  it('数据目录被占（退出码 3）：起一次就停在失败', async () => {
    const dir = stateDir()
    let started = 0
    const final = await supervise({
      stateDir: dir,
      startServer: () => {
        started += 1
        return exits(3)()
      },
      log: () => {},
      sleep: async () => {},
    })
    expect(started).toBe(1)
    expect(final).toMatchObject({ phase: 'failed', reason: 'exit 3' })
  })

  it('停：先放停止标记，服务退出后看护进程跟着退，标记收掉；每次起之前先跑开机检查', async () => {
    const dir = stateDir()
    const files = supervisorFiles(dir)
    const order: string[] = []
    const final = await supervise({
      stateDir: dir,
      beforeStart: () => order.push('boot'),
      startServer: () => {
        order.push('server')
        writeFileSync(files.stop, 'x')
        return exits(1)()
      },
      log: () => {},
      sleep: async () => {},
    })
    expect(order).toEqual(['boot', 'server'])
    expect(final.phase).toBe('stopped')
    expect(existsSync(files.stop)).toBe(false)
  })

  it('状态文件对到 systemd 的说法；看护进程没了就不算在跑', () => {
    const dir = stateDir()
    const alive = (pid: number) => pid === 42
    expect(unitStateOf(null)).toBe('inactive')
    writeSupervisor(dir, { pid: 42, phase: 'running', serverPid: 43, reason: null, at: 0 })
    expect(unitStateOf(readSupervisor(dir), alive)).toBe('active')
    expect(unitStateOf({ pid: 42, phase: 'starting', serverPid: 0, reason: null, at: 0 }, alive)).toBe('activating')
    expect(unitStateOf({ pid: 7, phase: 'running', serverPid: 8, reason: null, at: 0 }, alive)).toBe('inactive')
    expect(unitStateOf({ pid: 7, phase: 'failed', serverPid: 0, reason: 'exit 3', at: 0 }, alive)).toBe('failed')
  })

  it('服务的环境：数据目录、端口、常驻标记', () => {
    const managed = serverEnv({
      prefix: 'prefix',
      stateDir: 'state',
      dataDir: 'local',
      port: 31111,
      env: { DFS_CONSOLE_DESKTOP: '1', ELECTRON_RUN_AS_NODE: '1' },
    })
    expect(managed).not.toHaveProperty('DFS_CONSOLE_DESKTOP')
    expect(managed).not.toHaveProperty('ELECTRON_RUN_AS_NODE')
    expect(managed.DFS_CONSOLE_SERVICE).toBe('1')
    expect(
      serverEnv({
        prefix: 'prefix',
        stateDir: 'state',
        dataDir: 'C:\\Users\\张三\\.dfs-console',
        port: 9010,
        env: { Path: 'C:\\x' },
      }),
    ).toMatchObject({
      DFS_CONSOLE_HOME: 'C:\\Users\\张三\\.dfs-console',
      PORT: '9010',
      DFS_CONSOLE_SERVICE: '1',
      Path: 'C:\\x',
    })
  })
})
