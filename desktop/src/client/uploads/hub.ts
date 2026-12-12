import { randomUUID } from 'node:crypto'
import { createWriteStream, readFileSync, type WriteStream, writeFileSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { copyOf } from '@dfs/contracts'
import {
  DESKTOP_UPLOAD_CHANNELS,
  type DesktopUploadAction,
  type DesktopUploadReply,
  type DesktopUploadState,
  parseUploadTarget,
} from '@dfs/contracts/uploads'
import {
  app,
  type BaseWindow,
  dialog,
  type IpcMainInvokeEvent,
  ipcMain,
  type MenuItemConstructorOptions,
  powerMonitor,
  powerSaveBlocker,
  type WebContents,
} from 'electron'
import { desktopUploadsCopy } from '../../copy/client/uploads.ts'
import { type EngineHttp, UploadEngine, type UploadInput } from './engine.ts'
import { checkSender, parseAddEntries, parseRef } from './ipc-guard.ts'
import { QueueStore, SPOOL_FILE_LIMIT, SPOOL_TOTAL_LIMIT } from './store.ts'

export const RESPONSE_GRACE_MS = 30_000
const SETTINGS_FILE = 'client-settings.json'

export interface UploadHubOptions {
  userDataDir: string
  originOf: (id: string) => string | null
  http: (id: string) => EngineHttp
  remote: () => { id: string; contents: WebContents } | null
  window: () => BaseWindow | null
  show: () => void
  log: (line: string) => void
  onChange: () => void
}

interface Spooling {
  connectionId: string
  stream: WriteStream
  size: number
  written: number
  closed: boolean
}

export class UploadHub {
  readonly #options: UploadHubOptions
  readonly #store: QueueStore
  readonly #engines = new Map<string, UploadEngine>()
  readonly #spooling = new Map<string, Spooling>()
  #blocker: number | null = null
  #picking = false
  #quitConfirmed = false
  #pushTimer: ReturnType<typeof setTimeout> | null = null
  #keepAwake = true

  constructor(options: UploadHubOptions) {
    this.#options = options
    this.#store = new QueueStore(join(options.userDataDir, 'uploads'))
    this.#keepAwake = this.#readSettings().keepAwake !== false
  }

  #readSettings(): { keepAwake?: boolean } {
    try {
      return JSON.parse(readFileSync(join(this.#options.userDataDir, SETTINGS_FILE), 'utf8')) as { keepAwake?: boolean }
    } catch {
      return {}
    }
  }

  get keepAwake() {
    return this.#keepAwake
  }

  setKeepAwake(on: boolean) {
    this.#keepAwake = on
    try {
      writeFileSync(
        join(this.#options.userDataDir, SETTINGS_FILE),
        `${JSON.stringify({ ...this.#readSettings(), keepAwake: on })}\n`,
      )
    } catch {}
    this.#syncBlocker()
  }

  start() {
    this.#register()
    for (const id of this.#store.connections()) {
      if (!this.#options.originOf(id)) {
        this.#store.forget(id)
        continue
      }
      const engine = this.#engine(id)
      if (engine.pending)
        this.#options.log(copyOf(desktopUploadsCopy).resumed(engine.pending, this.#options.originOf(id)))
      engine.start()
    }
    this.#store.dropOrphanSpools(new Set([...this.#engines.values()].flatMap((engine) => engine.spools())))
    powerMonitor.on('resume', () => this.wake())
    app.on('before-quit', (event) => {
      if (this.#quitConfirmed || !this.pending) return
      event.preventDefault()
      if (this.#confirmQuit()) {
        this.#quitConfirmed = true
        app.quit()
      }
    })
  }

  #confirmQuit() {
    const copy = copyOf(desktopUploadsCopy)
    const options = {
      type: 'question' as const,
      buttons: [copy.quit, copy.stay],
      defaultId: 1,
      cancelId: 1,
      message: copy.quitTitle,
      detail: copy.quitBody,
    }
    const window = this.#options.window()
    return (window ? dialog.showMessageBoxSync(window, options) : dialog.showMessageBoxSync(options)) === 0
  }

  get pending() {
    let count = 0
    for (const engine of this.#engines.values()) count += engine.pending
    return count
  }

  respondedRecently(id: string) {
    const engine = this.#engines.get(id)
    return engine !== undefined && Date.now() - engine.lastResponseAt < RESPONSE_GRACE_MS
  }

  wake() {
    for (const engine of this.#engines.values()) engine.wake()
  }

  forget(id: string) {
    this.#engines.get(id)?.forget()
    this.#engines.delete(id)
    this.#store.forget(id)
    this.#changed()
  }

  stop() {
    for (const engine of this.#engines.values()) engine.stop()
    if (this.#blocker !== null) powerSaveBlocker.stop(this.#blocker)
    this.#blocker = null
  }

  #engine(id: string) {
    let engine = this.#engines.get(id)
    if (!engine) {
      engine = new UploadEngine({
        connectionId: id,
        store: this.#store,
        http: this.#options.http(id),
        onChange: () => this.#changed(),
        log: this.#options.log,
      })
      this.#engines.set(id, engine)
    }
    return engine
  }

  #changed() {
    this.#syncBlocker()
    if (this.#pushTimer) return
    this.#pushTimer = setTimeout(() => {
      this.#pushTimer = null
      this.#push()
      this.#options.onChange()
    }, 200)
  }

  #syncBlocker() {
    const want = this.#keepAwake && [...this.#engines.values()].some((engine) => engine.pending > 0)
    if (want && this.#blocker === null) this.#blocker = powerSaveBlocker.start('prevent-app-suspension')
    else if (!want && this.#blocker !== null) {
      powerSaveBlocker.stop(this.#blocker)
      this.#blocker = null
    }
  }

  stateOf(id: string): DesktopUploadState {
    return { items: this.#engines.get(id)?.state() ?? [] }
  }

  #push() {
    const remote = this.#options.remote()
    if (!remote || remote.contents.isDestroyed()) return
    remote.contents.send(DESKTOP_UPLOAD_CHANNELS.changed, this.stateOf(remote.id))
  }

  trayItems(): MenuItemConstructorOptions[] {
    const copy = copyOf(desktopUploadsCopy)
    let pending = 0
    let failed = 0
    let total = 0
    for (const engine of this.#engines.values()) {
      pending += engine.pending
      failed += engine.failed
      total += engine.state().length
    }
    if (!pending && !failed) return []
    const open = () => {
      this.#options.show()
      this.#options.remote()?.contents.send(DESKTOP_UPLOAD_CHANNELS.openPanel)
    }
    return [
      ...(pending ? [{ label: copy.trayUploading(total - pending, total), click: open }] : []),
      ...(failed ? [{ label: copy.trayFailed(failed), click: open }] : []),
      { type: 'separator' as const },
    ]
  }

  keepAwakeItem(): MenuItemConstructorOptions {
    return {
      label: copyOf(desktopUploadsCopy).keepAwake,
      type: 'checkbox',
      checked: this.#keepAwake,
      click: (item) => this.setKeepAwake(item.checked),
    }
  }

  #sender(event: IpcMainInvokeEvent) {
    const remote = this.#options.remote()
    const id = checkSender(event, remote, remote ? this.#options.originOf(remote.id) : null)
    if (!id) throw new Error('dfsUploads: not the host page')
    return id
  }

  #register() {
    const C = DESKTOP_UPLOAD_CHANNELS
    const handle = (channel: string, run: (id: string, ...args: unknown[]) => unknown) => {
      ipcMain.handle(channel, (event, ...args) => run(this.#sender(event), ...args))
    }
    handle(C.state, (id) => this.stateOf(id))
    handle(C.add, (id, entries, target) => this.#add(id, entries, target))
    handle(C.spoolOpen, (id, size) => this.#spoolOpen(id, size))
    handle(C.spoolWrite, (id, spool, bytes) => this.#spoolWrite(id, spool, bytes))
    handle(C.spoolClose, (id, spool) => this.#spoolClose(id, spool))
    handle(C.action, (id, action, ref) => this.#act(id, action, ref))
    handle(C.clearFinished, (id) => this.#engine(id).clearFinished())
    handle(C.reselect, (id, itemId) => this.#reselect(id, itemId))
  }

  unregister() {
    for (const channel of Object.values(DESKTOP_UPLOAD_CHANNELS)) ipcMain.removeHandler(channel)
  }

  async #add(id: string, rawEntries: unknown, rawTarget: unknown): Promise<DesktopUploadReply> {
    const target = parseUploadTarget(rawTarget)
    const entries = parseAddEntries(rawEntries)
    if (!target || !entries) return { ok: false, error: copyOf(desktopUploadsCopy).filesOnly }
    for (const entry of entries) {
      const spooling = entry.spool ? this.#spooling.get(entry.spool) : undefined
      if (entry.spool && (spooling?.connectionId !== id || !spooling.closed)) entry.spool = null
    }
    const pageIndexes = entries.flatMap((entry, index) => (entry.path || entry.spool ? [] : [index]))
    const inputs: UploadInput[] = entries.map((entry) => ({
      name: entry.name,
      size: entry.size,
      lastModified: entry.lastModified,
      type: entry.type,
      folderPath: entry.folderPath,
      path: entry.path,
      spool: entry.spool,
    }))
    for (const entry of entries) if (entry.spool) this.#spooling.delete(entry.spool)
    try {
      return await this.#engine(id).add(inputs, target, pageIndexes)
    } catch (error) {
      return { ok: false, error: (error as Error).message }
    }
  }

  #spoolOpen(id: string, size: unknown) {
    if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0 || size > SPOOL_FILE_LIMIT) return null
    let reserved = this.#store.spoolUsed()
    for (const spooling of this.#spooling.values()) reserved += spooling.size - spooling.written
    if (reserved + size > SPOOL_TOTAL_LIMIT) return null
    const spool = randomUUID()
    const path = this.#store.spoolPath(spool)
    return mkdir(this.#store.spoolDir, { recursive: true, mode: 0o700 }).then(() => {
      this.#spooling.set(spool, {
        connectionId: id,
        stream: createWriteStream(path, { mode: 0o600 }),
        size,
        written: 0,
        closed: false,
      })
      return spool
    })
  }

  #spoolWrite(id: string, spool: unknown, bytes: unknown) {
    const spooling = typeof spool === 'string' ? this.#spooling.get(spool) : undefined
    if (!spooling || spooling.connectionId !== id || spooling.closed || !(bytes instanceof Uint8Array)) return false
    if (spooling.written + bytes.length > spooling.size) return false
    spooling.written += bytes.length
    return new Promise<boolean>((resolve) => spooling.stream.write(bytes, (error) => resolve(!error)))
  }

  #spoolClose(id: string, spool: unknown) {
    const spooling = typeof spool === 'string' ? this.#spooling.get(spool) : undefined
    if (!spooling || spooling.connectionId !== id) return false
    return new Promise<boolean>((resolve) =>
      spooling.stream.end(() => {
        const complete = spooling.written === spooling.size
        spooling.closed = true
        if (!complete) {
          this.#spooling.delete(spool as string)
          this.#store.dropSpool(spool as string)
        }
        resolve(complete)
      }),
    )
  }

  async #act(id: string, action: unknown, rawRef: unknown) {
    const ref = parseRef(rawRef)
    const actions: DesktopUploadAction[] = ['pause', 'resume', 'cancel', 'retry', 'restart']
    if (!ref || !actions.includes(action as DesktopUploadAction)) return
    await this.#engine(id).act(action as DesktopUploadAction, ref)
  }

  async #reselect(id: string, itemId: unknown) {
    const window = this.#options.window()
    if (typeof itemId !== 'string' || this.#picking || !window?.isFocused()) return null
    const item = this.stateOf(id).items.find((candidate) => candidate.id === itemId)
    if (!item) return null
    this.#picking = true
    try {
      const chosen = await dialog.showOpenDialog(window, {
        title: copyOf(desktopUploadsCopy).reselectTitle(item.name),
        properties: ['openFile'],
      })
      if (chosen.canceled || !chosen.filePaths[0]) return null
      return await this.#engine(id).reselect(itemId, chosen.filePaths[0])
    } finally {
      this.#picking = false
    }
  }
}
