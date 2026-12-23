import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, request, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { newProjectId } from '@dfs/contracts'
import { WebSocket } from 'ws'
import { CONSOLE_SETTINGS, type ConsoleEvent, type PermissionMode, type ProviderStatus } from '../shared/api.ts'
import { LatestVersions } from './agents/maintenance.ts'
import { ProviderRegistry } from './agents/registry.ts'
import { defaultSessionConfig } from './agents/session-config.ts'
import type {
  AgentProvider,
  AgentSession,
  SessionContext,
  SteerOutcome,
  SteerRequest,
  TurnRequest,
} from './agents/types.ts'
import { createApp } from './app.ts'
import { Checkpoints } from './checkpoints/checkpoints.ts'
import { Connections } from './connections.ts'
import { defineConsoleSettings, wireConsoleSettings } from './console-settings.ts'
import { type Database, openDataDir } from './db.ts'
import { EmbedCodes } from './embed.ts'
import { EventSockets } from './event-sockets.ts'
import { EventHub } from './events.ts'
import { FileSeen } from './file-seen.ts'
import { renderGatePages } from './gate-page.ts'
import { createConsoleServer } from './http-server.ts'
import type { IdleCheck } from './idle.ts'
import { Bookmarks } from './items/bookmarks.ts'
import { ItemUses } from './items/item-uses.ts'
import { PluginItems } from './items/plugin-items.ts'
import { ProjectItems } from './items/project-items.ts'
import type { LocalService } from './local-service.ts'
import { MediaStore } from './media.ts'
import { issuePairingCode } from './pairing-codes.ts'
import { AgentTools } from './plugins/agent-tools.ts'
import { wireCards } from './plugins/cards.ts'
import { wireCreatedNotices } from './plugins/created.ts'
import { PluginHost, type PluginHostOptions } from './plugins/host.ts'
import type { HostApiDeps } from './plugins/host-api.ts'
import { type LoadedPlugin, loadPluginManifests } from './plugins/manifests.ts'
import { PluginProjectDelete } from './plugins/project-delete.ts'
import { definePluginSettings, pluginSettingValues, wirePluginSettings } from './plugins/settings.ts'
import { type PluginTurnSource, PluginTurnUndo } from './plugins/turn-undo.ts'
import { ProjectCreator } from './project-creation.ts'
import { ProjectDeletion } from './project-deletion.ts'
import { FilesHub } from './project-watch.ts'
import { Projects, readEngineProject } from './projects.ts'
import { defineProviderSettings, ProviderConfigs, wireProviderSettings } from './provider-settings.ts'
import { reachability } from './reachability.ts'
import { SecretStore } from './secrets.ts'
import { type Env, Settings } from './settings.ts'
import { Storage, type StorageOptions } from './storage.ts'
import { refuseTailscale, Tailnet } from './tailnet.ts'
import type { TailscaleRunner } from './tailscale.ts'
import { materializeSkills, readAgentSources } from './threads/agent-instructions.ts'
import { Conversations } from './threads/conversations.ts'
import { panelWindows } from './threads/link-instructions.ts'
import { removedSkills } from './threads/removed-skills.ts'
import { Worktrees } from './worktrees.ts'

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

export interface TestConsole {
  restartServer: () => Promise<{ origin: string; close: () => Promise<void> }>
  origin: string
  db: Database
  embedCodes: EmbedCodes
  root: string
  projects: Projects
  host: PluginHost
  hub: EventHub
  connections: Connections
  eventSockets: EventSockets
  conversations: Conversations
  worktrees: Worktrees
  agentTools: AgentTools
  media: MediaStore
  settings: Settings
  secrets: SecretStore
  providerConfigs: ProviderConfigs
  registry: ProviderRegistry
  tailnet: Tailnet
  creator: ProjectCreator
  storage: Storage
  dataDir: string
  webUpgrades: IncomingMessage[]
  close: () => Promise<void>
}

