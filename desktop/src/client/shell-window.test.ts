import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NotifyPermission } from '../notify-permission.ts'
import { ConnectionStore } from './connections.ts'
import { ClientShell } from './shell.ts'
import { CLIENT_CHANNELS } from './ui-state.ts'

const fake = vi.hoisted(() => {
  type Handler = (...args: unknown[]) => unknown
  class Emitter {
    readonly handlers = new Map<string, Handler[]>()
    on(name: string, handler: Handler) {
      this.handlers.set(name, [...(this.handlers.get(name) ?? []), handler])
      return this
    }
    once(name: string, handler: Handler) {
      return this.on(name, handler)
    }
    off() {
      return this
    }
    emit(name: string, ...args: unknown[]) {
      for (const handler of this.handlers.get(name) ?? []) handler(...args)
    }
  }
  class Contents extends Emitter {
    readonly mainFrame = {}
    destroyed = false
    readonly sent: unknown[][] = []
    setWindowOpenHandler() {}
    loadFile = async () => {}
    loadURL = async () => {}
    send(...args: unknown[]) {
      this.sent.push(args)
    }
    focus() {}
    getTitle() {
      return ''
    }
    isDestroyed() {
      return this.destroyed
    }
    close() {
      this.destroyed = true
    }
  }
  class View {
    readonly webContents = new Contents()
    visible = true
    setVisible(visible: boolean) {
      this.visible = visible
    }
    setBounds() {}
  }
  class Window extends Emitter {
    title = ''
    visible = false
    destroyed = false
    menu: unknown = null
    readonly children: View[] = []
    readonly contentView = {
      addChildView: (view: View, index?: number) => {
        if (index === undefined) this.children.push(view)
        else this.children.splice(index, 0, view)
      },
      removeChildView: (view: View) => {
        this.children.splice(this.children.indexOf(view), 1)
      },
    }
    constructor(options: { title: string }) {
      super()
      this.title = options.title
      windows.push(this)
    }
    getContentBounds() {
      return { width: 100, height: 100 }
    }
    setTitle(title: string) {
      this.title = title
    }
    setMenu(menu: unknown) {
      this.menu = menu
    }
    show() {
      this.visible = true
    }
    hide() {
      this.visible = false
    }
    focus() {}
    isMinimized() {
      return false
    }
    isDestroyed() {
      return this.destroyed
    }
    destroy() {
      this.destroyed = true
      this.emit('closed')
    }
    close() {
      const event = { defaultPrevented: false, preventDefault: () => (event.defaultPrevented = true) }
      this.emit('close', event)
      if (!event.defaultPrevented) this.destroy()
    }
  }
  const windows: Window[] = []
  const handlers = new Map<string, Handler>()
  return { windows, handlers, Window, View, dir: '' }
})

vi.mock('electron', () => ({
  app: { getPath: () => fake.dir },
  session: {
    defaultSession: { getUserAgent: () => 'desktop' },
    fromPartition: () => ({ clearStorageData: async () => {}, clearCache: async () => {} }),
  },
  safeStorage: {
    isAsyncEncryptionAvailable: async () => true,
    getSelectedStorageBackend: () => 'basic_text',
  },
  ipcMain: { handle: (channel: string, handler: () => unknown) => fake.handlers.set(channel, handler) },
  powerMonitor: { on: () => {} },
  powerSaveBlocker: { start: () => 1, stop: () => {} },
  BaseWindow: fake.Window,
  WebContentsView: fake.View,
  Menu: { buildFromTemplate: (template: unknown) => ({ template }), setApplicationMenu: () => {} },
  dialog: {},
  shell: {},
}))

let client: ClientShell | undefined

beforeEach(() => {
  fake.dir = mkdtempSync(join(tmpdir(), 'dfs-client-window-'))
  fake.windows.length = 0
  fake.handlers.clear()
})

afterEach(() => {
  client?.quit()
  client = undefined
  rmSync(fake.dir, { recursive: true, force: true })
})

