import type { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { copyOf } from '@dfs/contracts'
import { afterEach, beforeEach, expect, it, type Mock, vi } from 'vitest'
import { mainCopy } from '../copy/main.ts'
import { QUIT_FLAG } from '../launch.ts'

const fake = vi.hoisted(() => ({
  home: '',
  ready: () => {},
  app: null as unknown as EventEmitter & {
    quit: Mock
    exit: Mock
    requestSingleInstanceLock: Mock
    releaseSingleInstanceLock: Mock
  },
  clients: [] as {
    options: Record<string, unknown> & { development: Record<string, (...args: unknown[]) => unknown> }
    readyAtConstruction: boolean
    pending: number
    show: Mock
    open: Mock
    quit: Mock
    updatesChanged: Mock
  }[],
  syncs: [] as {
    running: boolean
    start: Mock
    stop: Mock
    finish: () => void
  }[],
  isReady: false,
  dialog: { showMessageBoxSync: null as unknown as Mock },
  lastOpenedId: 'peer' as string | null,
  lock: true,
}))

vi.mock('node:os', async (original) => ({ ...(await original<typeof import('node:os')>()), homedir: () => fake.home }))

vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')
  const app = Object.assign(new EventEmitter(), {
    setName: vi.fn(),
    setPath: vi.fn(),
    getVersion: () => '0.6.0-dev',
    getAppPath: () => fake.home,
    getPreferredSystemLanguages: () => ['zh-CN'],
    getLocale: () => 'zh-CN',
    requestSingleInstanceLock: vi.fn(() => fake.lock),
    releaseSingleInstanceLock: vi.fn(),
    commandLine: { appendSwitch: vi.fn() },
    whenReady: () =>
      new Promise<void>((resolve) => {
        fake.ready = () => {
          fake.isReady = true
          resolve()
        }
      }),
    quit: vi.fn(),
    exit: vi.fn(),
    relaunch: vi.fn(),
  })
  fake.app = app
  return {
    app,
    dialog: fake.dialog,
    protocol: { registerSchemesAsPrivileged: vi.fn() },
  }
})

vi.mock('../client/shell.ts', () => ({
  connectionStore: () => ({ list: () => [], lastOpenedId: fake.lastOpenedId }),
  secureOriginsOf: () => [],
  ClientShell: class {
    readonly options: Record<string, unknown>
    readonly readyAtConstruction = fake.isReady
    pending = 0
    show = vi.fn()
    open = vi.fn(async () => {})
    quit = vi.fn()
    updatesChanged = vi.fn()
    constructor(options: Record<string, unknown>) {
      this.options = options
      fake.clients.push(this as never)
    }
  },
}))

vi.mock('./page.ts', () => ({ SCHEME: 'dfs-client', pageLoader: () => vi.fn() }))

vi.mock('./sync.ts', () => ({
  ClientSync: class {
    running = false
    finish = () => {}
    start = vi.fn(() => {
      this.running = true
    })
    stop = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          this.finish = () => {
            this.running = false
            resolve()
          }
        }),
    )
    state = () => ({ version: null, status: this.running ? 'running' : 'idle' })
    constructor() {
      fake.syncs.push(this as never)
    }
  },
}))

function quitEvent() {
  const event = { defaultPrevented: false, preventDefault: () => (event.defaultPrevented = true) }
  return event
}

let signals: Map<string, unknown[]>

beforeEach(() => {
  fake.home = mkdtempSync(join(tmpdir(), 'dfs-dev-main-'))
  fake.isReady = false
  fake.clients.length = 0
  fake.syncs.length = 0
  fake.lastOpenedId = 'peer'
  fake.lock = true
  fake.dialog.showMessageBoxSync = vi.fn(() => 1)
  fake.app?.removeAllListeners()
  vi.clearAllMocks()
  signals = new Map(['SIGINT', 'SIGTERM'].map((signal) => [signal, process.listeners(signal as NodeJS.Signals)]))
  vi.resetModules()
})

afterEach(() => {
  for (const [signal, before] of signals)
    for (const listener of process.listeners(signal as NodeJS.Signals))
      if (!before.includes(listener)) process.off(signal, listener as () => void)
  rmSync(fake.home, { recursive: true, force: true })
})

async function launch() {
  await import('./main.ts')
  const app = fake.app
  expect(fake.clients).toHaveLength(0)
  expect(app.listenerCount('before-quit')).toBe(0)
  fake.ready()
  await vi.waitFor(() => expect(fake.clients).toHaveLength(1))
  const [client] = fake.clients
  const [sync] = fake.syncs
  if (!client || !sync) throw new Error('not started')
  return { app, client, sync }
}

function quit(app: EventEmitter) {
  const before = quitEvent()
  app.emit('before-quit', before)
  if (before.defaultPrevented) return { before }
  const will = quitEvent()
  app.emit('will-quit', will)
  return { before, will }
}

