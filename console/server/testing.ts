import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, request, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { newProjectId } from '@dfs/contracts'
import { WebSocket } from 'ws'
import type { ApprovalRequest, PermissionMode, ProviderStatus, ThreadItem } from '../shared/api.ts'
import type {
  AgentProvider,
  AgentSession,
  AgentSink,
  ApprovalAnswer,
  SessionContext,
  SteerOutcome,
  SteerRequest,
  ToolImageData,
  TurnOutcome,
  TurnRequest,
} from './agents/types.ts'
import { issuePairingCode } from './pairing-codes.ts'
import { type LoadedPlugin, loadPluginManifests } from './plugins/manifests.ts'
import type { TestConsole } from './test-console.ts'

export const ECHO_PLUGIN_DIR = fileURLToPath(new URL('./test-fixtures/echo-plugin/', import.meta.url))
export const ECHO_GLOBAL_DIR = fileURLToPath(new URL('./test-fixtures/echo-global/', import.meta.url))
export const CONSOLE_REPO = fileURLToPath(new URL('../../', import.meta.url))

export function tempDir(prefix = 'dfs-console-test-') {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  return { dir, remove: () => rmSync(dir, { recursive: true, force: true }) }
}

export function writeText(file: string, text: string | Buffer) {
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(file, text)
}

const GIT_IDENTITY = ['-c', 'user.name=测试', '-c', 'user.email=test@localhost', '-c', 'commit.gpgsign=false']

export function git(cwd: string, ...args: string[]) {
  return execFileSync('git', [...GIT_IDENTITY, ...args], { cwd, encoding: 'utf8' })
}

export function commitAll(cwd: string, message: string) {
  git(cwd, 'add', '-A')
  git(cwd, 'commit', '-q', '-m', message)
}

export function writeJson(file: string, value: unknown) {
  writeText(file, `${JSON.stringify(value, null, 2)}\n`)
}

export function addProject(c: TestConsole, path: string) {
  return c.projects.add(join(c.root, ...path.split('/'))).id
}

export function makeVideoRepo(root: string, path: string, layout: 'remotion-dir' | 'root' = 'remotion-dir') {
  const dir = join(root, ...path.split('/'))
  const engineDir = layout === 'remotion-dir' ? 'remotion' : '.'
  writeJson(join(dir, engineDir, 'package.json'), { name: 'video', dependencies: { remotion: '4.0.0' } })
  writeJson(join(dir, '.dfs', 'project.json'), { id: newProjectId(), engine: 'remotion', engineDir })
  return dir
}

function loadFixture(dir: string): LoadedPlugin {
  const { plugins, problems } = loadPluginManifests([dir])
  if (problems.length || !plugins[0]) throw new Error(`测试插件的清单有问题：${JSON.stringify(problems)}`)
  return plugins[0]
}

export function echoPlugin(): LoadedPlugin {
  return loadFixture(ECHO_PLUGIN_DIR)
}

export function echoGlobalPlugin(): LoadedPlugin {
  return loadFixture(ECHO_GLOBAL_DIR)
}

export function listen(server: Server) {
  return new Promise<string>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (address && typeof address === 'object') resolve(`http://127.0.0.1:${address.port}`)
    })
  })
}

export function closeServer(server: Server) {
  server.closeAllConnections()
  return new Promise<void>((resolve) => server.close(() => resolve()))
}

export async function pairCookie(c: Pick<TestConsole, 'db' | 'origin'>) {
  const { code } = issuePairingCode(c.db)
  const res = await fetch(`${c.origin}/api/pair`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) Chrome/142.0' },
    body: JSON.stringify({ token: code }),
  })
  return (res.headers.get('set-cookie') ?? '').split(';')[0]
}

export function startHttpServer(handler: Parameters<typeof createServer>[1]) {
  const server = createServer(handler)
  return listen(server).then((origin) => ({ origin, server, close: () => closeServer(server) }))
}

