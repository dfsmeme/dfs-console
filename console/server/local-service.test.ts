import type { IdleReason } from '@dfs/contracts/desktop'
import { Hono } from 'hono'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { MaintenanceView } from '../shared/api.ts'
import type { AppEnv } from './app.ts'
import { controlStop, LocalService, mountLocalServiceRoutes, STOP_LEASE_MS } from './local-service.ts'
import { systemdLoginItem } from './service/login-item.ts'
import type { Systemctl } from './service/systemd.ts'

function fakeLock() {
  let view: MaintenanceView | null = null
  return {
    get view() {
      return view
    },
    begin: vi.fn((reason: MaintenanceView['reason'], to: string | null) => {
      view = { reason, to, since: 1 }
      return view
    }),
    end: vi.fn(() => {
      view = null
    }),
  }
}

function setUp(
  options: { reasons?: IdleReason[][]; enabled?: boolean; failSet?: string; idle?: () => Promise<IdleReason[]> } = {},
) {
  const queue = [...(options.reasons ?? [[]])]
  let enabled = options.enabled ?? false
  const lock = fakeLock()
  const shutdown = vi.fn()
  const stoppedByUser = vi.fn()
  const lines: string[] = []
  const service = new LocalService({
    version: '0.6.0+20261216T082428Z.bec6e69ce1a9',
    platform: 'linux',
    loginItem: {
      enabled: async () => enabled,
      set: async (on) => {
        if (options.failSet) throw new Error(options.failSet)
        enabled = on
      },
    },
    idle: options.idle ?? (async () => (queue.length > 1 ? (queue.shift() ?? []) : (queue[0] ?? []))),
    lock,
    shutdown,
    stoppedByUser,
    log: (line) => lines.push(line),
    pollMs: 5000,
  })
  const app = new Hono<AppEnv>().basePath('/api')
  mountLocalServiceRoutes(app, service)
  const call = (path: string, init: { method?: string; body?: unknown; onHost?: boolean } = {}) =>
    app.request(
      `/api/local-service${path}`,
      {
        method: init.method ?? 'GET',
        ...(init.body === undefined
          ? {}
          : { body: JSON.stringify(init.body), headers: { 'content-type': 'application/json' } }),
      },
      { device: null, onHost: init.onHost ?? true },
    )
  return { service, lock, shutdown, stoppedByUser, lines, call, isEnabled: () => enabled }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('本机服务：谁停的', () => {
  it('用户在设置里停的记下来，空闲释放和命令的停止不记；有活动时不释放', async () => {
    const byHand = setUp()
    await byHand.service.stop('now')
    expect(byHand.stoppedByUser).toHaveBeenCalledOnce()

    const idle = setUp({ reasons: [['activity'], []] })
    expect(await idle.service.release()).toBe(false)
    expect(idle.lock.begin).not.toHaveBeenCalled()
    expect(await idle.service.release()).toBe(true)
    expect(idle.shutdown).toHaveBeenCalledOnce()
    expect(idle.stoppedByUser).not.toHaveBeenCalled()

    const command = setUp()
    command.service.beginCommand('a'.repeat(32), false)
    expect(await command.service.release()).toBe(false)
    expect(await command.service.pollCommand('a'.repeat(32), false)).toMatchObject({ stopped: true })
    expect(command.stoppedByUser).not.toHaveBeenCalled()
  })
})

describe('本机服务：只在本机', () => {
  it('不是本机打开的页面一律 403，不停、不改自启', async () => {
    const { call, shutdown, isEnabled } = setUp()
    expect((await call('', { onHost: false })).status).toBe(403)
    expect((await call('/stop', { method: 'POST', body: { mode: 'now' }, onHost: false })).status).toBe(403)
    expect((await call('/autostart', { method: 'POST', body: { enabled: true }, onHost: false })).status).toBe(403)
    expect((await call('/cancel', { method: 'POST', onHost: false })).status).toBe(403)
    expect(shutdown).not.toHaveBeenCalled()
    expect(isEnabled()).toBe(false)
  })

  it('不是服务包装的工作台：本机打开也是 404', async () => {
    const app = new Hono<AppEnv>().basePath('/api')
    mountLocalServiceRoutes(app, null)
    expect((await app.request('/api/local-service', {}, { device: null, onHost: true })).status).toBe(404)
    expect((await app.request('/api/local-service', {}, { device: null, onHost: false })).status).toBe(403)
  })

  it('本机看得到版本、平台和自启', async () => {
    const { call } = setUp({ enabled: true })
    expect(await (await call('')).json()).toEqual({
      version: '0.6.0+20261216T082428Z.bec6e69ce1a9',
      platform: 'linux',
      autostart: true,
      problem: null,
      busy: [],
      waiting: null,
    })
  })
})

describe('本机服务：停止', () => {
  it('取消时正在等插件回复，过期的空闲结果不得触发关停或覆盖下一轮', async () => {
    vi.useFakeTimers()
    let sampling = false
    let done!: (reasons: IdleReason[]) => void
    const { service, lock, shutdown } = setUp({
      idle: async () =>
        sampling
          ? new Promise<IdleReason[]>((resolve) => {
              done = resolve
            })
          : ['turn'],
    })
    await service.stop('wait')
    sampling = true
    await vi.advanceTimersByTimeAsync(5000)
    expect(service.cancel()).toBe(true)
    service.beginCommand('new', false)
    done([])
    await vi.advanceTimersByTimeAsync(1)
    expect(lock.view?.reason).toBe('stop')
    expect(shutdown).not.toHaveBeenCalled()
    service.cancel()
  })

  it('检查时先看到空闲，上锁后有别的写入就放锁返回', async () => {
    const { service, lock, shutdown } = setUp({ reasons: [[], ['write']] })
    expect(await service.stop('check')).toEqual({ stopped: false, reasons: ['write'] })
    expect(lock.begin).toHaveBeenCalled()
    expect(lock.view).toBeNull()
    expect(shutdown).not.toHaveBeenCalled()
  })

  it('同 PID 不同实例也拒绝前任的关停、等待和取消，连接中断时立即释放', async () => {
    const { service, lock, shutdown } = setUp()
    const stream = new AbortController()
    const send = (instanceId: string, phase: string) =>
      controlStop(service, 'new', { instanceId, pid: process.pid, command: 'a'.repeat(32), phase }, stream.signal)
    expect(() => send('old', 'begin')).toThrow()
    send('new', 'begin')
    expect(() => send('old', 'poll')).toThrow()
    expect(() => send('old', 'cancel')).toThrow()
    expect(lock.view?.reason).toBe('stop')
    stream.abort()
    expect(lock.view).toBeNull()
    expect(shutdown).not.toHaveBeenCalled()
  })

  it('命令断开自动解锁，不接受前一条命令的轮询和取消', async () => {
    vi.useFakeTimers()
    const { service, lock, shutdown } = setUp()
    service.beginCommand('a', false)
    await vi.advanceTimersByTimeAsync(STOP_LEASE_MS)
    expect(lock.view).toBeNull()
    service.beginCommand('b', false)
    await expect(service.pollCommand('a', true)).rejects.toThrow()
    expect(service.cancel('a')).toBe(false)
    expect(shutdown).not.toHaveBeenCalled()
    expect((await service.pollCommand('b', false)).stopped).toBe(true)
    expect(shutdown).toHaveBeenCalledOnce()
  })

  it('空闲时直接停', async () => {
    const { call, shutdown } = setUp({ reasons: [['activity', 'unsaved']] })
    expect(await (await call('/stop', { method: 'POST', body: { mode: 'check' } })).json()).toEqual({
      stopped: true,
      reasons: [],
    })
    expect(shutdown).toHaveBeenCalledOnce()
  })

  it('有活时只列出来、不停', async () => {
    const { call, shutdown, lock } = setUp({ reasons: [['turn', 'upload', 'activity']] })
    expect(await (await call('/stop', { method: 'POST', body: { mode: 'check' } })).json()).toEqual({
      stopped: false,
      reasons: ['turn', 'upload'],
    })
    expect(shutdown).not.toHaveBeenCalled()
    expect(lock.begin).not.toHaveBeenCalled()
  })

  it('做完再停：上维护锁，做完自己停', async () => {
    vi.useFakeTimers()
    const { call, shutdown, lock, service } = setUp({ reasons: [['render'], ['render'], ['render'], ['render'], []] })
    expect(await (await call('/stop', { method: 'POST', body: { mode: 'wait' } })).json()).toEqual({
      stopped: false,
      reasons: ['render'],
    })
    expect(lock.begin).toHaveBeenCalledWith('stop', null)
    expect((await service.view()).waiting).toEqual(['render'])
    await vi.advanceTimersByTimeAsync(5000)
    expect(shutdown).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(5000)
    expect(shutdown).toHaveBeenCalledOnce()
  })

  it('做完再停：自己这个请求算写不拦，之后还有写在进行就再等一轮', async () => {
    vi.useFakeTimers()
    const { call, shutdown } = setUp({ reasons: [['turn', 'write'], ['turn', 'write'], ['write'], []] })
    expect(await (await call('/stop', { method: 'POST', body: { mode: 'wait' } })).json()).toEqual({
      stopped: false,
      reasons: ['turn'],
    })
    await vi.advanceTimersByTimeAsync(5000)
    expect(shutdown).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(5000)
    expect(shutdown).toHaveBeenCalledOnce()
  })

  it('等的时候能取消：放锁、不再停', async () => {
    vi.useFakeTimers()
    const { call, shutdown, lock, service } = setUp({ reasons: [['turn']] })
    await call('/stop', { method: 'POST', body: { mode: 'wait' } })
    expect(await (await call('/cancel', { method: 'POST' })).json()).toEqual({ ok: true })
    expect(lock.end).toHaveBeenCalled()
    expect(lock.view).toBeNull()
    expect((await service.view()).waiting).toBeNull()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(shutdown).not.toHaveBeenCalled()
  })

  it('马上停：写明打断了哪些', async () => {
    const { call, shutdown, lines } = setUp({ reasons: [['turn', 'upload']] })
    expect(await (await call('/stop', { method: 'POST', body: { mode: 'now' } })).json()).toEqual({
      stopped: true,
      reasons: ['turn', 'upload'],
    })
    expect(shutdown).toHaveBeenCalledOnce()
    expect(lines.some((line) => line.includes('turn, upload'))).toBe(true)
  })

  it('正在换版时不停', async () => {
    const { call, shutdown, lock } = setUp()
    lock.begin('update', '0.7.0')
    expect((await call('/stop', { method: 'POST', body: { mode: 'now' } })).status).toBe(409)
    expect(shutdown).not.toHaveBeenCalled()
  })

  it('停止方式不对是 400', async () => {
    const { call } = setUp()
    expect((await call('/stop', { method: 'POST', body: { mode: 'later' } })).status).toBe(400)
  })
})

describe('本机服务：登录后自启', () => {
  it('打开、关上只改注册', async () => {
    const { call, shutdown, isEnabled } = setUp()
    const on = (await (await call('/autostart', { method: 'POST', body: { enabled: true } })).json()) as {
      autostart: boolean
    }
    expect(on.autostart).toBe(true)
    expect(isEnabled()).toBe(true)
    await call('/autostart', { method: 'POST', body: { enabled: false } })
    expect(isEnabled()).toBe(false)
    expect(shutdown).not.toHaveBeenCalled()
  })

  it('改不了时写明原因', async () => {
    const { call, isEnabled } = setUp({ failSet: 'Access denied' })
    const response = await call('/autostart', { method: 'POST', body: { enabled: true } })
    expect(response.status).toBe(500)
    expect(((await response.json()) as { error: string }).error).toContain('Access denied')
    expect(isEnabled()).toBe(false)
  })

  it('Linux：启用、停用用户级单元，状态看 is-enabled', async () => {
    const calls: string[][] = []
    let state = 'disabled'
    const run: Systemctl = async (args) => {
      calls.push(args)
      if (args[0] === 'is-enabled') return { ok: state === 'enabled', out: state }
      if (args[0] === 'enable') state = 'enabled'
      if (args[0] === 'disable') state = 'disabled'
      return { ok: true, out: '' }
    }
    const item = systemdLoginItem('dfs-iso-0197-a', run)
    expect(await item.enabled()).toBe(false)
    await item.set(true)
    expect(await item.enabled()).toBe(true)
    await item.set(false)
    expect(calls).toEqual([
      ['is-enabled', 'dfs-iso-0197-a.service'],
      ['enable', 'dfs-iso-0197-a.service'],
      ['is-enabled', 'dfs-iso-0197-a.service'],
      ['disable', 'dfs-iso-0197-a.service'],
    ])
    const failing = systemdLoginItem('x', async () => ({ ok: false, out: 'Failed to enable unit' }))
    await expect(failing.set(true)).rejects.toThrow('Failed to enable unit')
  })
})
