import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ASK_NOTIFY, OPEN_NOTIFY_SETTINGS } from '@dfs/contracts/desktop'
import type { WebContents } from 'electron'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { NotifyPermission } from './notify-permission.ts'

const invoke = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('electron', () => ({ ipcRenderer: { invoke } }))

import { windowApi } from './window-api.ts'

const origin = 'http://127.0.0.1:1'
let dir: string
let focused: boolean
const request = vi.fn()
const openUrl = vi.fn(async () => {})
const log = vi.fn()

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'dfs-notify-'))
  focused = true
  vi.clearAllMocks()
})
afterEach(() => {
  vi.unstubAllGlobals()
  rmSync(dir, { recursive: true, force: true })
})

function launch({ platform = 'darwin', userDataDir = dir } = {}) {
  const handlers = new Map<string, (event: unknown, value?: unknown) => unknown>()
  const mainFrame = { origin }
  const contents = {
    mainFrame,
    ipc: { handle: (channel: string, run: (event: unknown) => unknown) => handlers.set(channel, run) },
  }
  const permission = new NotifyPermission({ platform, appId: 'com.example.app', userDataDir, request, openUrl, log })
  permission.allow(
    contents as unknown as WebContents,
    () => origin,
    () => focused,
  )
  return {
    handlers,
    ask: (byHand: unknown, senderFrame: unknown = mainFrame) => handlers.get(ASK_NOTIFY)?.({ senderFrame }, byHand),
    openSettings: () => handlers.get(OPEN_NOTIFY_SETTINGS)?.({ senderFrame: mainFrame }),
  }
}

it('发消息后只主动问一次，重开也不再问；切走时不问，留到下一次', () => {
  const first = launch()
  focused = false
  first.ask(false)
  expect(request).not.toHaveBeenCalled()
  focused = true
  first.ask(false)
  first.ask(false)
  expect(request).toHaveBeenCalledTimes(1)
  launch().ask(false)
  expect(request).toHaveBeenCalledTimes(1)
})

it('手动打开开关总是触发，也算问过', () => {
  const shell = launch()
  shell.ask(true)
  shell.ask(false)
  expect(request).toHaveBeenCalledTimes(1)
  launch().ask(true)
  expect(request).toHaveBeenCalledTimes(2)
})

it('记录写不进去时这次运行里仍只问一次', () => {
  const file = join(dir, 'file')
  writeFileSync(file, '')
  const shell = launch({ userDataDir: join(file, 'inside') })
  shell.ask(false)
  shell.ask(false)
  expect(request).toHaveBeenCalledTimes(1)
  expect(log).toHaveBeenCalledTimes(1)
})

it('别的页面不能触发；打开的是这个应用的通知设置', async () => {
  const shell = launch()
  for (const frame of [null, { origin }]) expect(() => shell.ask(true, frame)).toThrow()
  expect(request).not.toHaveBeenCalled()
  await shell.openSettings()
  expect(openUrl).toHaveBeenCalledWith(
    'x-apple.systempreferences:com.apple.Notifications-Settings.extension?id=com.example.app',
  )
})

it('只在 macOS 上露出和接听，打开系统设置要用户点', async () => {
  vi.stubGlobal('navigator', { userActivation: { isActive: false } })
  for (const platform of ['linux', 'win32']) {
    expect(launch({ platform }).handlers.size).toBe(0)
    expect(Object.keys(windowApi(platform))).toEqual(['show'])
  }
  const api = windowApi('darwin')
  await api.askNotify?.(false)
  expect(invoke).toHaveBeenCalledWith(ASK_NOTIFY, false)
  await expect(api.openNotifySettings?.()).rejects.toThrow()
  vi.stubGlobal('navigator', { userActivation: { isActive: true } })
  await api.openNotifySettings?.()
  expect(invoke).toHaveBeenLastCalledWith(OPEN_NOTIFY_SETTINGS)
})