it('builds the client shell only after app ready and reopens the last connection', async () => {
  const { client } = await launch()
  expect(client.readyAtConstruction).toBe(true)
  expect(client.options.uploadsChanged).toBeTypeOf('function')
  expect(client.options.updates).toBeUndefined()
  expect(client.show).toHaveBeenCalledTimes(1)
  expect(client.open).toHaveBeenCalledWith('peer')
  expect(fake.app.releaseSingleInstanceLock).not.toHaveBeenCalled()
  expect(fake.app.exit).not.toHaveBeenCalled()
})

async function start(argv: string[]) {
  const saved = process.argv
  process.argv = [...saved.slice(0, 2), ...argv]
  try {
    await import('./main.ts')
  } finally {
    process.argv = saved
  }
  fake.ready()
  await Promise.resolve()
}

it('releases the lock it just took when --quit finds no running client, and does not start', async () => {
  await start([QUIT_FLAG])
  expect(fake.app.requestSingleInstanceLock).toHaveBeenCalledTimes(1)
  expect(fake.app.releaseSingleInstanceLock).toHaveBeenCalledTimes(1)
  expect(fake.app.exit).toHaveBeenCalledWith(0)
  expect(fake.clients).toHaveLength(0)
  expect(fake.app.listenerCount('before-quit')).toBe(0)
})

it('leaves the running client its lock when a second instance exits', async () => {
  fake.lock = false
  await start([QUIT_FLAG])
  vi.resetModules()
  await start([])
  expect(fake.app.releaseSingleInstanceLock).not.toHaveBeenCalled()
  expect(fake.app.exit).toHaveBeenCalledTimes(2)
  expect(fake.clients).toHaveLength(0)
})

it('restores the local UI only once the built-in page has loaded and a source is enrolled', async () => {
  const { client, sync } = await launch()
  client.options.development.ready?.()
  expect(sync.start).not.toHaveBeenCalled()
  mkdirSync(join(fake.home, '.dfs-console-dev-client', 'channel'))
  client.options.development.ready?.()
  expect(sync.start).toHaveBeenCalledWith(false)
})

it('asks before quitting with unfinished uploads and keeps running on cancel', async () => {
  const { app, client, sync } = await launch()
  sync.running = true
  client.pending = 2
  const { before } = quit(app)
  expect(before.defaultPrevented).toBe(true)
  expect(fake.dialog.showMessageBoxSync).toHaveBeenCalledTimes(1)
  const [options] = fake.dialog.showMessageBoxSync.mock.calls[0] as [Record<string, unknown>]
  expect(options.message).toMatch(/2/)
  expect(options.buttons).toEqual([copyOf(mainCopy).quit, copyOf(mainCopy).cancel])
  expect(options.defaultId).toBe(1)
  expect(options.cancelId).toBe(1)
  expect(client.quit).not.toHaveBeenCalled()
  expect(sync.stop).not.toHaveBeenCalled()
  app.emit('second-instance', {}, ['app'])
  expect(client.show).toHaveBeenCalledTimes(2)
})

it('quits after the upload confirmation, waits for the sync once, then exits once', async () => {
  const { app, client, sync } = await launch()
  sync.running = true
  client.pending = 1
  fake.dialog.showMessageBoxSync.mockReturnValue(0)
  const first = quit(app)
  expect(first.before.defaultPrevented).toBe(false)
  expect(first.will?.defaultPrevented).toBe(true)
  expect(client.quit).toHaveBeenCalledTimes(1)
  expect(sync.stop).toHaveBeenCalledTimes(1)
  const again = quit(app)
  expect(again.will?.defaultPrevented).toBe(true)
  expect(fake.dialog.showMessageBoxSync).toHaveBeenCalledTimes(1)
  expect(client.quit).toHaveBeenCalledTimes(1)
  expect(sync.stop).toHaveBeenCalledTimes(1)
  app.emit('second-instance', {}, ['app'])
  app.emit('activate')
  expect(client.show).toHaveBeenCalledTimes(1)
  expect(fake.app.exit).not.toHaveBeenCalled()
  sync.finish()
  await vi.waitFor(() => expect(fake.app.exit).toHaveBeenCalledWith(0))
  expect(fake.app.exit).toHaveBeenCalledTimes(1)
})

it('quits an idle client without a dialog and routes --quit and signals to the same quit', async () => {
  const { app, client, sync } = await launch()
  app.emit('second-instance', {}, ['app', QUIT_FLAG])
  expect(fake.app.quit).toHaveBeenCalledTimes(1)
  const added = process.listeners('SIGTERM').filter((listener) => !signals.get('SIGTERM')?.includes(listener))
  expect(added).toHaveLength(1)
  for (const listener of added) (listener as () => void)()
  expect(fake.app.quit).toHaveBeenCalledTimes(2)
  const { before, will } = quit(app)
  expect(before.defaultPrevented).toBe(false)
  expect(will?.defaultPrevented).toBe(false)
  expect(fake.dialog.showMessageBoxSync).not.toHaveBeenCalled()
  expect(client.quit).toHaveBeenCalledTimes(1)
  expect(sync.stop).not.toHaveBeenCalled()
  expect(fake.app.exit).not.toHaveBeenCalled()
})
