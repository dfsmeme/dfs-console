import { type ChildProcess, spawn } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'
import type { Readable, Writable } from 'node:stream'
import { setTimeout as sleep } from 'node:timers/promises'
import { copyOf } from '@dfs/contracts'
import { findOnPath } from '@dfs/plugin-server/render-browser'
import { benchCopy } from './copy/bench.ts'
import { type DesktopApp, findApp, installedApps } from './desktop-apps.ts'
import { STAGE } from './desktop-stage.ts'
import { type BenchAction, BenchError, type Look, type OnFrame, type Screen, VIEW } from './screen.ts'

export const DESKTOP_PROGRAMS = ['bwrap', 'dbus-run-session', 'gjs', 'gnome-shell', 'pipewire', 'wireplumber']
export const FILES_LIMIT = 5
export const FILE_BYTES_LIMIT = 200 * 1024 * 1024
const APPS_LISTED = 40
const GUEST = '/home/user'
const RUNTIME = '/run/guest'
const START_LIMIT_MS = 45_000
const REPLY_LIMIT_MS = 20_000
const MOVE_STEPS = 14
const TYPED_LIMIT = 120
const WHEEL = 120

const KEYS: Record<string, number> = {
  Enter: 0xff0d,
  Tab: 0xff09,
  Escape: 0xff1b,
  Backspace: 0xff08,
  Delete: 0xffff,
  ArrowLeft: 0xff51,
  ArrowUp: 0xff52,
  ArrowRight: 0xff53,
  ArrowDown: 0xff54,
  PageUp: 0xff55,
  PageDown: 0xff56,
  Home: 0xff50,
  End: 0xff57,
  ...Object.fromEntries(Array.from({ length: 12 }, (_, at) => [`F${at + 1}`, 0xffbe + at])),
}
const MODIFIERS: Record<string, number> = { Alt: 0xffe9, Control: 0xffe3, Meta: 0xffeb, Shift: 0xffe1 }

const SETTINGS = `[org/gnome/shell]
welcome-dialog-last-shown-version='999'
[org/gnome/desktop/interface]
text-scaling-factor=1.25
cursor-blink=false
[org/gnome/desktop/notifications]
show-banners=false
[org/gnome/desktop/session]
idle-delay=uint32 0
[org/gnome/mutter]
center-new-windows=true
`

export function keysOf(combination: string) {
  const parts = combination.split('+').map((part) => part.trim())
  const name = parts.pop() ?? ''
  const held = parts.flatMap((part) => MODIFIERS[part] ?? [])
  const key = KEYS[name] ?? (/^[\x20-\x7e]$/.test(name) ? name.charCodeAt(0) : undefined)
  if (key === undefined || held.length < parts.length) throw new BenchError(copyOf(benchCopy).badKey(combination))
  return [...held, key]
}

export function sandboxArgs(home: string, app: DesktopApp, files: readonly string[]) {
  const { locale } = copyOf(benchCopy)
  const size = [VIEW.width * VIEW.scale, VIEW.height * VIEW.scale, VIEW.width, VIEW.height].map(String)
  const env = {
    PATH: '/usr/local/bin:/usr/bin:/bin:/usr/games',
    HOME: GUEST,
    USER: 'user',
    LANG: locale,
    XDG_RUNTIME_DIR: RUNTIME,
    XDG_CURRENT_DESKTOP: 'GNOME',
    XDG_SESSION_TYPE: 'wayland',
    GSETTINGS_BACKEND: 'keyfile',
    TZ: Intl.DateTimeFormat().resolvedOptions().timeZone,
  }
  return [
    ...['--ro-bind', '/usr', '/usr', '--ro-bind', '/etc', '/etc', '--ro-bind-try', '/opt', '/opt'],
    ...['bin', 'sbin', 'lib', 'lib64'].flatMap((name) => ['--symlink', `usr/${name}`, `/${name}`]),
    ...['--ro-bind-try', '/var/cache/fontconfig', '/var/cache/fontconfig'],
    ...['--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp', '--tmpfs', '/run'],
    ...['--ro-bind-try', '/run/systemd/resolve', '/run/systemd/resolve'],
    ...['--bind', home, GUEST, '--perms', '0700', '--dir', RUNTIME, '--chdir', GUEST],
    ...[
      '--unshare-pid',
      '--unshare-ipc',
      '--unshare-uts',
      '--hostname',
      'desktop',
      '--die-with-parent',
      '--new-session',
    ],
    '--clearenv',
    ...Object.entries(env).flatMap(([name, value]) => ['--setenv', name, value]),
    ...['dbus-run-session', '--', 'gjs', '-c', STAGE, ...size, app.file],
    ...files.map((name) => path.posix.join(GUEST, 'Documents', name)),
  ]
}

