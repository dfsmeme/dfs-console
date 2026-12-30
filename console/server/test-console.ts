import type { IncomingMessage } from 'node:http'
import { join } from 'node:path'
import { CONSOLE_SETTINGS, type ConsoleEvent } from '../shared/api.ts'
import { LatestVersions } from './agents/maintenance.ts'
import { ProviderRegistry } from './agents/registry.ts'
import type { AgentProvider } from './agents/types.ts'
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
import { AgentTools } from './plugins/agent-tools.ts'
import { wireCards } from './plugins/cards.ts'
import { wireCreatedNotices } from './plugins/created.ts'
import { PluginHost, type PluginHostOptions } from './plugins/host.ts'
import type { HostApiDeps } from './plugins/host-api.ts'
import type { LoadedPlugin } from './plugins/manifests.ts'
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
import { CONSOLE_REPO, closeServer, listen, tempDir } from './testing.ts'
import { materializeSkills, readAgentSources } from './threads/agent-instructions.ts'
import { Conversations } from './threads/conversations.ts'
import { panelWindows } from './threads/link-instructions.ts'
import { removedSkills } from './threads/removed-skills.ts'
import { Worktrees } from './worktrees.ts'

export interface TestConsoleOptions {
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

export async function startTestConsole(options: TestConsoleOptions = {}): Promise<TestConsole> {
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
        changePort: (port, expected) => tailnet.changePort(port, expected),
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
        void itemUses.changed(pluginId, projectId)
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
