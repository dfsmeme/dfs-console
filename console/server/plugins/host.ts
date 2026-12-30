import type { ChildProcess } from 'node:child_process'
import { timingSafeEqual } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import type { Duplex } from 'node:stream'
import {
  ambientLanguage,
  copyOf,
  fillCommand,
  type HostEvent,
  LANGUAGE_ENV,
  localized,
  PLUGIN_CACHE_DIR_ENV,
  PLUGIN_DATA_DIR_ENV,
  PLUGIN_HOST_URL_ENV,
  PLUGIN_REMOTE_RENDERS_ENV,
  PLUGIN_SETTINGS_ENV,
  PLUGIN_STORAGE_ENV,
  PLUGIN_TOKEN_ENV,
  PLUGIN_TOKEN_HEADER,
  PLUGIN_WORK_KINDS,
  type PluginSettingValues,
  type PluginStorage,
  PluginStorageTask,
  type PluginWorkKind,
  PROJECT_DELETE_ONLY_ENV,
  parsePluginWork,
  pluginBase,
  REMOTE_REF_PREFIX,
  resolvePluginSettings,
  windowKinds,
  withDetail,
} from '@dfs/contracts'
import { PLUGIN_DEV_ENV } from '@dfs/contracts/plugin-page'
import { killChildTree, pathOf, spawnCommand, withPath } from '@dfs/contracts/process'
import type { PluginStatus } from '../../shared/api.ts'
import { devModeFrom } from '../config.ts'
import { pluginHostCopy } from '../copy/plugins/host.ts'
import { randomToken, sha256 } from '../hash.ts'
import { type NodeRuntime, runtimeCommand } from '../node-runtime.ts'
import type { LoadedPlugin } from './manifests.ts'
import { freePort, waitForHealth } from './ports.ts'

const LAUNCH_FAILED = (): string => copyOf(pluginHostCopy).startFailedRestart
const REMOTE_RENDERS_OFF = (): string => copyOf(pluginHostCopy).remoteRendersOff

