import { type ChildProcess, spawn } from 'node:child_process'
import { accessSync, constants, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import path from 'node:path'
import type { Readable, Writable } from 'node:stream'
import { copyOf } from '@dfs/contracts'
import { MEDIA_STATE_HEADER } from '@dfs/plugin-server/media'
import type { FrameBlock } from '../shared/api.ts'
import { snapshotsCopy } from './copy/snapshots.ts'

export const FRAME_ORIGIN = 'http://frame.invalid'
export const NO_BROWSER = (): string => copyOf(snapshotsCopy).noChrome
const MEDIA_PREFIX = '/api/media/'
const IDLE_MS = 60_000
const CALL_TIMEOUT_MS = 20_000
const BROWSERS = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome']
const MAC_CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

export function findBrowser(searchPath = process.env.PATH ?? ''): string | null {
  const candidates = BROWSERS.flatMap((name) =>
    searchPath.split(path.delimiter).flatMap((dir) => (dir ? [path.join(dir, name)] : [])),
  )
  for (const file of [...candidates, MAC_CHROME]) {
    try {
      accessSync(file, constants.X_OK)
      return file
    } catch {}
  }
  return null
}

interface Reply {
  id?: number
  sessionId?: string
  method?: string
  params?: Record<string, unknown>
  result?: Record<string, unknown>
  error?: { message: string }
}

type Listener = (message: Reply) => void

class Browser {
  readonly #child: ChildProcess
  readonly #profile: string
  readonly #write: Writable
  readonly #waiting = new Map<
    number,
    { resolve: (value: Record<string, unknown>) => void; reject: (e: Error) => void }
  >()
  readonly #listeners = new Set<Listener>()
  #nextId = 1
  #buffer: Buffer[] = []
  closed = false

  constructor(executable: string, cacheDir: string) {
    mkdirSync(cacheDir, { recursive: true })
    this.#profile = mkdtempSync(path.join(cacheDir, 'shot-'))
    this.#child = spawn(
      executable,
      [
        '--headless=new',
        '--remote-debugging-pipe',
        `--user-data-dir=${this.#profile}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-background-networking',
        '--disable-component-update',
        '--disable-sync',
        '--disable-extensions',
        '--disable-gpu',
        '--hide-scrollbars',
        '--mute-audio',
        '--host-resolver-rules=MAP * ~NOTFOUND',
        'about:blank',
      ],
      { windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], cwd: this.#profile },
    )
    this.#write = this.#child.stdio[3] as Writable
    const read = this.#child.stdio[4] as Readable
    this.#write.on('error', () => {})
    read.on('error', () => {})
    read.on('data', (chunk: Buffer) => this.#feed(chunk))
    this.#child.on('error', () => this.#gone())
    this.#child.on('exit', () => this.#gone())
  }

  #feed(chunk: Buffer) {
    let rest = chunk
    for (;;) {
      const end = rest.indexOf(0)
      if (end < 0) break
      this.#buffer.push(rest.subarray(0, end))
      const message = JSON.parse(Buffer.concat(this.#buffer).toString('utf8')) as Reply
      this.#buffer = []
      rest = rest.subarray(end + 1)
      this.#receive(message)
    }
    if (rest.length) this.#buffer.push(rest)
  }

  #receive(message: Reply) {
    if (message.id !== undefined) {
      const waiting = this.#waiting.get(message.id)
      this.#waiting.delete(message.id)
      if (message.error) waiting?.reject(new Error(message.error.message))
      else waiting?.resolve(message.result ?? {})
      return
    }
    for (const listener of this.#listeners) listener(message)
  }

  #gone() {
    if (this.closed) return
    this.closed = true
    for (const { reject } of this.#waiting.values()) reject(new Error(copyOf(snapshotsCopy).browserGone))
    this.#waiting.clear()
    rmSync(this.#profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }

  call(method: string, params: object = {}, sessionId?: string): Promise<Record<string, unknown>> {
    if (this.closed) return Promise.reject(new Error(copyOf(snapshotsCopy).browserGone))
    const id = this.#nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#waiting.delete(id)
        reject(new Error(copyOf(snapshotsCopy).timeout(method)))
      }, CALL_TIMEOUT_MS)
      this.#waiting.set(id, {
        resolve: (value) => {
          clearTimeout(timer)
          resolve(value)
        },
        reject: (error) => {
          clearTimeout(timer)
          reject(error)
        },
      })
      this.#write.write(`${JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })}\0`)
    })
  }

  on(listener: Listener) {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  async close() {
    if (this.closed) return
    const exited = new Promise<void>((resolve) => this.#child.once('exit', () => resolve()))
    void this.call('Browser.close').catch(() => {})
    const timer = setTimeout(() => this.#child.kill('SIGKILL'), 3000)
    await exited
    clearTimeout(timer)
  }
}

export interface SnapshotRequest {
  html: string
  width: number
  height: number
  scale: number
  format: SnapshotFormat
  media: readonly string[]
  measure?: boolean
  refuse?: 'late' | 'incomplete'
  beforeRender?: () => Promise<void>
}

export type SnapshotFormat = 'jpeg' | 'png' | 'webp'

const SNAPSHOT_QUALITY = { jpeg: 82, webp: 92 } as const

export interface Snapshot {
  data: string
  mimeType: `image/${SnapshotFormat}`
  blocks?: FrameBlock[]
  rendered: boolean
  late: string[]
  absent: string[]
}

export class MediaNotReady extends Error {
  readonly late: readonly string[]
  readonly temporary: boolean

  constructor(late: readonly string[], temporary: boolean) {
    super(copyOf(snapshotsCopy).notReady)
    this.late = late
    this.temporary = temporary
  }
}

const MEASURE = `JSON.stringify([...document.querySelectorAll('[data-name]')].map((el) => {
  const box = el.getBoundingClientRect()
  return { name: el.getAttribute('data-name').trim(), caption: el.closest('[data-caption]') !== null, x: box.left, y: box.top, width: box.width, height: box.height }
}))`

async function measured(call: (method: string, params?: object) => Promise<Record<string, unknown>>) {
  const { result } = (await call('Runtime.evaluate', { expression: MEASURE, returnByValue: true })) as {
    result?: { value?: unknown }
  }
  return typeof result?.value === 'string' ? (JSON.parse(result.value) as FrameBlock[]) : []
}

export interface SnapshotTaker {
  readonly available: boolean
  take(request: SnapshotRequest): Promise<Snapshot>
  close(): Promise<void>
}

export type MediaFetch = (url: URL) => Promise<Response>

interface Gathered {
  files: ReadonlyMap<string, { body: Buffer; contentType: string }>
  late: Set<string>
  absent: string[]
}

async function pause(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms).unref())
}

export class ChromeSnapshots implements SnapshotTaker {
  readonly #executable: string | null
  readonly #cacheDir: string
  readonly #media: MediaFetch
  readonly #idleMs: number
  readonly #waitMs: number
  #browser: Browser | null = null
  #queue: Promise<unknown> = Promise.resolve()
  #idle: ReturnType<typeof setTimeout> | null = null

  constructor(options: {
    cacheDir: string
    media: MediaFetch
    executable?: string | null
    idleMs?: number
    waitMs?: number
  }) {
    this.#executable = options.executable === undefined ? findBrowser() : options.executable
    this.#cacheDir = options.cacheDir
    this.#media = options.media
    this.#idleMs = options.idleMs ?? IDLE_MS
    this.#waitMs = options.waitMs ?? CALL_TIMEOUT_MS
  }

  get available() {
    return this.#executable !== null
  }

  async take(request: SnapshotRequest): Promise<Snapshot> {
    if (!this.available) throw new Error(NO_BROWSER())
    const gathered = await this.#gather(request.media)
    if (request.refuse && (gathered.late.size || (request.refuse === 'incomplete' && gathered.absent.length)))
      throw new MediaNotReady([...gathered.late], gathered.late.size > 0)
    await request.beforeRender?.()
    const run = this.#queue.then(() => this.#takeNow(request, gathered))
    this.#queue = run.catch(() => {})
    const snapshot = await run
    if (request.refuse && (!snapshot.rendered || snapshot.late.length)) throw new MediaNotReady(snapshot.late, true)
    return snapshot
  }

  async #gather(urls: readonly string[]): Promise<Gathered> {
    const files = new Map<string, { body: Buffer; contentType: string }>()
    const late = new Set(urls.map((url) => new URL(url).href))
    const absent: string[] = []
    let open = true
    const all = Promise.all(
      [...late]
        .map(async (href) => {
          const res = await this.#media(new URL(href))
          const body = Buffer.from(await res.arrayBuffer())
          const state = res.headers.get(MEDIA_STATE_HEADER)
          if (!open || !res.ok || state === 'late') return
          files.set(href, { body, contentType: res.headers.get('content-type') ?? 'application/octet-stream' })
          late.delete(href)
          if (state === 'absent') absent.push(href)
        })
        .map((one) => one.catch(() => {})),
    )
    await Promise.race([all, pause(this.#waitMs)])
    open = false
    return { files, late, absent }
  }

  #open() {
    if (!this.#executable) throw new Error(NO_BROWSER())
    if (!this.#browser || this.#browser.closed) this.#browser = new Browser(this.#executable, this.#cacheDir)
    return this.#browser
  }

  async #takeNow(request: SnapshotRequest, gathered: Gathered): Promise<Snapshot> {
    if (this.#idle) clearTimeout(this.#idle)
    const browser = this.#open()
    const { browserContextId } = await browser.call('Target.createBrowserContext')
    try {
      const { targetId } = await browser.call('Target.createTarget', { url: 'about:blank', browserContextId })
      const { sessionId } = await browser.call('Target.attachToTarget', { targetId, flatten: true })
      return await this.#render(browser, sessionId as string, request, gathered)
    } finally {
      await browser.call('Target.disposeBrowserContext', { browserContextId }).catch(() => {})
      this.#idle = setTimeout(() => void this.#browser?.close(), this.#idleMs)
      this.#idle.unref?.()
    }
  }

  async #render(browser: Browser, session: string, request: SnapshotRequest, gathered: Gathered): Promise<Snapshot> {
    const call = (method: string, params: object = {}) => browser.call(method, params, session)
    let loaded = () => {}
    const load = new Promise<boolean>((resolve) => {
      loaded = () => resolve(true)
    })
    const stop = browser.on((message) => {
      if (message.sessionId !== session) return
      if (message.method === 'Page.loadEventFired') loaded()
      if (message.method === 'Fetch.requestPaused')
        void this.#answer(call, message.params ?? {}, request.html, gathered).catch(() => {})
    })
    try {
      await call('Page.enable')
      await call('Emulation.setScriptExecutionDisabled', { value: true })
      await call('Fetch.enable', { patterns: [{ urlPattern: '*' }] })
      await call('Emulation.setDeviceMetricsOverride', {
        width: request.width,
        height: request.height,
        deviceScaleFactor: 1,
        mobile: false,
      })
      await call('Page.navigate', { url: `${FRAME_ORIGIN}/` })
      const rendered = await Promise.race([load, pause(this.#waitMs).then(() => false)])
      const { format } = request
      const mimeType = `image/${format}` as const
      const { data } = await call('Page.captureScreenshot', {
        format,
        ...(format === 'png' ? {} : { quality: SNAPSHOT_QUALITY[format] }),
        clip: { x: 0, y: 0, width: request.width, height: request.height, scale: request.scale },
        captureBeyondViewport: true,
      })
      const blocks = request.measure ? await measured(call) : undefined
      return {
        data: data as string,
        mimeType,
        ...(blocks ? { blocks } : {}),
        rendered,
        late: [...gathered.late],
        absent: gathered.absent,
      }
    } finally {
      stop()
    }
  }

  async #answer(
    call: (method: string, params?: object) => Promise<unknown>,
    paused: Record<string, unknown>,
    html: string,
    { files, late }: Gathered,
  ) {
    const requestId = paused.requestId as string
    const url = new URL((paused.request as { url: string }).url)
    if (url.origin !== FRAME_ORIGIN) return call('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' })
    const fulfill = (body: Buffer, contentType: string) =>
      call('Fetch.fulfillRequest', {
        requestId,
        responseCode: 200,
        responseHeaders: [
          { name: 'Content-Type', value: contentType },
          { name: 'Access-Control-Allow-Origin', value: '*' },
        ],
        body: body.toString('base64'),
      })
    if (url.pathname === '/') return fulfill(Buffer.from(html, 'utf8'), 'text/html; charset=utf-8')
    const file = files.get(url.href)
    if (file) return fulfill(file.body, file.contentType)
    if (url.pathname.startsWith(MEDIA_PREFIX)) late.add(url.href)
    return call('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' })
  }

  async close() {
    if (this.#idle) clearTimeout(this.#idle)
    await this.#browser?.close()
  }
}