function start(development?: ConstructorParameters<typeof ClientShell>[0]['development']) {
  const store = new ConnectionStore(join(fake.dir, 'connections.json'), {
    encrypt: async (text) => Buffer.from(text),
    decrypt: async (data) => ({ result: data.toString(), shouldReEncrypt: false }),
  })
  client = new ClientShell({
    appName: 'Test',
    version: '1',
    appPath: fake.dir,
    shellDir: fake.dir,
    userDataDir: fake.dir,
    store,
    secureOrigins: [],
    notifyPermission: new NotifyPermission({
      appId: 'test',
      userDataDir: fake.dir,
      request: () => {},
      openUrl: async () => {},
      log: () => {},
    }),
    log: () => {},
    relaunch: () => {},
    uploadsChanged: () => {},
    development,
  })
  client.show()
  const window = fake.windows[0]
  const ui = window?.children[0]
  if (!window || !ui) throw new Error('no window')
  ui.webContents.emit('did-finish-load')
  return { client, window, ui }
}

function development() {
  return {
    state: () => ({ version: 'dev.1', status: 'idle' as const }),
    menu: () => ({ label: 'Development' }),
    title: () => 'Dev title',
    ready: vi.fn(),
  }
}

function menuLabels(window: InstanceType<typeof fake.Window>) {
  return (window.menu as { template: { label?: string }[] }).template.map((item) => item.label)
}

function call(channel: string, sender: { mainFrame: object }, frame: object = sender.mainFrame) {
  return fake.handlers.get(channel)?.({ sender, senderFrame: frame })
}

describe('旧连接窗口的关窗和退出', () => {
  it('关窗只隐藏，退出才销毁', () => {
    const { client, window } = start()
    expect(window.visible).toBe(true)
    window.close()
    expect(window.destroyed).toBe(false)
    expect(window.visible).toBe(false)
    client.show()
    expect(fake.windows).toHaveLength(1)
    expect(window.visible).toBe(true)
    client.quit()
    expect(window.destroyed).toBe(true)
  })

  it('正式版没有联调菜单、联调标题和预览页', () => {
    const { client, window, ui } = start()
    expect(menuLabels(window)).not.toContain('Development')
    expect(window.title).toBe('Test')
    const preview = new fake.View()
    expect(() => client.previewUi(preview as never)).toThrow('Unavailable')
    expect(preview.webContents.destroyed).toBe(true)
    expect(call(CLIENT_CHANNELS.state, ui.webContents)).toMatchObject({ development: undefined })
  })
})

describe('开发客户端的本机界面', () => {
  it('界面载入后通知开发版，菜单和标题带联调信息', () => {
    const options = development()
    const { window } = start(options)
    expect(options.ready).toHaveBeenCalledTimes(1)
    expect(menuLabels(window)).toContain('Development')
    expect(window.title).toBe('Dev title')
  })

  it('试载页只能读状态，子框架不能调用，提交后接管全部调用', () => {
    const { client, window, ui } = start(development())
    expect(() => call(CLIENT_CHANNELS.state, ui.webContents, {})).toThrow()
    const preview = new fake.View()
    const { commit } = client.previewUi(preview as never)
    expect(call(CLIENT_CHANNELS.state, preview.webContents)).toMatchObject({ development: { version: 'dev.1' } })
    expect(() => call(CLIENT_CHANNELS.showList, preview.webContents)).toThrow()
    commit()
    expect(window.children[0]).toBe(preview)
    expect(window.children).not.toContain(ui)
    expect(ui.webContents.destroyed).toBe(true)
    expect(() => call(CLIENT_CHANNELS.state, ui.webContents)).toThrow()
    expect(() => call(CLIENT_CHANNELS.showList, preview.webContents)).not.toThrow()
  })

  it('退出后不能再提交试载页', () => {
    const { client } = start(development())
    const preview = new fake.View()
    const { commit, discard } = client.previewUi(preview as never)
    client.quit()
    expect(commit).toThrow('Unavailable')
    discard()
    expect(preview.webContents.destroyed).toBe(true)
  })
})