export const IDLE_STOP_MS = 30 * 60 * 1000
export const SETTINGS_PUSH_TIMEOUT_MS = 5000
export const STORAGE_PUSH_TIMEOUT_MS = 30_000
export const EVENT_PUSH_TIMEOUT_MS = 5000
const PLUGIN_ENV_PREFIX = 'DFS_PLUGIN_'
const LOG_LINES = 200
const STATUS_LOG_LINES = 30
const ANSI_PATTERN = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[ -/]*[@-~]`, 'g')

export interface PluginTarget {
  port: number
  token: string
}

export interface PluginHostOptions {
  beforeStart?: (plugin: LoadedPlugin) => Promise<NodeJS.ProcessEnv | undefined>
  afterStart?: (plugin: LoadedPlugin) => void
  plugins: LoadedPlugin[]
  resolveRepoDir: (projectId: string) => string
  cacheDir?: string
  dataDir?: string
  hostUrl?: string | (() => string)
  settingValues?: (plugin: LoadedPlugin) => PluginSettingValues
  storage?: (plugin: LoadedPlugin) => PluginStorage | null
  storageProblem?: () => string | null
  settingsTimeoutMs?: number
  storageTimeoutMs?: number
  idleMs?: number
  startTimeoutMs?: number
  healthIntervalMs?: number
  stopGraceMs?: number
  now?: () => number
  nodeRuntime?: NodeRuntime
  remoteRenders?: (projectId: string) => string | null
}

export interface StorageDeliveryFailure {
  pluginId: string
  projectId: string | null
  name: string
  reason: string
  timedOut: boolean
}

export interface PluginStorageTasks {
  name: string
  tasks: PluginStorageTask[]
}

export interface PluginCaller {
  pluginId: string
  projectId: string | null
}

type Reason = () => string

interface Instance {
  projectId: string | null
  plugin: LoadedPlugin
  state: PluginStatus['state']
  reason: Reason | null
  logs: string[]
  port: number | null
  token: string
  child: ChildProcess | null
  exited: Promise<void> | null
  stopping: boolean
  launchId: number
  lastActivity: number
  sockets: Set<Duplex>
  starting: Promise<void> | null
  launchedSettings: PluginSettingValues
  deliveredSettings: string
  delivering: Promise<void> | null
  redeliver: boolean
  deliveredStorage: string
  halting: Promise<void> | null
  deleteOnlyDir: string | null
}

export type DeleteOnlyLaunch =
  | { ok: true; target: PluginTarget; stop: () => Promise<void> }
  | { ok: false; reason: string }

export function describeExit(code: number | null) {
  if (code === 0) return copyOf(pluginHostCopy).unexpectedExit
  if (code !== null) return copyOf(pluginHostCopy).errorExit
  return copyOf(pluginHostCopy).killed
}

export function exitLogLine(code: number | null, signal: NodeJS.Signals | null) {
  return code !== null ? copyOf(pluginHostCopy).exitCode(code) : copyOf(pluginHostCopy).exitSignal(signal)
}

const TWELVE_HOUR_TIME = /^(\d{1,2}):(\d{2}):(\d{2})\s?([ap])\.?m\.?(?=\s|$)/i

export function cleanLogLine(line: string) {
  return line
    .replace(ANSI_PATTERN, '')
    .trimEnd()
    .replace(TWELVE_HOUR_TIME, (_, hours: string, minutes: string, seconds: string, half: string) => {
      const hour = (Number(hours) % 12) + (half.toLowerCase() === 'p' ? 12 : 0)
      return `${String(hour).padStart(2, '0')}:${minutes}:${seconds}`
    })
}

export interface PluginDirs {
  cacheDir?: string
  dataDir?: string
  hostUrl?: string
}

export function pluginEnv(
  plugin: LoadedPlugin,
  token: string,
  dirs: PluginDirs,
  settings: PluginSettingValues,
  parent: NodeJS.ProcessEnv = process.env,
  storage: PluginStorage | null = null,
  deleteOnly = false,
) {
  const env: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(parent)) {
    if (key === 'PORT' || key.startsWith('DFS_CONSOLE_') || key.startsWith(PLUGIN_ENV_PREFIX)) continue
    env[key] = value
  }
  if (devModeFrom(parent)) env[PLUGIN_DEV_ENV] = '1'
  env[PLUGIN_TOKEN_ENV] = token
  if (dirs.cacheDir) env[PLUGIN_CACHE_DIR_ENV] = join(dirs.cacheDir, plugin.manifest.id)
  if (dirs.dataDir) env[PLUGIN_DATA_DIR_ENV] = join(dirs.dataDir, plugin.manifest.id)
  if (dirs.hostUrl) env[PLUGIN_HOST_URL_ENV] = dirs.hostUrl
  if (plugin.manifest.settings.length) env[PLUGIN_SETTINGS_ENV] = JSON.stringify(settings)
  if (plugin.manifest.storage && storage) env[PLUGIN_STORAGE_ENV] = JSON.stringify(storage)
  if (deleteOnly) env[PROJECT_DELETE_ONLY_ENV] = '1'
  return withPath(env, [join(plugin.dir, 'node_modules', '.bin'), pathOf(parent)].filter(Boolean).join(delimiter))
}

function remoteRendersDir(cacheDir: string | undefined, projectId: string) {
  const dir = join(cacheDir ?? tmpdir(), 'remote-renders', sha256(projectId).slice(0, 24))
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  return dir
}

function killGroup(child: ChildProcess, signal: NodeJS.Signals) {
  killChildTree(child, signal)
}

function isActive(instance: Instance) {
  return instance.state === 'running' || instance.state === 'starting'
}

function defaultSettingValues(plugin: LoadedPlugin) {
  return resolvePluginSettings(plugin.manifest.settings, null)
}

function noStorage() {
  return null
}

function tokenMatches(given: string, expected: string) {
  return timingSafeEqual(Buffer.from(sha256(given), 'hex'), Buffer.from(sha256(expected), 'hex'))
}

export function isGlobal(plugin: LoadedPlugin) {
  return plugin.manifest.scope === 'global'
}

function restartNames(plugin: LoadedPlugin) {
  return plugin.manifest.settings
    .filter((declaration) => declaration.applies === 'restart')
    .map((declaration) => declaration.name)
}

export class PluginHost {
  readonly #plugins: Map<string, LoadedPlugin>
  readonly #instances = new Map<string, Instance>()
  readonly #listeners = new Set<(status: PluginStatus) => void>()
  readonly #options: Required<
    Omit<PluginHostOptions, 'plugins' | 'cacheDir' | 'dataDir' | 'hostUrl' | 'remoteRenders'>
  > &
    Pick<PluginHostOptions, 'cacheDir' | 'dataDir' | 'hostUrl' | 'remoteRenders'>
  #sweeper: NodeJS.Timeout | null = null

  constructor(options: PluginHostOptions) {
    this.#plugins = new Map(options.plugins.map((plugin) => [plugin.manifest.id, plugin]))
    this.#options = {
      beforeStart: options.beforeStart ?? (async () => {}),
      afterStart: options.afterStart ?? (() => {}),
      resolveRepoDir: options.resolveRepoDir,
      cacheDir: options.cacheDir,
      dataDir: options.dataDir,
      hostUrl: options.hostUrl,
      remoteRenders: options.remoteRenders,
      settingValues: options.settingValues ?? defaultSettingValues,
      storage: options.storage ?? noStorage,
      storageProblem: options.storageProblem ?? (() => null),
      settingsTimeoutMs: options.settingsTimeoutMs ?? SETTINGS_PUSH_TIMEOUT_MS,
      storageTimeoutMs: options.storageTimeoutMs ?? STORAGE_PUSH_TIMEOUT_MS,
      idleMs: options.idleMs ?? IDLE_STOP_MS,
      startTimeoutMs: options.startTimeoutMs ?? 60_000,
      healthIntervalMs: options.healthIntervalMs ?? 100,
      stopGraceMs: options.stopGraceMs ?? 3000,
      now: options.now ?? Date.now,
      nodeRuntime: options.nodeRuntime ?? { command: process.execPath, env: {} },
    }
  }

  get plugins() {
    return [...this.#plugins.values()]
  }

  #hostUrl() {
    const { hostUrl } = this.#options
    return typeof hostUrl === 'function' ? hostUrl() : hostUrl
  }

  get projectPlugins() {
    return this.plugins.filter((plugin) => !isGlobal(plugin))
  }

  get globalPlugins() {
    return this.plugins.filter(isGlobal)
  }

  startIdleSweeper(intervalMs = 60_000) {
    this.#sweeper ??= setInterval(() => void this.sweepIdle(), intervalMs)
    this.#sweeper.unref()
  }

  onChange(listener: (status: PluginStatus) => void) {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  #key(projectId: string | null, pluginId: string) {
    return `${projectId ?? '*'}/${pluginId}`
  }

  #remoteMachine(projectId: string | null, plugin: LoadedPlugin) {
    if (!projectId?.startsWith(REMOTE_REF_PREFIX)) return undefined
    if (!plugin.manifest.remoteRenders) return null
    return this.#options.remoteRenders?.(projectId) ?? null
  }

  #instance(projectId: string | null, pluginId: string) {
    const plugin = this.#plugins.get(pluginId)
    if (!plugin) return undefined
    if (isGlobal(plugin) !== (projectId === null)) return undefined
    if (this.#remoteMachine(projectId, plugin) === null) return undefined
    const key = this.#key(projectId, pluginId)
    let instance = this.#instances.get(key)
    if (!instance) {
      instance = this.#newInstance(projectId, plugin, null)
      this.#instances.set(key, instance)
    }
    return instance
  }

  #newInstance(projectId: string | null, plugin: LoadedPlugin, deleteOnlyDir: string | null): Instance {
    return {
      projectId,
      plugin,
      state: 'stopped',
      reason: null,
      logs: [],
      port: null,
      token: randomToken(32),
      child: null,
      exited: null,
      stopping: false,
      launchId: 0,
      lastActivity: this.#options.now(),
      sockets: new Set(),
      starting: null,
      launchedSettings: {},
      deliveredSettings: '{}',
      delivering: null,
      redeliver: false,
      deliveredStorage: 'null',
      halting: null,
      deleteOnlyDir,
    }
  }

  async launchDeleteOnly(projectId: string, pluginId: string, repoDir: string): Promise<DeleteOnlyLaunch> {
    const plugin = this.#plugins.get(pluginId)
    if (!plugin || isGlobal(plugin)) return { ok: false, reason: copyOf(pluginHostCopy).notProjectPlugin }
    const instance = this.#newInstance(projectId, plugin, repoDir)
    await this.#start(instance)
    const stop = () => this.#stop(instance, null)
    if (instance.state !== 'running' || instance.port === null) {
      const reason = instance.reason?.() ?? copyOf(pluginHostCopy).notStarted
      await stop()
      return { ok: false, reason }
    }
    return { ok: true, target: { port: instance.port, token: instance.token }, stop }
  }

  #status(instance: Instance): PluginStatus {
    const base = pluginBase(instance.projectId, instance.plugin.manifest.id)
    return {
      projectId: instance.projectId,
      pluginId: instance.plugin.manifest.id,
      name: instance.plugin.manifest.name,
      description: instance.plugin.manifest.description ?? null,
      icon: instance.plugin.manifest.icon ?? null,
      scope: instance.plugin.manifest.scope,
      sidebar: instance.plugin.manifest.sidebar ?? null,
      workspace: instance.plugin.manifest.workspace,
      panel: instance.plugin.manifest.panel,
      state: instance.state,
      base,
      viewUrl: base + instance.plugin.manifest.view,
      windows: windowKinds(instance.plugin.manifest).map((window) => ({
        id: window.id,
        name: window.name,
        icon: window.icon,
        viewUrl: base + window.view,
        key: window.key,
        newTab: window.newTab,
        files: window.files ? { extensions: window.files.extensions, dirs: window.files.dirs ?? null } : null,
      })),
      fileActions: instance.plugin.manifest.fileActions?.actions,
      reason: instance.reason?.() ?? null,
      logTail: instance.state === 'failed' ? instance.logs.slice(-STATUS_LOG_LINES) : [],
    }
  }

  #set(instance: Instance, state: PluginStatus['state'], reason: Reason | null) {
    instance.state = state
    instance.reason = reason
    if (instance.deleteOnlyDir === null) this.#publish(instance)
  }

  relabel() {
    for (const instance of this.#instances.values()) if (instance.reason) this.#publish(instance)
  }

  #publish(instance: Instance) {
    const status = this.#status(instance)
    for (const listener of this.#listeners) listener(status)
  }

  status(projectId: string | null, pluginId: string) {
    const instance = this.#instance(projectId, pluginId)
    return instance ? this.#status(instance) : undefined
  }

  list(projectId: string) {
    return this.projectPlugins.flatMap((plugin) => {
      const status = this.status(projectId, plugin.manifest.id)
      return status ? [status] : []
    })
  }

  async stopRemoteRenders() {
    await Promise.all(
      [...this.#instances.values()]
        .filter((instance) => isActive(instance) && this.#remoteMachine(instance.projectId, instance.plugin) === null)
        .map((instance) => this.#stop(instance, REMOTE_RENDERS_OFF)),
    )
  }

  routable(projectId: string | null, pluginId: string) {
    const plugin = this.#plugins.get(pluginId)
    return (
      plugin !== undefined &&
      isGlobal(plugin) === (projectId === null) &&
      this.#remoteMachine(projectId, plugin) !== null
    )
  }

  canOpenLocalProject(projectId: string) {
    try {
      this.#options.resolveRepoDir(projectId)
      return true
    } catch {
      return false
    }
  }

  listGlobal() {
    return this.globalPlugins.flatMap((plugin) => {
      const status = this.status(null, plugin.manifest.id)
      return status ? [status] : []
    })
  }

  #log(instance: Instance, line: string) {
    const clean = cleanLogLine(line)
    if (!clean.trim()) return
    instance.logs.push(clean)
    if (instance.logs.length > LOG_LINES) instance.logs.splice(0, instance.logs.length - LOG_LINES)
  }

  #collectLines(instance: Instance, stream: NodeJS.ReadableStream | null) {
    let partial = ''
    const push = (line: string) => this.#log(instance, line)
    stream?.on('data', (chunk: Buffer) => {
      const lines = (partial + chunk.toString('utf8')).split(/\r?\n/)
      partial = lines.pop() ?? ''
      for (const line of lines) push(line)
    })
    stream?.on('end', () => push(partial))
  }

  ensureStarted(projectId: string | null, pluginId: string) {
    const instance = this.#instance(projectId, pluginId)
    if (!instance) return Promise.resolve(undefined)
    if (instance.state === 'running') return Promise.resolve(this.#status(instance))
    instance.starting ??= this.#start(instance).finally(() => {
      instance.starting = null
    })
    return instance.starting.then(() => this.#status(instance))
  }

  async restart(projectId: string | null, pluginId: string) {
    if (!this.#instance(projectId, pluginId)) return undefined
    await this.stop(projectId, pluginId)
    return this.ensureStarted(projectId, pluginId)
  }

  async #start(instance: Instance) {
    try {
      await this.#launch(instance)
    } catch (error) {
      await this.#stop(instance, () => withDetail(LAUNCH_FAILED(), (error as Error).message))
    }
  }

  async #launch(instance: Instance) {
    const { manifest } = instance.plugin
    const launchId = ++instance.launchId
    const cancelled = () => instance.launchId !== launchId
    instance.logs = []
    instance.stopping = false
    instance.token = randomToken(32)
    const settings = this.#options.settingValues(instance.plugin)
    instance.launchedSettings = settings
    instance.deliveredSettings = JSON.stringify(settings)
    const storageProblem = manifest.storage ? this.#options.storageProblem() : null
    if (storageProblem) {
      this.#set(instance, 'failed', () => this.#options.storageProblem() ?? storageProblem)
      return
    }
    const storage = manifest.storage ? this.#options.storage(instance.plugin) : null
    instance.deliveredStorage = JSON.stringify(storage)
    this.#set(instance, 'starting', null)
    let repoDir: string | undefined
    let checked: NodeJS.ProcessEnv | undefined
    const remoteMachine = this.#remoteMachine(instance.projectId, instance.plugin)
    if (remoteMachine === null) {
      this.#set(instance, 'failed', REMOTE_RENDERS_OFF)
      return
    }
    try {
      checked = await this.#options.beforeStart(instance.plugin)
      if (cancelled()) return
      if (instance.deleteOnlyDir !== null) repoDir = instance.deleteOnlyDir
      else if (remoteMachine !== undefined)
        repoDir = remoteRendersDir(this.#options.cacheDir, instance.projectId as string)
      else if (instance.projectId !== null) repoDir = this.#options.resolveRepoDir(instance.projectId)
    } catch (error) {
      this.#set(instance, 'failed', () => (error as Error).message)
      return
    }
    const port = await freePort()
    if (cancelled()) return instance.halting ?? undefined
    const base = pluginBase(instance.projectId, manifest.id)
    const [filled, ...args] = fillCommand(manifest.command, { repoDir, port: String(port), base })
    const runtime = runtimeCommand(filled, this.#options.nodeRuntime)
    const command = runtime.command
    let exitReason: Reason | undefined
    let spawnError: Reason | undefined
    let child: ChildProcess
    try {
      child = spawnCommand(command, args, {
        cwd: instance.plugin.dir,
        env: {
          ...pluginEnv(
            instance.plugin,
            instance.token,
            { cacheDir: this.#options.cacheDir, dataDir: this.#options.dataDir, hostUrl: this.#hostUrl() },
            settings,
            process.env,
            storage,
            instance.deleteOnlyDir !== null,
          ),
          ...checked,
          [LANGUAGE_ENV]: ambientLanguage(),
          ...(remoteMachine ? { [PLUGIN_REMOTE_RENDERS_ENV]: remoteMachine } : {}),
          ...runtime.env,
        },
        group: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (error) {
      this.#set(instance, 'failed', () => withDetail(LAUNCH_FAILED(), (error as Error).message))
      return
    }
    instance.child = child
    instance.port = port
    this.#collectLines(instance, child.stdout)
    this.#collectLines(instance, child.stderr)
    instance.exited = new Promise((resolve) => {
      child.once('error', (error: NodeJS.ErrnoException) => {
        spawnError =
          error.code === 'ENOENT'
            ? () => copyOf(pluginHostCopy).noCommand(command)
            : () => withDetail(LAUNCH_FAILED(), error.message)
        exitReason = spawnError
        resolve()
      })
      child.once('exit', (code, signal) => {
        this.#log(instance, exitLogLine(code, signal))
        exitReason ??= () => describeExit(code)
        killGroup(child, 'SIGTERM')
        resolve()
      })
    })
    void instance.exited.then(() => this.#onExit(instance, child, exitReason ?? (() => '')))
    const health = await waitForHealth({
      url: `http://127.0.0.1:${port}${base}${manifest.health}`,
      headers: { [PLUGIN_TOKEN_HEADER]: instance.token },
      timeoutMs: this.#options.startTimeoutMs,
      intervalMs: this.#options.healthIntervalMs,
      aborted: () =>
        cancelled() || instance.child !== child ? (exitReason ?? (() => copyOf(pluginHostCopy).stopped)) : undefined,
    })
    if (cancelled()) return instance.halting ?? undefined
    if (instance.child !== child) {
      this.#set(
        instance,
        'failed',
        spawnError ?? (() => copyOf(pluginHostCopy).startExit(localized(manifest.name), exitReason?.())),
      )
      return
    }
    if (!health.ok) {
      await this.#stop(instance, () => copyOf(pluginHostCopy).startFailed(health.reason()))
      return
    }
    instance.lastActivity = this.#options.now()
    try {
      this.#options.afterStart(instance.plugin)
    } catch (error) {
      await this.#stop(instance, () => (error as Error).message)
      return
    }
    this.#set(instance, 'running', null)
    this.#deliver(instance)
    void this.#pushStorage(instance, this.#options.storageTimeoutMs)
  }

  async #pushStorage(instance: Instance, timeoutMs: number): Promise<StorageDeliveryFailure | null> {
    const { manifest } = instance.plugin
    if (!manifest.storage || instance.state !== 'running' || instance.port === null) return null
    if (this.#options.storageProblem()) return null
    const body = JSON.stringify(this.#options.storage(instance.plugin))
    if (body === instance.deliveredStorage) return null
    const { launchId } = instance
    const url = `http://127.0.0.1:${instance.port}${pluginBase(instance.projectId, manifest.id)}${manifest.storage.path}`
    try {
      const res = await fetch(url, {
        method: 'PUT',
        headers: { [PLUGIN_TOKEN_HEADER]: instance.token, 'content-type': 'application/json' },
        body,
        signal: AbortSignal.timeout(timeoutMs),
      })
      const text = await res.text().catch(() => '')
      if (!res.ok) throw new Error(text.trim() || copyOf(pluginHostCopy).returned(res.status))
      if (instance.launchId === launchId) instance.deliveredStorage = body
      return null
    } catch (error) {
      if (instance.launchId !== launchId || instance.state !== 'running') return null
      instance.deliveredStorage = ''
      const timedOut = (error as Error).name === 'TimeoutError'
      const reason = timedOut ? copyOf(pluginHostCopy).noResponse : (error as Error).message
      this.#log(instance, copyOf(pluginHostCopy).storageNotSent(reason))
      return { pluginId: manifest.id, projectId: instance.projectId, name: localized(manifest.name), reason, timedOut }
    }
  }

  #storageInstances() {
    return [...this.#instances.values()].filter((instance) => instance.plugin.manifest.storage && isActive(instance))
  }

  async syncStorage(timeoutMs = this.#options.storageTimeoutMs): Promise<StorageDeliveryFailure[]> {
    const results = await Promise.all(
      this.#storageInstances().map(async (instance) => {
        if (instance.starting) await instance.starting
        return this.#pushStorage(instance, timeoutMs)
      }),
    )
    return results.filter((failure): failure is StorageDeliveryFailure => failure !== null)
  }

  async storageTasks(): Promise<PluginStorageTasks[]> {
    const results = await Promise.all(
      this.#storageInstances().map(async (instance): Promise<PluginStorageTasks | null> => {
        const { manifest } = instance.plugin
        if (!manifest.storage || instance.state !== 'running' || instance.port === null) return null
        const url = `http://127.0.0.1:${instance.port}${pluginBase(instance.projectId, manifest.id)}${manifest.storage.path}`
        try {
          const res = await fetch(url, {
            headers: { [PLUGIN_TOKEN_HEADER]: instance.token },
            signal: AbortSignal.timeout(5_000),
          })
          const body = (await res.json()) as { tasks?: unknown }
          const tasks = PluginStorageTask.array().safeParse(body.tasks ?? [])
          return { name: localized(manifest.name), tasks: tasks.success ? tasks.data : [] }
        } catch {
          return null
        }
      }),
    )
    return results.filter((entry): entry is PluginStorageTasks => entry !== null)
  }

  async work(timeoutMs = 5_000): Promise<{ kinds: PluginWorkKind[]; unanswered: number }> {
    const running = [...this.#instances.values()].filter(
      (instance) => instance.plugin.manifest.work && instance.state === 'running' && instance.port !== null,
    )
    const answers = await Promise.all(
      running.map(async (instance) => {
        const { manifest } = instance.plugin
        const url = `http://127.0.0.1:${instance.port}${pluginBase(instance.projectId, manifest.id)}${manifest.work}`
        try {
          const res = await fetch(url, {
            headers: { [PLUGIN_TOKEN_HEADER]: instance.token },
            signal: AbortSignal.timeout(timeoutMs),
          })
          return res.ok ? parsePluginWork(await res.json()) : null
        } catch {
          return null
        }
      }),
    )
    const kinds = new Set<PluginWorkKind>()
    let unanswered = 0
    for (const answer of answers) {
      if (!answer) unanswered++
      else for (const kind of answer.kinds) kinds.add(kind)
    }
    return { kinds: PLUGIN_WORK_KINDS.filter((kind) => kinds.has(kind)), unanswered }
  }

  restartStorageUsers() {
    for (const instance of this.#instances.values()) {
      if (instance.plugin.manifest.storage && instance.state === 'failed') {
        void this.restart(instance.projectId, instance.plugin.manifest.id)
      }
    }
  }

  runningProjects(pluginId: string) {
    return [...this.#instances.values()].flatMap((instance) =>
      instance.plugin.manifest.id === pluginId && instance.state === 'running' && instance.projectId !== null
        ? [instance.projectId]
        : [],
    )
  }

  async notify(event: HostEvent, wants: (pluginId: string, projectId: string | null) => boolean = () => true) {
    const instances = [...this.#instances.values()].filter(
      (instance) =>
        instance.plugin.manifest.events &&
        wants(instance.plugin.manifest.id, instance.projectId) &&
        instance.state === 'running' &&
        instance.port !== null,
    )
    await Promise.all(
      instances.map(async (instance) => {
        const { manifest } = instance.plugin
        const url = `http://127.0.0.1:${instance.port}${pluginBase(instance.projectId, manifest.id)}${manifest.events?.path}`
        try {
          const res = await fetch(url, {
            method: 'POST',
            headers: { [PLUGIN_TOKEN_HEADER]: instance.token, 'content-type': 'application/json' },
            body: JSON.stringify(event),
            signal: AbortSignal.timeout(EVENT_PUSH_TIMEOUT_MS),
          })
          await res.body?.cancel()
          if (!res.ok) throw new Error(copyOf(pluginHostCopy).returned(res.status))
        } catch (error) {
          const reason =
            (error as Error).name === 'TimeoutError' ? copyOf(pluginHostCopy).timeout : (error as Error).message
          this.#log(instance, copyOf(pluginHostCopy).eventNotSent(event.type, reason))
        }
      }),
    )
  }

  callerOf(token: string | undefined | null): PluginCaller | undefined {
    if (!token) return undefined
    for (const instance of this.#instances.values()) {
      if (isActive(instance) && tokenMatches(token, instance.token)) {
        return { pluginId: instance.plugin.manifest.id, projectId: instance.projectId }
      }
    }
    return undefined
  }

  #effectiveSettings(instance: Instance) {
    const current = this.#options.settingValues(instance.plugin)
    const values: PluginSettingValues = {}
    for (const declaration of instance.plugin.manifest.settings) {
      const { name } = declaration
      const keepLaunched = declaration.applies === 'restart' && Object.hasOwn(instance.launchedSettings, name)
      values[name] = keepLaunched ? instance.launchedSettings[name] : current[name]
    }
    return values
  }

  #deliver(instance: Instance) {
    const { settingsPath, settings } = instance.plugin.manifest
    if (!settingsPath || settings.length === 0) return
    if (instance.delivering) {
      instance.redeliver = true
      return
    }
    instance.delivering = this.#sendSettings(instance, settingsPath).finally(() => {
      instance.delivering = null
      if (!instance.redeliver) return
      instance.redeliver = false
      this.#deliver(instance)
    })
  }

  async #sendSettings(instance: Instance, settingsPath: string) {
    if (instance.state !== 'running' || instance.port === null) return
    const body = JSON.stringify(this.#effectiveSettings(instance))
    if (body === instance.deliveredSettings) return
    const { launchId } = instance
    const url = `http://127.0.0.1:${instance.port}${pluginBase(instance.projectId, instance.plugin.manifest.id)}${settingsPath}`
    try {
      const res = await fetch(url, {
        method: 'PUT',
        headers: { [PLUGIN_TOKEN_HEADER]: instance.token, 'content-type': 'application/json' },
        body,
        signal: AbortSignal.timeout(this.#options.settingsTimeoutMs),
      })
      await res.body?.cancel()
      if (!res.ok) throw new Error(copyOf(pluginHostCopy).returned(res.status))
      if (instance.launchId === launchId) instance.deliveredSettings = body
    } catch (error) {
      if (instance.launchId !== launchId) return
      const reason =
        (error as Error).name === 'TimeoutError' ? copyOf(pluginHostCopy).timeout : (error as Error).message
      this.#log(instance, copyOf(pluginHostCopy).settingsNotSent(reason))
      console.warn(`Settings didn't reach plugin ${instance.plugin.manifest.id} (${instance.projectId}): ${reason}`)
    }
  }

  applySettings(pluginId: string) {
    for (const instance of this.#instances.values()) {
      if (instance.plugin.manifest.id === pluginId && instance.state === 'running') this.#deliver(instance)
    }
  }

  #outdated(instance: Instance, names: readonly string[]) {
    if (!isActive(instance) || names.length === 0) return false
    const current = this.#options.settingValues(instance.plugin)
    return names.some(
      (name) => Object.hasOwn(instance.launchedSettings, name) && instance.launchedSettings[name] !== current[name],
    )
  }

  pendingRestarts(pluginId: string, name: string) {
    let count = 0
    for (const instance of this.#instances.values()) {
      if (instance.plugin.manifest.id === pluginId && this.#outdated(instance, [name])) count++
    }
    return count
  }

  restartOutdated(pluginId: string) {
    const outdated = [...this.#instances.values()].filter(
      (instance) => instance.plugin.manifest.id === pluginId && this.#outdated(instance, restartNames(instance.plugin)),
    )
    for (const instance of outdated) void this.restart(instance.projectId, pluginId)
    return outdated.length
  }

  #onExit(instance: Instance, child: ChildProcess, reason: Reason) {
    if (instance.child !== child) return
    instance.child = null
    instance.port = null
    instance.exited = null
    for (const socket of instance.sockets) socket.destroy()
    if (instance.stopping) return
    if (instance.state === 'running')
      this.#set(instance, 'failed', () =>
        copyOf(pluginHostCopy).exited(localized(instance.plugin.manifest.name), reason()),
      )
  }

  async #stop(instance: Instance, failure: Reason | null) {
    const run = this.#halt(instance, failure)
    instance.halting = run
    try {
      await run
    } finally {
      if (instance.halting === run) instance.halting = null
    }
  }

  async #halt(instance: Instance, failure: Reason | null) {
    instance.launchId++
    const { child, exited } = instance
    if (child && exited) {
      instance.stopping = true
      killGroup(child, 'SIGTERM')
      const graceful = await Promise.race([
        exited.then(() => true),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(false), this.#options.stopGraceMs)),
      ])
      killGroup(child, 'SIGKILL')
      if (!graceful) await exited
    }
    instance.child = null
    instance.port = null
    instance.exited = null
    for (const socket of instance.sockets) socket.destroy()
    if (failure) this.#set(instance, 'failed', failure)
    else if (instance.state !== 'stopped') this.#set(instance, 'stopped', null)
  }

  async stop(projectId: string | null, pluginId: string) {
    const instance = this.#instances.get(this.#key(projectId, pluginId))
    if (!instance) return
    await this.#stop(instance, null)
    if (instance.starting) await instance.starting
  }

  activeProjects() {
    const ids = new Set<string>()
    for (const instance of this.#instances.values()) {
      if (isActive(instance) && instance.projectId !== null) ids.add(instance.projectId)
    }
    return [...ids]
  }

  async stopProject(projectId: string, reason: string) {
    const instances = [...this.#instances.values()].filter(
      (instance) => instance.projectId === projectId && isActive(instance),
    )
    await Promise.all(
      instances.map(async (instance) => {
        await this.#stop(instance, () => reason)
        if (instance.starting) await instance.starting
      }),
    )
  }

  async stopAll() {
    if (this.#sweeper) clearInterval(this.#sweeper)
    this.#sweeper = null
    await Promise.all(
      [...this.#instances.values()].map((instance) => this.stop(instance.projectId, instance.plugin.manifest.id)),
    )
  }

  acquire(projectId: string | null, pluginId: string): PluginTarget | undefined {
    const instance = this.#instances.get(this.#key(projectId, pluginId))
    if (instance?.state !== 'running' || instance.port === null) return undefined
    instance.lastActivity = this.#options.now()
    return { port: instance.port, token: instance.token }
  }

  sandboxPrefix(projectId: string | null, pluginId: string) {
    if (!this.routable(projectId, pluginId)) return null
    const sandbox = this.#plugins.get(pluginId)?.manifest.sandbox
    return sandbox ? pluginBase(projectId, pluginId) + sandbox.path : null
  }

  sandboxTarget(projectId: string | null, pluginId: string): PluginTarget | undefined {
    const instance = this.#instances.get(this.#key(projectId, pluginId))
    if (instance?.state !== 'running' || instance.port === null) return undefined
    return { port: instance.port, token: instance.token }
  }

  trackSocket(projectId: string | null, pluginId: string, socket: Duplex) {
    const instance = this.#instances.get(this.#key(projectId, pluginId))
    if (!instance) return
    instance.sockets.add(socket)
    socket.once('close', () => {
      instance.sockets.delete(socket)
      instance.lastActivity = this.#options.now()
    })
  }

  async sweepIdle() {
    const now = this.#options.now()
    const idle = [...this.#instances.values()].filter(
      (instance) =>
        instance.state === 'running' &&
        instance.sockets.size === 0 &&
        now - instance.lastActivity >= this.#options.idleMs,
    )
    await Promise.all(idle.map((instance) => this.#stop(instance, null)))
    return idle.length
  }
}