export async function startTestConsole(
  options: {
    plugins?: LoadedPlugin[]
    host?: Partial<PluginHostOptions>
    providers?: AgentProvider[]
    checkpoints?: boolean
    pluginTurns?: PluginTurnSource
    heartbeatMs?: number
    beatMs?: number
    greeting?: () => ConsoleEvent | readonly ConsoleEvent[] | null
    env?: Env
    home?: string
    tailscale?: TailscaleRunner
    creatorEnv?: Env
    storage?: Partial<StorageOptions>
    hostHandOff?: HostApiDeps['handOff']
    activity?: Pick<IdleCheck, 'beginWrite'>
    maintenance?: { readonly locked: boolean; readonly view?: { readonly reason: string } | null }
    localService?: LocalService | null
  } = {},
): Promise<TestConsole> {
  const data = tempDir('dfs-console-data-')
  const rootDir = tempDir('dfs-console-root-')
  const db = openDataDir(data.dir)
  const hub = new EventHub()
  const settings = new Settings({
    db,
    env: { DFS_CONSOLE_PROJECTS_DIR: rootDir.dir, DFS_CONSOLE_TAILSCALE: 'off', ...options.env },
    publish: (event) => hub.publish(event),
  })
  const tailnet = new Tailnet({ run: options.tailscale ?? refuseTailscale(), localPort: 9010 })
  defineConsoleSettings(settings, { home: options.home ?? data.dir })
  const home = options.home ?? data.dir
  const newProjectsDir = () => settings.get<string>(CONSOLE_SETTINGS.newProjectsDir)
  const projects = new Projects(db, { home })
  const creator = new ProjectCreator({
    projects,
    newProjectsDir,
    env: options.creatorEnv,
    publish: (event) => hub.publish(event),
  })
  const secrets = new SecretStore(join(data.dir, 'secrets'))
  defineProviderSettings(settings, { secrets, home: options.home ?? data.dir })
  for (const provider of options.providers ?? []) settings.set(`providers.${provider.id}.enabled`, true)
  const providerConfigs = new ProviderConfigs({
    settings,
    secrets,
    env: options.env ?? {},
    home: options.home ?? data.dir,
  })
  const registry = new ProviderRegistry({
    providers: options.providers ?? [],
    enabled: (provider) => providerConfigs.enabled(provider),
    bump: (provider) => providerConfigs.bump(provider),
    publish: (event) => hub.publish(event),
    latest: new LatestVersions({ fetch: async () => null }),
  })
  wireProviderSettings({ settings, changed: (provider) => registry.changed(provider) })
  const embedCodes = new EmbedCodes()
  const connections = new Connections()
  let origin = ''
  const host = new PluginHost({
    plugins: options.plugins ?? [],
    resolveRepoDir: (id) => projects.resolve(id).dir,
    startTimeoutMs: 15_000,
    healthIntervalMs: 50,
    settingValues: (plugin) => pluginSettingValues(settings, plugin),
    storage: (plugin) => storage.pluginStorage(plugin),
    storageProblem: () => storage.unreadable(),
    hostUrl: () => origin,
    ...options.host,
  })
  const storage = new Storage({
    db,
    home: data.dir,
    consoleRepo: CONSOLE_REPO,
    plugins: () => host.plugins,
    projectDirs: () => projects.list().map((project) => project.dir),
    sync: (timeoutMs) => host.syncStorage(timeoutMs),
    tasks: () => host.storageTasks(),
    recovered: () => host.restartStorageUsers(),
    restart: (failure) => void host.restart(failure.projectId, failure.pluginId),
    publish: (event) => hub.publish(event),
    publishIntervalMs: 0,
    ...options.storage,
  })
  host.onChange((status) => hub.publish({ type: 'plugin', status }))
  definePluginSettings(settings, host)
  wireConsoleSettings({ settings, tailnet })
  wirePluginSettings(settings, host)
  const checkpoints = options.checkpoints ? new Checkpoints({ db, dir: join(data.dir, 'checkpoints') }) : undefined
  const agentTools = new AgentTools({ origin: () => origin, host })
  const media = new MediaStore(join(data.dir, 'media'))
  const worktrees = new Worktrees({ dir: join(data.dir, 'worktrees') })
  const conversations = new Conversations({
    db,
    projects,
    hub,
    providers: options.providers ?? [],
    checkpoints,
    worktrees,
    media,
    tools: agentTools,
    pluginTurns: options.pluginTurns ?? new PluginTurnUndo(host),
    windows: () => panelWindows(host.plugins.map((plugin) => plugin.manifest)),
    agentSources: () => readAgentSources(host.plugins, removedSkills(db)),
    skillsFor: (sources, language, inUse) =>
      materializeSkills(join(data.dir, 'agent-skills'), sources, language, inUse),
    readEngineProject,
    enabled: (provider) => providerConfigs.enabled(provider),
    initialEffort: (provider) => providerConfigs.initialEffort(provider),
  })
  agentTools.turnOf = (threadId) => conversations.currentTurn(threadId)
  agentTools.onToolCall = (...args) => conversations.trackToolCall(...args)
  const hostThreads = wireCards(conversations, agentTools)
  const hostCreated = wireCreatedNotices({
    publish: (event) => hub.publish(event),
    agentTools,
    creatorOf: (projectId) => conversations.creatorOf(projectId),
  })
  const fileSeen = new FileSeen(db)
  const filesHub = new FilesHub({ resolve: (id) => projects.resolve(id), seen: fileSeen })
  const eventSockets = new EventSockets({
    files: filesHub,
    hub,
    threads: conversations,
    greeting: options.greeting,
    heartbeatMs: options.heartbeatMs,
    beatMs: options.beatMs,
  })
  const projectItems = new ProjectItems({
    bookmarks: new Bookmarks(db),
    projects,
    plugins: new PluginItems(host),
    publish: (event) => hub.publish(event),
  })
  hub.subscribe((event) => {
    if (event.type === 'project-deleted') projectItems.forget(event.projectId)
  })
  const itemUses = new ItemUses({ db, host, projects })
  const deletion = new ProjectDeletion({
    projects,
    conversations,
    plugins: new PluginProjectDelete(host),
    host,
    worktrees,
    publish: (event) => hub.publish(event),
    home,
    guarded: () => [data.dir, storage.dir() ?? storage.defaultDir, CONSOLE_REPO],
    roots: () => [newProjectsDir()],
  })
  const webUpgrades: IncomingMessage[] = []
  const createServer = () =>
    createConsoleServer({
      db,
      app: createApp({
        embedCodes,
        files: { projects, seen: fileSeen, hub: filesHub },
        items: projectItems,
        db,
        projects,
        host,
        connections,
        conversations,
        media,
        settings,
        creator,
        home,
        registry,
        storage,
        deletion,
        localService: options.localService ?? null,
        reachability: () =>
          reachability({
            local: 'http://127.0.0.1:9010',
            tailnet: tailnet.state,
            tailscaleAllowed: false,
            tailscaleFound: false,
            lan: { kind: 'off' },
            direct: { lan: [], tailnet: [] },
          }),
      }),
      host,
      connections,
      eventSockets,
      agentTools,
      activity: options.activity ?? null,
      maintenance: options.maintenance ?? null,
      hostProjects: () => projects.list(),
      reserveEngineChange: (projectId, commit) => conversations.reserveEngineChange(projectId, commit),
      hostCreated,
      hostThreads,
      hostItemsChanged: (projectId, pluginId) => {
        projectItems.itemsChanged(projectId)
        void itemUses.changed(pluginId)
      },
      hostItemUses: (request) => itemUses.of(request),
      hostHandOff: options.hostHandOff,
      pages: renderGatePages(),
      web: {
        handle: (_req, res) => {
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
          res.end('<!doctype html><title>界面</title>')
        },
        upgrade: (req, socket) => {
          webUpgrades.push(req)
          socket.end('HTTP/1.1 418 Teapot\r\nContent-Length: 0\r\n\r\n')
        },
      },
    })
  const server = createServer()
  origin = await listen(server)
  return {
    origin,
    db,
    root: rootDir.dir,
    projects,
    host,
    hub,
    connections,
    eventSockets,
    conversations,
    worktrees,
    agentTools,
    media,
    settings,
    secrets,
    providerConfigs,
    registry,
    tailnet,
    creator,
    storage,
    dataDir: data.dir,
    embedCodes,
    webUpgrades,
    restartServer: async () => {
      const again = createServer()
      return { origin: await listen(again), close: () => closeServer(again) }
    },
    close: async () => {
      storage.decide(false)
      await storage.whenIdle()
      eventSockets.close()
      filesHub.close()
      await conversations.shutdown()
      await host.stopAll()
      await closeServer(server)
      db.close()
      data.remove()
      rootDir.remove()
    },
  }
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
    return defaultSessionConfig('claude', {})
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