async function copyFiles(projectDir: string, files: readonly string[], home: string) {
  const copy = copyOf(benchCopy)
  const root = await realpath(projectDir)
  const names: string[] = []
  await mkdir(path.join(home, 'Documents'), { recursive: true })
  for (const file of files) {
    const source = await realpath(path.resolve(root, file)).catch(() => null)
    const inside = source ? path.relative(root, source) : '..'
    if (!source || !inside || inside.startsWith('..') || path.isAbsolute(inside))
      throw new BenchError(copy.badFile(file))
    const info = await stat(source)
    const name = path.basename(source)
    if (!info.isFile() || info.size > FILE_BYTES_LIMIT || names.includes(name)) throw new BenchError(copy.badFile(file))
    await copyFile(source, path.join(home, 'Documents', name))
    names.push(name)
  }
  return names
}

interface Message {
  frame?: string
  ready?: boolean
  error?: string
  done?: number
  value?: unknown
  failed?: string
}

export interface DesktopOptions {
  platform?: NodeJS.Platform
  find?: (name: string) => string | null
  apps?: () => Promise<DesktopApp[]>
}

export class DesktopScreen implements Screen {
  readonly #app: DesktopApp
  readonly #home: string
  readonly #files: string[]
  readonly #replies = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>()
  #child: ChildProcess | null = null
  #frame: OnFrame = () => {}
  #next = 1
  #error = ''
  #closed = false
  #at = { x: VIEW.width / 2, y: VIEW.height / 2 }

  private constructor(app: DesktopApp, home: string, files: string[]) {
    this.#app = app
    this.#home = home
    this.#files = files
  }

  static async open(
    { app: wanted, files }: { app: string; files: readonly string[] },
    projectDir: string,
    options: DesktopOptions = {},
  ) {
    const copy = copyOf(benchCopy)
    if ((options.platform ?? process.platform) !== 'linux') throw new BenchError(copy.desktopLinuxOnly)
    const find = options.find ?? ((name: string) => findOnPath(name) ?? null)
    const missing = DESKTOP_PROGRAMS.filter((name) => !find(name))
    if (missing.length) throw new BenchError(copy.desktopMissing(missing.join(', ')))
    const apps = await (options.apps ?? installedApps)()
    const app = findApp(apps, wanted)
    if (!app)
      throw new BenchError(
        copy.noApp(
          wanted,
          apps
            .slice(0, APPS_LISTED)
            .map((each) => each.name)
            .join(', '),
        ),
      )
    const home = await mkdtemp(path.join(tmpdir(), 'dfs-topics-desk-'))
    try {
      const settings = path.join(home, '.config', 'glib-2.0', 'settings')
      await mkdir(settings, { recursive: true })
      await writeFile(path.join(settings, 'keyfile'), SETTINGS)
      return new DesktopScreen(app, home, await copyFiles(projectDir, files, home))
    } catch (error) {
      await rm(home, { recursive: true, force: true })
      throw error
    }
  }

