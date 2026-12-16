import type { ConsoleToDesktop, UpdateState } from '@dfs/contracts/desktop'
import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import type { AppEnv } from './app.ts'
import { DesktopChannel } from './desktop.ts'
import { mountUpdateRoutes } from './updates.ts'

const READY: UpdateState = {
  current: '0.1.0',
  mode: 'download',
  confirm: null,
  outcome: null,
  onQuit: false,
  maintenance: null,
  platform: 'linux',
  install: 'restart',
  status: 'ready',
  check: {
    lastSuccessAt: 1,
    lastAttemptAt: 1,
    failures: 0,
    failure: null,
    nextCheckAt: null,
    blockedUntil: null,
    attention: null,
    releasesPage: 'https://example.com/releases/latest',
  },
  release: { version: '0.2.0', notes: '改了什么', url: 'https://example.com/r', publishedAt: null, migration: null },
  progress: null,
  error: null,
  retry: false,
}

function channel() {
  const sent: ConsoleToDesktop[] = []
  let listener: (message: unknown) => void = () => {}
  const desktop = new DesktopChannel(
    { send: (message) => sent.push(message), onMessage: (next) => (listener = next), onDisconnect: () => {} },
    { issueCode: () => 'code' },
  )
  return { desktop, sent, receive: (message: unknown) => listener(message) }
}

function app(bridge: Parameters<typeof mountUpdateRoutes>[1]) {
  const hono = new Hono<AppEnv>().basePath('/api')
  mountUpdateRoutes(hono, bridge)
  return hono
}

