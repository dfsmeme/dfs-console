import type { ChildProcess } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import path from 'node:path'
import { killChildTree } from '@dfs/contracts/process'
import { agentCopy } from '@dfs/plugin-server/agent-language'
import { checksText } from '../agent-text/checks.ts'
import { spawnWithChromeTemp } from '../hyperframes-process.ts'

const say = () => agentCopy(checksText)

const LAUNCH_TIMEOUT_MS = 20_000
const CALL_TIMEOUT_MS = 60_000

export interface PageSize {
  width: number
  height: number
}

type Listener = (params: Record<string, unknown>) => void

interface ExceptionDetails {
  text?: string
  exception?: { description?: string }
}

const REPORT_LIMIT = 300

export class ChromePage {
  readonly #child: ChildProcess
  readonly #socket: WebSocket
  readonly #profile: string
  readonly #pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>()
  readonly #listeners = new Map<string, Set<Listener>>()
  #next = 1
  #closed = false
  #lastReport: string | null = null

  constructor(child: ChildProcess, socket: WebSocket, profile: string) {
    this.#child = child
    this.#socket = socket
    this.#profile = profile
    socket.addEventListener('message', (event) => this.#receive(String(event.data)))
    socket.addEventListener('close', () => this.#fail(say().k85))
    child.once('exit', () => this.#fail(say().k84))
    this.on('Runtime.exceptionThrown', (params) => {
      const details = params.exceptionDetails as ExceptionDetails | undefined
      this.#report(details?.exception?.description ?? details?.text)
    })
    this.on('Runtime.consoleAPICalled', (params) => {
      if (params.type !== 'error' && params.type !== 'warning') return
      const args = Array.isArray(params.args) ? (params.args as { value?: unknown; description?: string }[]) : []
      this.#report(args.map((arg) => arg.description ?? String(arg.value ?? '')).join(' '))
    })
    this.on('Log.entryAdded', (params) => {
      const entry = params.entry as { level?: string; text?: string; url?: string } | undefined
      if (entry?.level !== 'error' && entry?.level !== 'warning') return
      this.#report(entry.url ? `${entry.text ?? ''} ${entry.url}` : entry.text)
    })
  }

  #report(text: string | undefined) {
    const line = text?.trim().split('\n')[0]?.slice(0, REPORT_LIMIT)
    if (line) this.#lastReport = line
  }

  get lastReport() {
    return this.#lastReport
  }

  #receive(text: string) {
    let message: {
      id?: number
      method?: string
      params?: Record<string, unknown>
      result?: unknown
      error?: { message?: string }
    }
    try {
      message = JSON.parse(text)
    } catch {
      return
    }
    if (typeof message.id === 'number') {
      const entry = this.#pending.get(message.id)
      if (!entry) return
      this.#pending.delete(message.id)
      if (message.error) entry.reject(new Error(message.error.message ?? say().k83))
      else entry.resolve(message.result)
      return
    }
    if (message.method) for (const listener of this.#listeners.get(message.method) ?? []) listener(message.params ?? {})
  }

  #fail(reason: string) {
    for (const entry of this.#pending.values()) entry.reject(new Error(reason))
    this.#pending.clear()
  }

  on(method: string, listener: Listener) {
    const set = this.#listeners.get(method) ?? new Set()
    set.add(listener)
    this.#listeners.set(method, set)
  }

  send<T = unknown>(method: string, params: Record<string, unknown> = {}, timeoutMs = CALL_TIMEOUT_MS): Promise<T> {
    if (this.#closed) return Promise.reject(new Error(say().k82))
    const id = this.#next++
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id)
        reject(new Error(say().k81(Math.round(timeoutMs / 1000))))
      }, timeoutMs)
      this.#pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer)
          resolve(value as T)
        },
        reject: (error) => {
          clearTimeout(timer)
          reject(error)
        },
      })
      this.#socket.send(JSON.stringify({ id, method, params }))
    })
  }

  async evaluate<T>(expression: string, timeoutMs = CALL_TIMEOUT_MS): Promise<T> {
    const result = await this.send<{
      result?: { value?: unknown }
      exceptionDetails?: ExceptionDetails
    }>('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, timeoutMs)
    if (result.exceptionDetails) {
      const detail = result.exceptionDetails.exception?.description ?? result.exceptionDetails.text ?? say().k80
      throw new Error(detail.split('\n')[0] ?? detail)
    }
    return result.result?.value as T
  }

  async close() {
    if (this.#closed) return
    this.#closed = true
    try {
      this.#socket.close()
    } catch {}
    killGroup(this.#child)
    await rm(this.#profile, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
  }
}

function killGroup(child: ChildProcess) {
  if (!killChildTree(child, 'SIGKILL')) child.kill('SIGKILL')
}

function devtoolsUrl(child: ChildProcess) {
  return new Promise<string>((resolve, reject) => {
    let buffer = ''
    const timer = setTimeout(() => reject(new Error(say().k79)), LAUNCH_TIMEOUT_MS)
    child.stderr?.on('data', (chunk: Buffer) => {
      buffer = (buffer + chunk.toString()).slice(-8000)
      const match = /DevTools listening on (ws:\/\/\S+)/.exec(buffer)
      if (match) {
        clearTimeout(timer)
        resolve(match[1] as string)
      }
    })
    child.once('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.once('exit', (code) => {
      clearTimeout(timer)
      reject(new Error(say().k78(code, buffer.trim().split('\n').at(-1) ?? '')))
    })
  })
}

export interface PageOptions {
  args?: readonly string[]
  group?: boolean
  scale?: number
}

export async function openPage(
  executable: string,
  tempDir: string,
  size: PageSize,
  { args = [], group = true, scale = 1 }: PageOptions = {},
): Promise<ChromePage> {
  const profile = await mkdtemp(path.join(tempDir, 'chrome-'))
  let child: ChildProcess | undefined
  try {
    child = spawnWithChromeTemp(
      executable,
      [
        '--headless',
        '--remote-debugging-port=0',
        `--user-data-dir=${profile}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--test-type',
        '--disable-infobars',
        '--mute-audio',
        '--hide-scrollbars',
        '--autoplay-policy=no-user-gesture-required',
        `--window-size=${size.width},${size.height}`,
        ...args,
        'about:blank',
      ],
      profile,
      { stdio: ['ignore', 'ignore', 'pipe'], group },
    )
    const url = await devtoolsUrl(child)
    const base = url.replace(/^ws:/, 'http:').replace(/\/devtools\/.*$/, '')
    const targets = (await (await fetch(`${base}/json/list`)).json()) as {
      type?: string
      webSocketDebuggerUrl?: string
    }[]
    const target = targets.find((entry) => entry.type === 'page' && entry.webSocketDebuggerUrl)
    if (!target?.webSocketDebuggerUrl) throw new Error(say().k77)
    const socket = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener('open', () => resolve(), { once: true })
      socket.addEventListener('error', () => reject(new Error(say().k76)), { once: true })
    })
    const page = new ChromePage(child, socket, profile)
    await page.send('Runtime.enable')
    await page.send('Page.enable')
    await page.send('Log.enable')
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: size.width,
      height: size.height,
      deviceScaleFactor: scale,
      mobile: false,
    })
    return page
  } catch (error) {
    if (child) killGroup(child)
    await rm(profile, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
    throw error
  }
}