export interface TestSocket {
  status: number
  headers: Record<string, string | string[] | undefined>
  send: (text: string) => void
  next: () => Promise<string>
  closed: Promise<void>
  close: () => void
}

function encodeClientFrame(text: string) {
  const payload = Buffer.from(text)
  const mask = randomBytes(4)
  const header =
    payload.length < 126
      ? Buffer.from([0x81, 0x80 | payload.length])
      : Buffer.from([0x81, 0x80 | 126, payload.length >> 8, payload.length & 0xff])
  const masked = Buffer.from(payload)
  for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i % 4]
  return Buffer.concat([header, mask, masked])
}

function decodeServerFrames(buffer: Buffer) {
  const messages: string[] = []
  let offset = 0
  while (buffer.length - offset >= 2) {
    let length = buffer[offset + 1] & 0x7f
    let start = offset + 2
    if (length === 126) {
      if (buffer.length - offset < 4) break
      length = buffer.readUInt16BE(offset + 2)
      start = offset + 4
    }
    if (buffer.length < start + length) break
    if ((buffer[offset] & 0x0f) === 0x1) messages.push(buffer.subarray(start, start + length).toString('utf8'))
    offset = start + length
  }
  return { messages, rest: buffer.subarray(offset) }
}

export function connectWebSocket(url: string, headers: Record<string, string> = {}) {
  return new Promise<TestSocket>((resolve, reject) => {
    const req = request(url, {
      headers: {
        connection: 'Upgrade',
        upgrade: 'websocket',
        'sec-websocket-version': '13',
        'sec-websocket-key': randomBytes(16).toString('base64'),
        ...headers,
      },
    })
    req.on('upgrade', (res, socket) => {
      let buffered: Buffer = Buffer.alloc(0)
      const queue: string[] = []
      const waiters: ((message: string) => void)[] = []
      socket.on('data', (chunk: Buffer) => {
        const decoded = decodeServerFrames(Buffer.concat([buffered, chunk]))
        buffered = decoded.rest
        for (const message of decoded.messages) {
          const waiter = waiters.shift()
          if (waiter) waiter(message)
          else queue.push(message)
        }
      })
      socket.on('error', () => {})
      resolve({
        status: res.statusCode ?? 0,
        headers: res.headers,
        send: (text) => socket.write(encodeClientFrame(text)),
        next: () => {
          const queued = queue.shift()
          return queued !== undefined ? Promise.resolve(queued) : new Promise((done) => waiters.push(done))
        },
        closed: new Promise((done) => socket.once('close', () => done())),
        close: () => socket.destroy(),
      })
    })
    req.on('response', (res) => {
      res.resume()
      resolve({
        status: res.statusCode ?? 0,
        headers: res.headers,
        send: () => {},
        next: () => Promise.reject(new Error('没有升级成 WebSocket')),
        closed: Promise.resolve(),
        close: () => {},
      })
    })
    req.on('error', reject)
    req.end()
  })
}

export interface EventClient<T> {
  status: number
  messages: T[]
  beats: number[]
  send: (value: unknown) => void
  closed: Promise<{ code: number; reason: string }>
  close: () => void
}

export function openEventClient<T>(
  url: string,
  headers: Record<string, string> = {},
  options: { autoPong?: boolean } = {},
): Promise<EventClient<T>> {
  const socket = new WebSocket(url.replace(/^http/, 'ws'), { headers, autoPong: options.autoPong ?? true })
  const messages: T[] = []
  const beats: number[] = []
  socket.on('message', (data, isBinary) => {
    if (isBinary) beats.push(Date.now())
    else messages.push(JSON.parse(String(data)) as T)
  })
  const closed = new Promise<{ code: number; reason: string }>((resolve) =>
    socket.once('close', (code, reason) => resolve({ code, reason: reason.toString() })),
  )
  const client = (status: number): EventClient<T> => ({
    status,
    messages,
    beats,
    send: (value) => socket.send(JSON.stringify(value)),
    closed,
    close: () => socket.terminate(),
  })
  return new Promise((resolve, reject) => {
    socket.once('open', () => resolve(client(101)))
    socket.once('unexpected-response', (req, res) => {
      res.resume()
      req.destroy()
      resolve(client(res.statusCode ?? 0))
    })
    socket.on('error', reject)
  })
}

