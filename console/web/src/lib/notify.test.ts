import { DESKTOP_WINDOW_KEY } from '@dfs/contracts/desktop'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Notify = typeof import('./notify')

const store = new Map<string, string>()
let permission: NotificationPermission
let answer: NotificationPermission
let registered: boolean
let writable: boolean
const requestPermission = vi.fn(async () => {
  permission = answer
  return permission
})
const register = vi.fn(async () => {
  registered = true
})

function load(userAgent = 'Mozilla/5.0 Chrome/156.0') {
  vi.resetModules()
  const notification = {
    get permission() {
      return permission
    },
    requestPermission,
  }
  const target = { addEventListener: () => {}, removeEventListener: () => {} }
  vi.stubGlobal('window', { ...target, isSecureContext: true, Notification: notification })
  vi.stubGlobal('document', target)
  vi.stubGlobal('location', { origin: 'http://localhost' })
  vi.stubGlobal('Notification', notification)
  vi.stubGlobal('navigator', {
    userAgent,
    serviceWorker: { register, getRegistration: async () => (registered ? {} : undefined) },
  })
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (!writable) throw new Error('blocked')
      store.set(key, value)
    },
  })
  return import('./notify')
}

async function start(notify: Notify) {
  await notify.settleNotifyPreference()
  notify.startNotifyWorker()
}

beforeEach(() => {
  store.clear()
  permission = 'default'
  answer = 'granted'
  registered = false
  writable = true
  vi.clearAllMocks()
})
afterEach(() => vi.unstubAllGlobals())

describe('通知开关的默认值和记录', () => {
  it('没设置过时默认开，不自己请求权限，允许后才生效，重开仍然开着', async () => {
    const notify = await load()
    await start(notify)
    expect(store.get(notify.NOTIFY_KEY)).toBe('default')
    expect(requestPermission).not.toHaveBeenCalled()
    expect(notify.notifyActive()).toBe(false)
    expect(await notify.allowNotify()).toEqual({ ok: true })
    expect(notify.notifyActive()).toBe(true)
    expect(registered).toBe(true)
    const again = await load()
    await start(again)
    expect(again.notifyActive()).toBe(true)
    expect(requestPermission).toHaveBeenCalledTimes(1)
  })

  it('关掉后重开仍然关着，再打开才恢复', async () => {
    permission = 'granted'
    const notify = await load()
    await start(notify)
    expect(notify.disableNotify()).toEqual({ ok: true })
    const again = await load()
    await start(again)
    expect(again.notifyActive()).toBe(false)
    await again.enableNotify()
    expect(again.notifyActive()).toBe(true)
  })

  it('旧版本开着的照旧开，开过又关掉的保持关', async () => {
    permission = 'granted'
    registered = true
    const closed = await load()
    await start(closed)
    expect(store.get(closed.NOTIFY_KEY)).toBe('off')
    store.set(closed.NOTIFY_KEY, 'on')
    const opened = await load()
    await start(opened)
    expect(opened.notifyActive()).toBe(true)
  })

  it('被拒绝后不再请求，浏览器里改成允许后恢复', async () => {
    answer = 'denied'
    const notify = await load()
    await start(notify)
    await notify.allowNotify()
    await notify.enableNotify()
    expect(requestPermission).toHaveBeenCalledTimes(1)
    expect(notify.notifyActive()).toBe(false)
    permission = 'granted'
    expect(notify.notifyActive()).toBe(true)
  })

  it('存不下关闭时报出原因', async () => {
    const notify = await load()
    await start(notify)
    writable = false
    expect(notify.disableNotify().ok).toBe(false)
  })

  it('桌面程序里从页面发，不注册 service worker', async () => {
    permission = 'granted'
    const notify = await load('Mozilla/5.0 Chrome/156.0 Electron/45.4.1 Safari/537.36')
    await start(notify)
    expect(notify.notifiesFromPage()).toBe(true)
    expect(notify.notifyActive()).toBe(true)
    expect(register).not.toHaveBeenCalled()
  })
})

describe('触发 macOS 的通知询问', () => {
  const ELECTRON = 'Mozilla/5.0 Chrome/156.0 Electron/45.4.1 Safari/537.36'

  it('开关开着时发完消息和打开开关都请桌面程序问，关着时不问', async () => {
    permission = 'granted'
    const askNotify = vi.fn(async () => {})
    vi.stubGlobal(DESKTOP_WINDOW_KEY, { show: async () => {}, askNotify })
    const notify = await load(ELECTRON)
    await start(notify)
    expect(askNotify).not.toHaveBeenCalled()
    notify.askNotifyAfterSend()
    expect(askNotify.mock.calls).toEqual([[false]])
    notify.disableNotify()
    notify.askNotifyAfterSend()
    expect(askNotify).toHaveBeenCalledTimes(1)
    await notify.enableNotify()
    expect(askNotify.mock.calls).toEqual([[false], [true]])
  })

  it('浏览器、Linux 和 Windows 的桌面程序发完消息什么都不问', async () => {
    const browser = await load()
    await start(browser)
    browser.askNotifyAfterSend()
    expect(requestPermission).not.toHaveBeenCalled()
    vi.stubGlobal(DESKTOP_WINDOW_KEY, { show: async () => {} })
    const desktop = await load(ELECTRON)
    expect(() => desktop.askNotifyAfterSend()).not.toThrow()
    expect(requestPermission).not.toHaveBeenCalled()
  })
})
