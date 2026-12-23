import { type ChildProcess, spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { Readable, Writable } from 'node:stream'
import { killChildTree } from '@dfs/contracts/process'

type Fields = Record<string, unknown>
type Listener = (params: Fields) => void

const CALL_TIMEOUT_MS = 30_000
const SOCKET_PATH_BYTES = 107
const SOCKET_SUFFIX = '/com.google.Chrome.XXXXXX/SingletonSocket'

export class Chrome {
  readonly #child: ChildProcess
  readonly #profile: string
  readonly #calls = new Map<number, { resolve: (value: Fields) => void; reject: (error: Error) => void }>()
  readonly #listeners = new Map<string, Set<Listener>>()
  #next = 1
  #rest = ''
  #closed = false
  session = ''

  private constructor(child: ChildProcess, profile: string) {
    this.#child = child
    this.#profile = profile
    const output = child.stdio[4] as Readable
    output.setEncoding('utf8')
    output.on('data', (chunk: string) => this.#read(chunk))
    output.on('error', () => {})
    ;(child.stdio[3] as Writable).on('error', () => {})
    child.once('exit', () => this.#ended())
    child.once('error', () => this.#ended())
  }

  static async launch(executable: string, width: number, height: number, scale: number) {
    const profile = await mkdtemp(path.join(tmpdir(), 'dfs-topics-test-'))
    const ownTemp = process.platform === 'linux' && Buffer.byteLength(profile + SOCKET_SUFFIX) <= SOCKET_PATH_BYTES
    const child = spawn(
      executable,
      [
        '--headless=new',
        '--remote-debugging-pipe',
        `--user-data-dir=${profile}`,
        `--window-size=${width},${height}`,
        `--force-device-scale-factor=${scale}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-extensions',
        '--disable-sync',
        '--disable-background-networking',
        '--password-store=basic',
        '--use-mock-keychain',
        '--mute-audio',
        '--hide-scrollbars',
        'about:blank',
      ],
      {
        stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
        env: ownTemp ? { ...process.env, TMPDIR: profile } : process.env,
      },
    )
    const chrome = new Chrome(child, profile)
    try {
      const { targetInfos } = (await chrome.#send('Target.getTargets', {}, '')) as {
        targetInfos: { targetId: string; type: string }[]
      }
      const page = targetInfos.find((target) => target.type === 'page')
      const targetId =
        page?.targetId ??
        ((await chrome.#send('Target.createTarget', { url: 'about:blank' }, '')) as { targetId: string }).targetId
      const { sessionId } = (await chrome.#send('Target.attachToTarget', { targetId, flatten: true }, '')) as {
        sessionId: string
      }
      chrome.session = sessionId
      return chrome
    } catch (error) {
      await chrome.close()
      throw error
    }
  }

  get closed() {
    return this.#closed
  }

  #read(chunk: string) {
    this.#rest += chunk
    for (let end = this.#rest.indexOf('\0'); end >= 0; end = this.#rest.indexOf('\0')) {
      const message = JSON.parse(this.#rest.slice(0, end)) as {
        id?: number
        method?: string
        params?: Fields
        result?: Fields
        error?: { message: string }
      }
      this.#rest = this.#rest.slice(end + 1)
      if (message.id !== undefined) {
        const call = this.#calls.get(message.id)
        this.#calls.delete(message.id)
        if (message.error) call?.reject(new Error(message.error.message))
        else call?.resolve(message.result ?? {})
      } else if (message.method)
        for (const listener of this.#listeners.get(message.method) ?? []) listener(message.params ?? {})
    }
  }

  #ended() {
    this.#closed = true
    for (const call of this.#calls.values()) call.reject(new Error('Browser closed'))
    this.#calls.clear()
  }

  #send(method: string, params: Fields, sessionId: string): Promise<Fields> {
    if (this.#closed) return Promise.reject(new Error('Browser closed'))
    const id = this.#next++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#calls.delete(id)
        reject(new Error(`${method} timed out`))
      }, CALL_TIMEOUT_MS)
      const settle =
        <T>(done: (value: T) => void) =>
        (value: T) => {
          clearTimeout(timer)
          done(value)
        }
      this.#calls.set(id, { resolve: settle(resolve), reject: settle(reject) })
      ;(this.#child.stdio[3] as Writable).write(
        `${JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })}\0`,
      )
    })
  }

  send(method: string, params: Fields = {}) {
    return this.#send(method, params, this.session)
  }

  on(method: string, listener: Listener) {
    const listeners = this.#listeners.get(method) ?? new Set()
    listeners.add(listener)
    this.#listeners.set(method, listeners)
    return () => listeners.delete(listener)
  }

  async close() {
    if (!this.#closed) {
      const gone = new Promise<void>((resolve) => this.#child.once('exit', () => resolve()))
      void this.#send('Browser.close', {}, '').catch(() => {})
      const timer = setTimeout(() => killChildTree(this.#child, 'SIGKILL'), 3000)
      if (this.#child.pid) await gone
      clearTimeout(timer)
      this.#ended()
    }
    await rm(this.#profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
  }
}
