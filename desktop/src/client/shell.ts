import { lookup } from 'node:dns/promises'
import { readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ambientLanguage, copyOf, localized } from '@dfs/contracts'
import { CLIENT_USER_AGENT_MARK, UPDATE_MODES, type UpdateMode, type UpdateState } from '@dfs/contracts/desktop'
import {
  app,
  BaseWindow,
  dialog,
  type IpcMainInvokeEvent,
  ipcMain,
  Menu,
  type MenuItemConstructorOptions,
  type Session,
  safeStorage,
  session,
  shell,
  WebContentsView,
} from 'electron'
import { shellCopy } from '../copy/client/shell.ts'
import { opensExternally } from '../external.ts'
import type { NotifyPermission } from '../notify-permission.ts'
import { allowShowWindow } from '../show-window.ts'
import { ConnectionStore } from './connections.ts'
import { KeyringCheck } from './keyring.ts'
import {
  checkOrigin,
  defaultName,
  type HostInfo,
  type Http,
  ORIGIN_KIND_NAMES,
  originKind,
  pairWith,
  parseAddress,
  parsePairingLink,
  probeSession,
  type RevokeResult,
  revokeSelf,
} from './pairing.ts'
import {
  type AddInput,
  CLIENT_CHANNELS,
  type ClientState,
  type ClientView,
  type DevelopmentState,
  type KeyringState,
  type Result,
} from './ui-state.ts'
import { UploadHub } from './uploads/hub.ts'
import {
  clientRequestHeaders,
  isSecureOriginCandidate,
  isServiceManagement,
  matchesOrigin,
  PARTITION_PREFIX,
  stalePartitionDirs,
  withoutSessionCookies,
} from './web-session.ts'

const HEARTBEAT_MS = 15_000
const RETRY_MS = 10_000
const KEYRING_TIMEOUT_MS = 10_000
const KEYRING_ADD_TIMEOUT_MS = 60_000
const OFFLINE_AFTER = 2
const CONNECTED_WRITE_MS = 60_000
const LEAVE_TIMEOUT_MS = 3_000

export const CONNECTIONS_FILE = 'connections.json'

export function partitionOf(id: string) {
  return `persist:${PARTITION_PREFIX}${id}`
}

function removeStalePartitions(ids: string[], log: (line: string) => void) {
  const dir = join(app.getPath('sessionData'), 'Partitions')
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return
  }
  for (const name of stalePartitionDirs(names, ids)) {
    try {
      rmSync(join(dir, name), { recursive: true, force: true })
    } catch (error) {
      log(copyOf(shellCopy).cleanupFailed(name, (error as Error).message))
    }
  }
}

export function connectionStore(userDataDir: string) {
  return new ConnectionStore(join(userDataDir, CONNECTIONS_FILE), {
    encrypt: (text) => safeStorage.encryptStringAsync(text),
    decrypt: (data) => safeStorage.decryptStringAsync(data),
  })
}

export function secureOriginsOf(store: ConnectionStore) {
  return store
    .list()
    .map((connection) => connection.origin)
    .filter(isSecureOriginCandidate)
}

export interface ClientShellOptions {
  appName: string
  version: string
  appPath: string
  shellDir: string
  userDataDir: string
  store: ConnectionStore
  secureOrigins: readonly string[]
  notifyPermission: NotifyPermission
  log: (line: string) => void
  relaunch: () => void
  uploadsChanged: () => void
  updates?: ClientUpdates
  development?: {
    state: () => DevelopmentState
    menu: () => MenuItemConstructorOptions
    title: (host: HostInfo | undefined, alias: string | null) => string
    ready: () => void
  }
}

export interface ClientUpdates {
  state: () => UpdateState | null
  check: () => void
  setMode: (mode: UpdateMode) => void
  install: () => Promise<void>
  sessionEnd: () => void
}

function openExternal(url: string) {
  if (opensExternally(url)) void shell.openExternal(url)
}