  get target() {
    return { url: null, app: this.#app.name }
  }

  get closed() {
    return this.#closed
  }

  async start(frame: OnFrame) {
    const copy = copyOf(benchCopy)
    this.#frame = frame
    const child = spawn('bwrap', sandboxArgs(this.#home, this.#app, this.#files), {
      stdio: ['pipe', 'pipe', 'ignore'],
      cwd: homedir(),
    })
    this.#child = child
    ;(child.stdin as Writable).on('error', () => {})
    const ready = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new BenchError(copy.desktopFailed(copy.desktopSlow))), START_LIMIT_MS)
      const stop = () => {
        clearTimeout(timer)
        this.#ended()
        reject(new BenchError(copy.desktopFailed(this.#error || copy.desktopStopped)))
      }
      child.once('error', stop)
      child.once('exit', stop)
      createInterface({ input: child.stdout as Readable }).on('line', (line) => {
        if (!line.startsWith('{')) return
        const message = JSON.parse(line) as Message
        if (message.frame) this.#frame(message.frame, Date.now() / 1000)
        else if (message.error) this.#error ||= message.error
        else if (message.ready) {
          clearTimeout(timer)
          resolve()
        } else if (message.done) {
          const reply = this.#replies.get(message.done)
          this.#replies.delete(message.done)
          if (message.failed) reply?.reject(new Error(message.failed))
          else reply?.resolve(message.value)
        }
      })
    })
    await ready
    return copy.openedApp(this.#app.name, this.#files)
  }

  #ended() {
    this.#closed = true
    for (const reply of this.#replies.values()) reply.reject(new Error(this.#error || 'Desktop closed'))
    this.#replies.clear()
  }

  #ask(name: string, value: unknown = null): Promise<unknown> {
    const input = this.#child?.stdin
    if (this.#closed || !input) return Promise.reject(new BenchError(copyOf(benchCopy).gone))
    const id = this.#next++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#replies.delete(id)
        reject(new Error(`${name} timed out`))
      }, REPLY_LIMIT_MS)
      this.#replies.set(id, {
        resolve: (answer) => {
          clearTimeout(timer)
          resolve(answer)
        },
        reject: (error) => {
          clearTimeout(timer)
          reject(error)
        },
      })
      input.write(`${JSON.stringify({ id, name, value })}\n`)
    })
  }

  async #move(x: number, y: number) {
    const from = this.#at
    for (let step = 1; step <= MOVE_STEPS; step += 1) {
      const part = 1 - (1 - step / MOVE_STEPS) ** 3
      const to = [from.x + (x - from.x) * part, from.y + (y - from.y) * part]
      await this.#ask(
        'move',
        to.map((value) => value * VIEW.scale),
      )
      await sleep(16)
    }
    this.#at = { x, y }
  }

  #point(x: number | undefined, y: number | undefined) {
    if (x === undefined || y === undefined || x < 0 || y < 0 || x >= VIEW.width || y >= VIEW.height)
      throw new BenchError(copyOf(benchCopy).badPoint(VIEW.width, VIEW.height))
    return { x, y }
  }

  async #press(keys: readonly number[]) {
    for (const key of keys) await this.#ask('key', [key, true])
    for (const key of keys.toReversed()) await this.#ask('key', [key, false])
  }

  async #type(text: string) {
    if (text.length <= TYPED_LIMIT && /^[\x20-\x7e\n]*$/.test(text)) {
      for (const char of text) {
        await this.#press([char === '\n' ? (KEYS.Enter as number) : char.charCodeAt(0)])
        await sleep(30)
      }
      return
    }
    await this.#ask('clip', text)
    await sleep(150)
    await this.#press(keysOf('Control+v'))
  }

  async perform(input: BenchAction): Promise<string> {
    const copy = copyOf(benchCopy)
    switch (input.action) {
      case 'navigate':
        throw new BenchError(copy.webOnly)
      case 'click':
      case 'double_click': {
        const { x, y } = this.#point(input.x, input.y)
        await this.#move(x, y)
        for (let count = 1; count <= (input.action === 'click' ? 1 : 2); count += 1) {
          await this.#ask('button', true)
          await sleep(60)
          await this.#ask('button', false)
          await sleep(40)
        }
        return input.action === 'click' ? copy.clicked(x, y) : copy.doubleClicked(x, y)
      }
      case 'type': {
        const text = input.text ?? ''
        if (!text) throw new BenchError(copy.needText)
        await this.#type(text)
        const chars = Array.from(text)
        return copy.typed(chars.length > 60 ? `${chars.slice(0, 60).join('')}…` : text)
      }
      case 'key': {
        await this.#press(keysOf(input.text ?? ''))
        return copy.pressed(input.text ?? '')
      }
      case 'scroll': {
        const { x, y } = this.#point(input.x ?? VIEW.width / 2, input.y ?? VIEW.height / 2)
        const total = Math.max(-5000, Math.min(5000, input.toY ?? 500))
        await this.#move(x, y)
        for (let step = 0; step < Math.max(1, Math.round(Math.abs(total) / WHEEL)); step += 1) {
          await this.#ask('wheel', Math.sign(total))
          await sleep(40)
        }
        return copy.scrolled(total)
      }
      case 'drag': {
        const from = this.#point(input.x, input.y)
        const to = this.#point(input.toX, input.toY)
        await this.#move(from.x, from.y)
        await this.#ask('button', true)
        await sleep(120)
        await this.#move(to.x, to.y)
        await sleep(120)
        await this.#ask('button', false)
        return copy.dragged(from.x, from.y, to.x, to.y)
      }
      case 'wait': {
        const seconds = Math.max(0.5, Math.min(30, input.seconds ?? 2))
        await sleep(seconds * 1000)
        return copy.waited(seconds)
      }
    }
  }

  async look(): Promise<Look> {
    const title = String(await this.#ask('title')) || this.#app.name
    const data = String(await this.#ask('shot'))
    return { url: '', title, text: '', shot: { data, mimeType: 'image/jpeg' } }
  }

  async still() {
    this.#frame = () => {}
  }

  async close() {
    const child = this.#child
    if (child && child.exitCode === null && child.signalCode === null) {
      const gone = new Promise<void>((resolve) => child.once('exit', () => resolve()))
      child.stdin?.end()
      const timer = setTimeout(() => child.kill('SIGKILL'), 3000)
      if (child.pid) await gone
      clearTimeout(timer)
    }
    this.#ended()
    await rm(this.#home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
  }
}
