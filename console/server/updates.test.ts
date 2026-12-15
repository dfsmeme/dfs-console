import type { ConsoleToDesktop, UpdateState } from '@dfs/contracts/desktop'
import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import type { AppEnv } from './app.ts'
import { DesktopChannel } from './desktop.ts'
import { mountUpdateRoutes } from './updates.ts'

const READY: UpdateState = {
  current: '0.1.0',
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
  release: { version: '0.2.0', notes: '改了什么', url: 'https://example.com/r', publishedAt: null },
  progress: null,
  error: null,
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
})