describe('新版本：工作台转给桌面程序', () => {
  it('不是桌面程序、桌面程序还没报状态时没有更新', async () => {
    expect(await (await app(null).request('/api/updates')).json()).toEqual({ state: null })
    expect((await app(null).request('/api/updates/check', { method: 'POST' })).status).toBe(404)
    const { desktop } = channel()
    expect(await (await app(desktop).request('/api/updates')).json()).toEqual({ state: null })
  })

  it('记下桌面程序报的状态；检查和重启更新转给桌面程序', async () => {
    const { desktop, sent, receive } = channel()
    receive({ type: 'update', state: { ...READY, status: 'downloading' } })
    const hono = app(desktop)
    expect(await (await hono.request('/api/updates')).json()).toMatchObject({ state: { status: 'downloading' } })
    const early = await hono.request('/api/updates/install', { method: 'POST' })
    expect(early.status).toBe(409)
    expect(await early.json()).toEqual({ error: '新版本还没下载好' })
    receive({ type: 'update', state: READY })
    expect((await hono.request('/api/updates/check', { method: 'POST' })).status).toBe(200)
    expect((await hono.request('/api/updates/install', { method: 'POST' })).status).toBe(200)
    expect(sent).toEqual([{ type: 'update-check' }, { type: 'update-install' }])
  })

  it('mac 和 deb 不能自己换', async () => {
    const { desktop, receive } = channel()
    receive({ type: 'update', state: { ...READY, platform: 'mac', install: 'download', status: 'available' } })
    const res = await app(desktop).request('/api/updates/install', { method: 'POST' })
    expect(res.status).toBe(409)
  })

  it('改更新方式转给桌面程序；不认得的方式、不支持三档的安装包不改', async () => {
    const { desktop, sent, receive } = channel()
    receive({ type: 'update', state: READY })
    const hono = app(desktop)
    const post = (body: unknown) =>
      hono.request('/api/updates/mode', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
    expect((await post({ mode: 'auto' })).status).toBe(200)
    expect((await post({ mode: 'sometimes' })).status).toBe(400)
    expect(sent).toEqual([{ type: 'update-mode', mode: 'auto' }])
    receive({ type: 'update', state: { ...READY, mode: null, install: 'download' } })
    expect((await post({ mode: 'check' })).status).toBe(409)
    expect(sent).toHaveLength(1)
  })
})

const MAINTENANCE = {
  enabled: false,
  startHour: 3,
  hours: 2,
  timeZone: 'Asia/Shanghai',
  available: true,
  deferredNights: 0,
  lastBlock: null,
  lastBlockAt: null,
  last: null,
}

describe('凌晨维护：工作台转给桌面程序', () => {
  it('没有这一项的主机不能改', async () => {
    const { desktop, sent, receive } = channel()
    receive({ type: 'update', state: { ...READY, mode: 'auto' } })
    const res = await app(desktop).request('/api/updates/maintenance', {
      method: 'POST',
      body: JSON.stringify({ enabled: true }),
    })
    expect(res.status).toBe(409)
    expect(sent).toEqual([])
  })

  it('不是自动下载并安装时不能打开，但能关、能改时间', async () => {
    const { desktop, sent, receive } = channel()
    receive({ type: 'update', state: { ...READY, mode: 'download', maintenance: MAINTENANCE } })
    const hono = app(desktop)
    const post = (body: unknown) =>
      hono.request('/api/updates/maintenance', { method: 'POST', body: JSON.stringify(body) })
    const on = await post({ enabled: true })
    expect(on.status).toBe(409)
    expect(await on.json()).toEqual({ error: '先把更新方式改成"自动下载并安装"，才能打开凌晨维护' })
    expect((await post({ enabled: false, startHour: 4 })).status).toBe(200)
    expect(sent).toEqual([{ type: 'update-maintenance', enabled: false, startHour: 4 }])
  })

  it('开始时间只收 0 到 23 的整点', async () => {
    const { desktop, sent, receive } = channel()
    receive({ type: 'update', state: { ...READY, mode: 'auto', maintenance: MAINTENANCE } })
    const hono = app(desktop)
    const post = (body: unknown) =>
      hono.request('/api/updates/maintenance', { method: 'POST', body: JSON.stringify(body) })
    for (const startHour of [24, -1, 3.5, '3']) expect((await post({ startHour })).status).toBe(400)
    expect((await post({})).status).toBe(400)
    expect((await post({ enabled: true, startHour: 0 })).status).toBe(200)
    expect(sent).toEqual([{ type: 'update-maintenance', enabled: true, startHour: 0 }])
  })

  it('桌面程序问空不空时照实回答；没接上检查或检查出错时回"没回话"', async () => {
    const { desktop, sent, receive } = channel()
    receive({ type: 'idle-query', id: 1 })
    await new Promise((resolve) => setTimeout(resolve, 0))
    desktop.answerIdleWith(async () => ['turn', 'activity'])
    receive({ type: 'idle-query', id: 2 })
    await new Promise((resolve) => setTimeout(resolve, 0))
    desktop.answerIdleWith(async () => {
      throw new Error('坏了')
    })
    receive({ type: 'idle-query', id: 3 })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(sent).toEqual([
      { type: 'idle', id: 1, reasons: ['no-answer'] },
      { type: 'idle', id: 2, reasons: ['turn', 'activity'] },
      { type: 'idle', id: 3, reasons: ['no-answer'] },
    ])
  })
})

describe('常驻主机的自动安装：只能在主机上改', () => {
  it('配对设备只能看，改的请求回 403；主机本机能开，不要求档位', async () => {
    const patches: { enabled?: boolean; startHour?: number }[] = []
    const bridge = {
      update: { ...READY, mode: null, channel: '/c', maintenance: MAINTENANCE },
      checkUpdate: () => {},
      installUpdate: () => {},
      setUpdateMode: () => {},
      setMaintenance: (patch: { enabled?: boolean; startHour?: number }) => patches.push(patch),
    }
    const hono = app(bridge)
    const post = (onHost: boolean) =>
      hono.request(
        '/api/updates/maintenance',
        { method: 'POST', body: JSON.stringify({ enabled: true, startHour: 13 }) },
        { device: null, onHost },
      )
    const remote = await post(false)
    expect(remote.status).toBe(403)
    expect(await remote.json()).toEqual({ error: '自动安装只能在主机上改：dfs-console update --auto on' })
    expect((await post(true)).status).toBe(200)
    expect(patches).toEqual([{ enabled: true, startHour: 13 }])
    const seen = await hono.request('/api/updates', {}, { device: null, onHost: false })
    expect(await seen.json()).toMatchObject({ state: { maintenance: { enabled: false } } })
    expect(await (await hono.request('/api/updates', {}, { device: null, onHost: true })).json()).toMatchObject({
      onHost: true,
    })
  })
})