export async function until<T>(check: () => T | undefined | false, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const value = check()
    if (value) return value
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  throw new Error('等待超时')
}

export function recordingSink(
  answer: (request: ApprovalRequest) => ApprovalAnswer | Promise<ApprovalAnswer> = () => ({
    decision: 'accept',
    feedback: null,
  }),
) {
  const items = new Map<string, ThreadItem>()
  const order: string[] = []
  const approvals: { itemId: string | null; request: ApprovalRequest; signal?: AbortSignal }[] = []
  const outcomes: TurnOutcome[] = []
  const sessions: string[] = []
  const images: ToolImageData[] = []
  const sink: AgentSink = {
    item: (itemId, item) => {
      if (!items.has(itemId)) order.push(itemId)
      items.set(itemId, item)
    },
    approval: async (itemId, request, signal) => {
      approvals.push({ itemId, request, signal })
      return answer(request)
    },
    image: (image) => {
      images.push(image)
      return { hash: `h${images.length}`, mimeType: image.mimeType, caption: image.caption }
    },
    providerSession: (id) => sessions.push(id),
    turnEnded: (outcome) => outcomes.push(outcome),
  }
  return { sink, items, order, approvals, outcomes, sessions, images }
}

export class FakeSession implements AgentSession {
  readonly ctx: SessionContext
  readonly turns: TurnRequest[] = []
  readonly steers: { request: SteerRequest; settle: (outcome: SteerOutcome) => void }[] = []
  readonly modes: PermissionMode[] = []
  readonly models: string[] = []
  stops = 0
  closed = false

  constructor(ctx: SessionContext) {
    this.ctx = ctx
  }

  preparing: Promise<void> | null = null

  async startTurn(request: TurnRequest) {
    request.beforeSend?.()
    this.turns.push(request)
    if (this.preparing) {
      request.onPreparing?.()
      await this.preparing
    }
    if (!this.ctx.remote) request.onAccepted?.()
  }

  steer(request: SteerRequest) {
    return new Promise<SteerOutcome>((settle) => this.steers.push({ request, settle }))
  }

  async stop() {
    this.stops++
    this.ctx.sink.turnEnded({ status: 'interrupted', reason: null })
  }

  async setPermissionMode(mode: PermissionMode) {
    this.modes.push(mode)
  }

  async setModel(model: string) {
    this.models.push(model)
  }

  async close() {
    this.closed = true
  }
}

export class FakeProvider implements AgentProvider {
  readonly id = 'claude' as const
  readonly sessions: FakeSession[] = []
  invalidations = 0

  async status(): Promise<ProviderStatus> {
    return {
      id: 'claude',
      name: 'Claude',
      enabled: true,
      installed: true,
      executable: '/usr/local/bin/claude',
      version: '1.0.0',
      loggedIn: true,
      account: { email: 'owner@example.com', plan: 'max' },
      models: [
        {
          id: 'haiku',
          name: 'Haiku',
          description: null,
          efforts: [],
          defaultEffort: null,
          fast: false,
          ultracode: false,
        },
      ],
      defaultModel: 'haiku',
      problem: null,
      checkedAt: 0,
      advisory: null,
      update: null,
    }
  }

  invalidate() {
    this.invalidations++
  }

  config() {
    return { command: 'claude', executable: null, configDir: null, launchArgs: [], env: {}, fingerprint: 'fake' }
  }

  newSessionId() {
    return 'session-1'
  }

  open(context: SessionContext) {
    const session = new FakeSession(context)
    this.sessions.push(session)
    return session
  }

  async shutdown() {}
}