export class ClientShell {
  readonly #options: ClientShellOptions
  readonly #store: ConnectionStore
  readonly #configured = new Set<string>()
  #window: BaseWindow | null = null
  #ui: WebContentsView | null = null
  #preview: WebContentsView | null = null
  readonly #hosts = new Map<string, HostInfo>()
  #remote: { id: string; view: WebContentsView } | null = null
  #remoteLoaded = false
  #remoteDead = false
  #unreachable: string | null = null
  #onStay: (() => void) | null = null
  #view: ClientView = { kind: 'list' }
  #notice: string | null = null
  #heartbeat: NodeJS.Timeout | null = null
  #retry: NodeJS.Timeout | null = null
  #offlineStreak = 0
  #lastConnectedWrite = 0
  #http: Http = { fetch: globalThis.fetch.bind(globalThis), userAgent: '' }
  #quitting = false
  #keyringState: KeyringState = 'none'
  #keyringReady: Promise<void> | null = null
  readonly #keyring = new KeyringCheck({
    available: () => safeStorage.isAsyncEncryptionAvailable(),
    backend: () => safeStorage.getSelectedStorageBackend(),
    platform: process.platform,
  })
  readonly #tokens = new Map<string, string>()
  readonly #removing = new Set<string>()
  readonly #uploads: UploadHub
  #trayLabels = ''

  constructor(options: ClientShellOptions) {
    this.#options = options
    this.#store = options.store
    removeStalePartitions(
      this.#store.list().map((connection) => connection.id),
      this.#options.log,
    )
    this.#http.userAgent = this.#userAgent(session.defaultSession)
    this.#registerIpc()
    this.#uploads = this.#createUploads()
    this.#uploads.start()
  }

  #userAgent(base: Session) {
    return `${base.getUserAgent()} ${CLIENT_USER_AGENT_MARK}/${this.#options.version}`
  }

  show() {
    if (!this.#window || this.#window.isDestroyed()) return this.#createWindow()
    const window = this.#window
    if (window.isMinimized()) window.restore()
    window.show()
    window.focus()
  }

  #activeConnection(id: string) {
    return this.#quitting || this.#removing.has(id) ? null : this.#store.get(id)
  }

  #createUploads() {
    const hub = new UploadHub({
      userDataDir: this.#options.userDataDir,
      originOf: (id) => this.#store.get(id)?.origin ?? null,
      http: (id) => ({
        request: async (path, init = {}) => {
          const connection = this.#activeConnection(id)
          if (!connection) throw new Error(copyOf(shellCopy).gone)
          const token = this.#tokens.get(id) ?? (await this.#store.session(id))
          if (!token) throw new Error(copyOf(shellCopy).unreadable)
          if (this.#activeConnection(id)?.deviceId !== connection.deviceId) throw new Error(copyOf(shellCopy).gone)
          this.#tokens.set(id, token)
          const headers = clientRequestHeaders(
            { 'User-Agent': this.#http.userAgent, ...(init.headers as Record<string, string> | undefined) },
            { token, version: this.#options.version },
          )
          const response = await this.#http.fetch(`${connection.origin}${path}`, {
            ...init,
            headers,
            redirect: 'manual',
          })
          if (response.status === 401 && this.#tokens.get(id) === token) {
            const probe = await probeSession(this.#http, connection.origin, token)
            if (probe.kind === 'revoked' && this.#tokens.get(id) === token) this.#revoked(id)
          }
          return response
        },
      }),
      remote: () => (this.#remote ? { id: this.#remote.id, contents: this.#remote.view.webContents } : null),
      window: () => this.#window,
      show: () => this.show(),
      log: this.#options.log,
      onChange: () => {
        const labels = JSON.stringify(hub.trayItems().map((item) => item.label ?? ''))
        if (labels === this.#trayLabels) return
        this.#trayLabels = labels
        this.#options.uploadsChanged()
        this.#updateMenus()
      },
    })
    return hub
  }

  quit() {
    this.#uploads.stop()
    this.#quitting = true
    this.#stopTimers()
    this.#window?.destroy()
  }

  #state(): ClientState {
    return {
      view: this.#view,
      connections: this.#store.list().map((connection) => {
        const kind = originKind(connection.origin)
        return {
          ...connection,
          kind,
          kindName: localized(ORIGIN_KIND_NAMES[kind]),
          host: this.#hosts.get(connection.id),
        }
      }),
      currentId: this.#remote?.id ?? null,
      keyring: this.#keyringState,
      version: this.#options.version,
      language: ambientLanguage(),
      notice: this.#notice,
      update: this.#options.updates?.state() ?? null,
      development: this.#options.development?.state(),
    }
  }

  get pending() {
    return this.#uploads.pending
  }

  trayItems() {
    return this.#uploads.trayItems()
  }

  updatesChanged() {
    this.#updateTitle()
    this.#push()
  }

  previewUi(view: WebContentsView) {
    if (!this.#options.development || !this.#window || !this.#ui || this.#preview) {
      view.webContents.close()
      throw new Error('Unavailable')
    }
    this.#preview = view
    const current = this.#ui
    const discard = () => {
      if (this.#preview !== view) return
      this.#preview = null
      if (view.webContents && !view.webContents.isDestroyed()) view.webContents.close()
    }
    const commit = () => {
      if (!this.#window || this.#preview !== view || !view.webContents || view.webContents.isDestroyed())
        throw new Error('Unavailable')
      this.#window.contentView.addChildView(view, 0)
      this.#preview = null
      this.#ui = view
      this.#window.contentView.removeChildView(current)
      current.webContents?.close()
      this.#layout()
      this.#setView(this.#view)
    }
    return { current, commit, discard }
  }

  #push() {
    this.#ui?.webContents.send(CLIENT_CHANNELS.changed, this.#state())
    this.#updateMenus()
  }

  #setView(view: ClientView) {
    this.#view = view
    const showRemote = view.kind === 'list' ? false : this.#remote !== null && this.#remoteVisible(view)
    this.#ui?.setVisible(!showRemote)
    this.#remote?.view.setVisible(showRemote)
    if (!showRemote) this.#ui?.webContents.focus()
    this.#updateTitle()
    this.#push()
  }

  #remoteVisible(view: ClientView) {
    return view.kind === 'open' && this.#remote?.id === view.id && this.#remoteLoaded
  }

  #createWindow() {
    this.#keyringReady ??= this.#keyring.state(KEYRING_TIMEOUT_MS).then((state) => {
      this.#keyringState = state
      this.#push()
    })
    const window = new BaseWindow({
      width: 1280,
      height: 860,
      minWidth: 720,
      minHeight: 520,
      title: this.#options.appName,
      icon: join(this.#options.appPath, 'resources', 'icon.png'),
      autoHideMenuBar: false,
      show: false,
    })
    this.#window = window
    const ui = new WebContentsView({
      webPreferences: {
        preload: join(this.#options.shellDir, 'preload.cjs'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    })
    this.#ui = ui
    window.contentView.addChildView(ui)
    ui.webContents.setWindowOpenHandler(({ url }) => {
      openExternal(url)
      return { action: 'deny' }
    })
    ui.webContents.on('will-navigate', (event) => event.preventDefault())
    ui.webContents.once('did-finish-load', () => {
      window.show()
      this.#push()
      this.#options.development?.ready()
    })
    void ui.webContents.loadFile(join(this.#options.shellDir, 'ui', 'index.html'))
    window.on('resize', () => this.#layout())
    window.on('close', (event) => {
      if (this.#quitting) return
      event.preventDefault()
      window.hide()
    })
    window.on('session-end', () => this.#options.updates?.sessionEnd())
    window.on('closed', () => {
      this.#window = null
      this.#ui = null
      this.#remote = null
      this.#stopTimers()
    })
    this.#layout()
    this.#updateTitle()
  }

  #layout() {
    if (!this.#window) return
    const { width, height } = this.#window.getContentBounds()
    const bounds = { x: 0, y: 0, width, height }
    this.#ui?.setBounds(bounds)
    this.#remote?.view.setBounds(bounds)
  }

  #updateTitle() {
    const name = this.#currentName()
    const host = 'id' in this.#view ? this.#hosts.get(this.#view.id) : undefined
    const pageTitle = this.#remote && this.#remoteLoaded ? this.#remote.view.webContents?.getTitle() : ''
    const title = name ? `${pageTitle || this.#options.appName} — ${name}` : this.#options.appName
    this.#window?.setTitle(this.#options.development?.title(host, name) ?? title)
  }

  #currentName() {
    const view = this.#view
    if (view.kind === 'list') return null
    return this.#store.get(view.id)?.name ?? null
  }

  #configureSession(id: string, origin: string) {
    const partition = partitionOf(id)
    const ses = session.fromPartition(partition)
    if (this.#configured.has(partition)) return ses
    this.#configured.add(partition)
    ses.setUserAgent(this.#userAgent(ses))
    ses.webRequest.onBeforeRequest((details, callback) => {
      callback({ cancel: isServiceManagement(details.url) })
    })
    ses.webRequest.onBeforeSendHeaders((details, callback) => {
      if (!matchesOrigin(details.url, origin)) return callback({ requestHeaders: details.requestHeaders })
      const token = this.#tokens.get(id)
      callback({
        requestHeaders: clientRequestHeaders(details.requestHeaders, { token, version: this.#options.version }),
      })
    })
    ses.webRequest.onHeadersReceived((details, callback) => {
      if (!details.responseHeaders || !matchesOrigin(details.url, origin)) return callback({})
      callback({ responseHeaders: withoutSessionCookies(details.responseHeaders) })
    })
    const allowed = new Set(['notifications', 'clipboard-sanitized-write', 'fullscreen'])
    ses.setPermissionRequestHandler((contents, permission, grant) => {
      grant(allowed.has(permission) && matchesOrigin(contents.getURL(), origin))
    })
    ses.setPermissionCheckHandler((_contents, permission, requestingOrigin) => {
      return allowed.has(permission) && matchesOrigin(requestingOrigin, origin)
    })
    return ses
  }

  #closeRemote() {
    const remote = this.#remote
    this.#remote = null
    this.#remoteLoaded = false
    this.#remoteDead = false
    if (!remote) return
    this.#window?.contentView.removeChildView(remote.view)
    const contents = remote.view.webContents
    if (contents && !contents.isDestroyed()) contents.close()
  }

  #remoteAlive(id: string) {
    return this.#remote?.id === id && this.#remoteLoaded && !this.#remoteDead
  }

  #leaveRemote(): Promise<boolean> {
    const remote = this.#remote
    if (!remote) return Promise.resolve(true)
    if (!this.#remoteAlive(remote.id)) {
      this.#closeRemote()
      return Promise.resolve(true)
    }
    const contents = remote.view.webContents
    return new Promise((resolve) => {
      let settled = false
      const settle = (left: boolean) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        this.#onStay = null
        contents.off('destroyed', gone)
        if (left && this.#remote === remote) this.#closeRemote()
        resolve(left)
      }
      const gone = () => settle(true)
      const timer = setTimeout(() => settle(true), LEAVE_TIMEOUT_MS)
      this.#onStay = () => settle(false)
      contents.once('destroyed', gone)
      contents.close({ waitForBeforeUnload: true })
    })
  }

  #confirmLeave() {
    const options = {
      type: 'question' as const,
      title: this.#options.appName,
      message: copyOf(shellCopy).leaveTitle,
      detail: copyOf(shellCopy).leaveBody,
      buttons: [copyOf(shellCopy).leave, copyOf(shellCopy).stay],
      defaultId: 0,
      cancelId: 1,
    }
    const window = this.#window
    const choice = window ? dialog.showMessageBoxSync(window, options) : dialog.showMessageBoxSync(options)
    return choice === 0
  }

  #createRemote(id: string, origin: string) {
    this.#closeRemote()
    const ses = this.#configureSession(id, origin)
    const view = new WebContentsView({
      webPreferences: {
        session: ses,
        preload: join(this.#options.shellDir, 'upload-preload.cjs'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        webSecurity: true,
      },
    })
    view.setVisible(false)
    this.#remote = { id, view }
    this.#window?.contentView.addChildView(view)
    this.#layout()
    const contents = view.webContents
    allowShowWindow(
      contents,
      () => origin,
      () => {
        if (this.#remote?.view !== view) return
        this.show()
        if (this.#view.kind !== 'open') void this.open(id)
      },
    )
    this.#options.notifyPermission.allow(
      contents,
      () => origin,
      () => this.#remote?.view === view && this.#view.kind === 'open' && Boolean(this.#window?.isFocused()),
    )
    contents.setWindowOpenHandler(({ url }) => {
      if (matchesOrigin(url, origin)) return { action: 'allow' }
      openExternal(url)
      return { action: 'deny' }
    })
    contents.on('will-navigate', (event, url) => {
      if (matchesOrigin(url, origin)) return
      event.preventDefault()
      openExternal(url)
    })
    contents.on('did-navigate', (_event, _url, code) => {
      if (code === 401 && this.#remote?.view === view) this.#revoked(id)
    })
    contents.on('did-fail-load', (_event, code, _description, _url, isMainFrame) => {
      if (!isMainFrame || code === -3 || this.#remote?.view !== view) return
      this.#remoteDead = true
      void this.#check(id, true)
    })
    contents.on('did-finish-load', () => {
      if (this.#remote?.view !== view) return
      this.#remoteDead = false
      if (this.#remoteLoaded) return
      this.#remoteLoaded = true
      if (this.#view.kind === 'open' && this.#view.id === id) this.#setView(this.#view)
    })
    contents.on('page-title-updated', () => this.#updateTitle())
    contents.on('render-process-gone', () => {
      if (this.#remote?.view !== view) return
      this.#remoteDead = true
      void this.#check(id, true).then((ready) => {
        if (ready && this.#remote?.view === view && this.#view.kind === 'open') void this.open(id)
      })
    })
    contents.on('will-prevent-unload', (event) => {
      if (this.#confirmLeave()) event.preventDefault()
      else this.#onStay?.()
    })
    void contents.loadURL(`${origin}/`).catch(() => {})
  }

  async open(id: string) {
    const connection = this.#activeConnection(id)
    if (!connection) return
    if (this.#remote && this.#remote.id !== id && !(await this.#leaveRemote())) return
    this.#stopTimers()
    this.#notice = null
    if (this.#remoteAlive(id)) {
      if (this.#view.kind === 'offline' && this.#view.id === id) {
        const ready = await this.#check(id, false)
        if (!ready || !this.#remoteAlive(id) || this.#view.kind !== 'offline' || this.#view.id !== id) return
      }
      this.#setView({ kind: 'open', id })
      this.#startHeartbeat(id)
      return
    }
    this.#closeRemote()
    this.#setView({ kind: 'open', id })
    const ready = await this.#check(id, false)
    if (!ready || this.#view.kind !== 'open' || this.#view.id !== id) return
    this.#createRemote(id, connection.origin)
    this.#startHeartbeat(id)
  }

  async #check(id: string, fromPage: boolean) {
    const connection = this.#activeConnection(id)
    if (!connection) return false
    const view = this.#view
    const token = this.#tokens.get(id) ?? (await this.#store.session(id))
    if (this.#view !== view || this.#activeConnection(id)?.deviceId !== connection.deviceId) return false
    if (!token) {
      const error = copyOf(shellCopy).unreadable
      try {
        this.#store.failed(id, error)
      } catch {}
      this.#setView({ kind: 'offline', id, error, retryAt: null })
      return false
    }
    if (!fromPage) this.#store.opened(id)
    this.#tokens.set(id, token)
    const probe = await probeSession(this.#http, connection.origin, token)
    if (this.#tokens.get(id) !== token || this.#activeConnection(id)?.deviceId !== connection.deviceId) return false
    if (probe.kind === 'revoked') {
      this.#revoked(id)
      return false
    }
    if (this.#view !== view) return false
    if (probe.kind === 'ok') {
      if (this.#options.development) {
        const last = this.#hosts.get(id)
        if (last?.version !== probe.version || last.hostName !== probe.hostName) {
          this.#hosts.set(id, { hostName: probe.hostName, version: probe.version })
          this.updatesChanged()
        }
      }
      this.#offlineStreak = 0
      if (this.#unreachable === id) {
        this.#unreachable = null
        this.#options.log(copyOf(shellCopy).reconnected(connection.origin))
        void session.fromPartition(partitionOf(id)).closeAllConnections()
      }
      if (connection.lastError !== null) this.#uploads.wake(id)
      const at = Date.now()
      if (at - this.#lastConnectedWrite > CONNECTED_WRITE_MS || connection.lastError) {
        this.#lastConnectedWrite = at
        this.#store.connected(id)
        this.#push()
      }
      return true
    }
    if (fromPage && this.#uploads.respondedRecently(id)) return true
    this.#offlineStreak += 1
    if (!fromPage || this.#offlineStreak >= OFFLINE_AFTER || !this.#remoteLoaded) this.#offline(id, probe.error)
    return false
  }

  #revoked(id: string) {
    this.#options.log(copyOf(shellCopy).sessionExpired(this.#store.get(id)?.origin ?? id))
    this.#tokens.delete(id)
    this.#uploads.forget(id)
    this.#store.failed(id, copyOf(shellCopy).revokedOrExpired)
    if (this.#remote?.id === id) this.#closeRemote()
    if (this.#view.kind === 'list' || this.#view.id !== id) {
      this.#push()
      return
    }
    this.#stopTimers()
    this.#setView({ kind: 'revoked', id })
  }

  #offline(id: string, error: string) {
    if (this.#unreachable !== id) {
      this.#unreachable = id
      this.#options.log(copyOf(shellCopy).cantReach(this.#store.get(id)?.origin ?? id, error))
    }
    this.#stopTimers()
    if (!this.#remoteAlive(id)) this.#closeRemote()
    this.#store.failed(id, error)
    const retryAt = Date.now() + RETRY_MS
    this.#setView({ kind: 'offline', id, error, retryAt })
    this.#retry = setTimeout(() => {
      this.#retry = null
      if (this.#view.kind === 'offline' && this.#view.id === id) void this.open(id)
    }, RETRY_MS)
  }

  #startHeartbeat(id: string) {
    this.#offlineStreak = 0
    this.#heartbeat = setInterval(() => {
      if (this.#remote?.id === id) void this.#check(id, true)
    }, HEARTBEAT_MS)
  }

  #stopTimers() {
    if (this.#heartbeat) clearInterval(this.#heartbeat)
    if (this.#retry) clearTimeout(this.#retry)
    this.#heartbeat = null
    this.#retry = null
  }

  showList() {
    this.#stopTimers()
    this.#setView({ kind: 'list' })
    this.show()
  }

  async add(input: AddInput): Promise<Result> {
    const parsed =
      'link' in input
        ? parsePairingLink(input.link)
        : (() => {
            const address = parseAddress(input.address)
            if (!address.ok) return address
            const code = input.code.trim()
            return code ? { ...address, code } : { ok: false as const, error: copyOf(shellCopy).needCode }
          })()
    if (!parsed.ok) return parsed
    await this.#keyringReady
    if (this.#keyringState === 'none') {
      this.#keyringState = await this.#keyring.state(KEYRING_ADD_TIMEOUT_MS)
      this.#push()
    }
    if (this.#keyringState === 'none') {
      return { ok: false, error: copyOf(shellCopy).noEncryption }
    }
    const problem = await checkOrigin(parsed.origin, async (host) =>
      (await lookup(host, { all: true })).map((entry) => entry.address),
    )
    if (problem) return { ok: false, error: problem }
    const result = await pairWith(this.#http, parsed.origin, parsed.code)
    if (!result.ok) return result
    const connection = await this.#store.add({
      name: defaultName(parsed.origin, result.hostName),
      origin: parsed.origin,
      deviceId: result.deviceId,
      session: result.session,
    })
    this.#tokens.set(connection.id, result.session)
    this.#options.log(copyOf(shellCopy).paired(parsed.origin))
    this.#store.opened(connection.id)
    if (isSecureOriginCandidate(parsed.origin) && !this.#options.secureOrigins.includes(parsed.origin)) {
      this.#notice = copyOf(shellCopy).reopenHint
      this.#push()
      setTimeout(() => this.#options.relaunch(), 1200)
      return { ok: true }
    }
    void this.open(connection.id)
    return { ok: true }
  }

  rename(id: string, name: string): Result {
    const renamed = this.#store.rename(id, name)
    if (!renamed) return { ok: false, error: copyOf(shellCopy).needName }
    this.#updateTitle()
    this.#push()
    return { ok: true }
  }

  async remove(id: string): Promise<Result> {
    const connection = this.#activeConnection(id)
    if (!connection) return { ok: false, error: copyOf(shellCopy).gone }
    if (this.#remote?.id === id) {
      this.#stopTimers()
      this.#closeRemote()
    }
    let revoke: RevokeResult
    this.#removing.add(id)
    try {
      const token = this.#tokens.get(id) ?? (await this.#store.session(id))
      this.#tokens.delete(id)
      revoke = token
        ? await revokeSelf(this.#http, connection.origin, token, connection.deviceId)
        : { kind: 'unreachable', error: copyOf(shellCopy).unreadable }
      this.#store.remove(id)
      this.#hosts.delete(id)
    } finally {
      this.#removing.delete(id)
    }
    this.#uploads.forget(id)
    const ses = session.fromPartition(partitionOf(id))
    await ses.clearStorageData().catch(() => {})
    await ses.clearCache().catch(() => {})
    this.#notice =
      revoke.kind === 'revoked'
        ? copyOf(shellCopy).removedRevoked(connection.name)
        : copyOf(shellCopy).removedLocal(connection.name, revoke.error)
    this.#options.log(copyOf(shellCopy).removedLog(connection.origin, revoke.kind === 'revoked'))
    if (this.#view.kind !== 'list' && this.#view.id !== id) this.#push()
    else this.#setView({ kind: 'list' })
    return { ok: true }
  }

  async retry() {
    const view = this.#view
    if (view.kind === 'offline' || view.kind === 'revoked' || view.kind === 'open') await this.open(view.id)
  }

  #fromUi(event: IpcMainInvokeEvent, channel: string) {
    if (event.senderFrame !== event.sender.mainFrame) return false
    return (
      event.sender === this.#ui?.webContents ||
      (channel === CLIENT_CHANNELS.state && event.sender === this.#preview?.webContents)
    )
  }

  #registerIpc() {
    const handle = <A extends unknown[]>(channel: string, run: (...args: A) => unknown) => {
      ipcMain.handle(channel, (event, ...args) => {
        if (!this.#fromUi(event, channel)) throw new Error(copyOf(shellCopy).ownPagesOnly)
        return run(...(args as A))
      })
    }
    handle(CLIENT_CHANNELS.state, () => this.#state())
    handle(CLIENT_CHANNELS.add, (input: unknown) => {
      const value = input as Record<string, unknown> | null
      if (typeof value?.link === 'string') return this.add({ link: value.link })
      if (typeof value?.address === 'string' && typeof value.code === 'string') {
        return this.add({ address: value.address, code: value.code })
      }
      return { ok: false, error: copyOf(shellCopy).needLinkOrCode }
    })
    handle(CLIENT_CHANNELS.open, (id: unknown) => (typeof id === 'string' ? this.open(id) : undefined))
    handle(CLIENT_CHANNELS.rename, (id: unknown, name: unknown) =>
      typeof id === 'string' && typeof name === 'string'
        ? this.rename(id, name)
        : { ok: false, error: copyOf(shellCopy).badParams },
    )
    handle(CLIENT_CHANNELS.remove, (id: unknown) =>
      typeof id === 'string' ? this.remove(id) : { ok: false, error: copyOf(shellCopy).badParams },
    )
    handle(CLIENT_CHANNELS.retry, () => this.retry())
    handle(CLIENT_CHANNELS.showList, () => this.showList())
    handle(CLIENT_CHANNELS.updateCheck, () => this.#options.updates?.check())
    handle(CLIENT_CHANNELS.updateMode, (mode: unknown) => {
      if (UPDATE_MODES.includes(mode as UpdateMode)) this.#options.updates?.setMode(mode as UpdateMode)
    })
    handle(CLIENT_CHANNELS.updateInstall, () => this.#options.updates?.install())
    handle(CLIENT_CHANNELS.openExternal, (url: unknown) => {
      if (typeof url === 'string') openExternal(url)
    })
  }

  #connectionItems(): MenuItemConstructorOptions[] {
    const currentId = this.#remote?.id ?? null
    return this.#store.list().map((connection, index) => ({
      label: connection.name,
      type: 'radio',
      checked: connection.id === currentId,
      accelerator: index < 9 ? `CmdOrCtrl+${index + 1}` : undefined,
      click: () => {
        this.show()
        void this.open(connection.id)
      },
    }))
  }

  #updateMenus() {
    if (!this.#window) return
    const connections: MenuItemConstructorOptions = {
      label: copyOf(shellCopy).connection,
      submenu: [
        ...this.#connectionItems(),
        ...(this.#store.list().length ? [{ type: 'separator' as const }] : []),
        { label: copyOf(shellCopy).connections, accelerator: 'CmdOrCtrl+Shift+L', click: () => this.showList() },
        ...(this.#options.updates?.state()
          ? [{ label: copyOf(shellCopy).localUpdates, click: () => this.#showUpdates() }]
          : []),
        { label: copyOf(shellCopy).reconnect, click: () => void this.retry() },
        ...this.#uploads.trayItems(),
      ],
    }
    const view: MenuItemConstructorOptions = {
      label: copyOf(shellCopy).view,
      submenu: [
        {
          label: copyOf(shellCopy).reload,
          accelerator: 'CmdOrCtrl+R',
          click: () => this.#remote?.view.webContents.reload(),
        },
        { type: 'separator' },
        { role: 'resetZoom', label: copyOf(shellCopy).actualSize },
        { role: 'zoomIn', label: copyOf(shellCopy).zoomIn },
        { role: 'zoomOut', label: copyOf(shellCopy).zoomOut },
        { type: 'separator' },
        { role: 'togglefullscreen', label: copyOf(shellCopy).fullScreen },
        { type: 'separator' },
        this.#uploads.keepAwakeItem(),
      ],
    }
    const template: MenuItemConstructorOptions[] =
      process.platform === 'darwin'
        ? [{ role: 'appMenu' }, { role: 'editMenu' }, connections, view, { role: 'windowMenu' }]
        : [connections, view]
    if (this.#options.development) template.push(this.#options.development.menu())
    const menu = Menu.buildFromTemplate(template)
    if (process.platform === 'darwin') Menu.setApplicationMenu(menu)
    else this.#window.setMenu(menu)
  }

  #showUpdates() {
    this.show()
    this.showList()
  }
}
