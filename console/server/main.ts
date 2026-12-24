import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { MigrationProgress } from '@dfs/contracts'
import {
  acceptLanguageOf,
  ambientLanguage,
  copyOf,
  EDITOR_PLUGIN_ID,
  envLanguage,
  LANGUAGE_CHANGED_EVENT,
  localized,
  setAmbientLanguage,
  TURN_STOPPED_EVENT,
} from '@dfs/contracts'
import { markStoppedByUser, takeOnDemand } from '@dfs/contracts/codex-plugin'
import { DATABASE_EXIT_CODE, isMaintenanceBlock, SERVICE_ENV } from '@dfs/contracts/desktop'
import { desktopExecutable } from '@dfs/contracts/local-console'
import { formatPageApi } from '@dfs/contracts/page-version'
import { pathOf } from '@dfs/contracts/process'
import { filmBrowser } from '@dfs/plugin-server/render-browser'
import { ownerOf, pluginDatabases, pluginFormats } from '@dfs/updater/formats'
import { finishUpgrade, readInventory } from '@dfs/updater/upgrade'
import { CONSOLE_SETTINGS, providerSettingKey, UPDATES_SECTION } from '../shared/api.ts'
import { CONSOLE_API_VERSION } from '../shared/build.ts'
import { RELEASE_BUILD } from '../shared/edition.ts'
import { AntigravityProvider } from './agents/antigravity.ts'
import { ClaudeProvider } from './agents/claude.ts'
import { CodexProvider } from './agents/codex.ts'
import { CodexAuth } from './agents/codex-auth.ts'
import { CodexLocalLogin } from './agents/codex-local.ts'
import { CodexTestLogin } from './agents/codex-test-login.ts'
import { PiProvider } from './agents/pi.ts'
import { ProviderRegistry } from './agents/registry.ts'
import { createApp } from './app.ts'
import { Checkpoints } from './checkpoints/checkpoints.ts'
import { Climbs } from './climbs/climbs.ts'
import { PluginClimbTargets } from './climbs/targets.ts'
import { httpsOrigin, workbenchActions } from './codex-plugin/control.ts'
import { CodexTools } from './codex-plugin/tools.ts'
import { loadConfig, testCodexHomeFrom, testVideoUrlFrom } from './config.ts'
import { Connections } from './connections.ts'
import {
  consoleLanguage,
  defineConsoleSettings,
  newProjectsDirProblem,
  prepareDefaultProjectsDir,
  settleProjectsDirDefault,
  startConsoleListener,
  wireConsoleSettings,
} from './console-settings.ts'
import { type ControlAction, ControlSocket } from './control-socket.ts'
import { codexCopy } from './copy/agents/codex.ts'
import { mainCopy } from './copy/main.ts'
import { serverUpdateCopy } from './copy/server-update.ts'
import { titlesCopy } from './copy/titles.ts'
import { DataLockError, takeDataLock } from './data-dir-lock.ts'
import { DesktopChannel, takeDesktopFlag, WindowPort } from './desktop.ts'
import { developmentHost } from './dev-instance.ts'
import { developmentVersion } from './dev-version.ts'
import { EmbedCodes } from './embed.ts'
import { EventSockets } from './event-sockets.ts'
import { EventHub } from './events.ts'
import { FileSeen } from './file-seen.ts'
import { renderGatePages } from './gate-page.ts'
import { createConsoleServer } from './http-server.ts'
import { IdleCheck, rendersOutside, rendersToResume } from './idle.ts'
import { Bookmarks } from './items/bookmarks.ts'
import { ItemUses } from './items/item-uses.ts'
import { PluginItems } from './items/plugin-items.ts'
import { ProjectItems } from './items/project-items.ts'
import { ConsoleListener, directOrigins } from './listener.ts'
import { controlStop, LocalService, packageRelease } from './local-service.ts'
import { includeInstalledTools, loginPathRefresher } from './login-path.ts'
import { MediaStore } from './media.ts'
import { openWorkspace, runtimeMigrations } from './migration-start.ts'
import { NativePicker, pickerTool } from './native-picker.ts'
import { takeNodeRuntime } from './node-runtime.ts'
import { countActivity, OnDemand } from './on-demand.ts'
import { Onboarding, probeCommand } from './onboarding.ts'
import { ConsoleMcp } from './orchestrator/mcp.ts'
import { Orchestrator } from './orchestrator/orchestrator.ts'
import { issuePairingCode } from './pairing-codes.ts'
import { formatPairingLinks } from './pairing-links.ts'
import { AgentTools } from './plugins/agent-tools.ts'
import { wireCards } from './plugins/cards.ts'
import { wireCreatedNotices } from './plugins/created.ts'
import { DailyPlugins } from './plugins/daily.ts'
import { PluginGenerator } from './plugins/generate.ts'
import { PluginHost } from './plugins/host.ts'
import { loadPluginManifests } from './plugins/manifests.ts'
import { PluginProjectDelete } from './plugins/project-delete.ts'
import { definePluginSettings, pluginSettingValues, wirePluginSettings } from './plugins/settings.ts'
import { threadAudiences } from './plugins/tool-audience.ts'
import { PluginTurnUndo } from './plugins/turn-undo.ts'
import { ProjectCreator } from './project-creation.ts'
import { ProjectDeletion } from './project-deletion.ts'
import { FilesHub } from './project-watch.ts'
import { Projects, readEngineProject } from './projects.ts'
import { defineProviderSettings, ProviderConfigs, wireProviderSettings } from './provider-settings.ts'
import { addressForHost, formatReachability, reachability } from './reachability.ts'
import { releaseOf } from './release.ts'
import { AssetShipper } from './remote/asset-transfer.ts'
import { DirectTickets, directUploadOrigins, hostAssetsRelay } from './remote/assets-relay.ts'
import { CUT_VOICEOVER, RemoteBridge } from './remote/bridge.ts'
import { Delegation } from './remote/delegation.ts'
import { RemoteGrantee } from './remote/grantee.ts'
import { RemoteGrantor } from './remote/grantor.ts'
import { loadIdentity } from './remote/identity.ts'
import { hostLocalAssets } from './remote/local-assets.ts'
import { MachinesRead } from './remote/machines-read.ts'
import { tailnetCheck } from './remote/peer-address.ts'
import { hostRemoteRead, hostRendersPage, hostRpc, pluginReader } from './remote/plugin-reader.ts'
import { RemoteRendersPage } from './remote/renders-page.ts'
import type { RemoteService } from './remote/service.ts'
import { RemoteStore } from './remote/store.ts'
import { RemoteThreads } from './remote/threads.ts'
import { RemoteWrites } from './remote/writes.ts'
import { SecretStore } from './secrets.ts'
import { AutoUpdate } from './server-update/auto-update.ts'
import { healthReport } from './server-update/health.ts'
import { MaintenanceLock } from './server-update/maintenance.ts'
import { recoveryInfo, recoveryLanguage, serveRecovery } from './server-update/recovery.ts'
import { recoveryTag } from './server-update/recovery-tag.ts'
import { ServerUpdates } from './server-update/server-updates.ts'
import { serviceStartup } from './server-update/startup.ts'
import { watchOrphanSwitch } from './server-update/watch.ts'
import { desktopLoginItem } from './service/desktop-login.ts'
import { detachedRun } from './service/detached-run.ts'
import { managedLogin } from './service/managed-login.ts'
import { serviceManager } from './service/platform.ts'
import { workspacePeers } from './service/workspace-peers.ts'
import { mirrorOutputToLog, reportOpeningFailure } from './service-log.ts'
import { Settings } from './settings.ts'
import { Storage } from './storage.ts'
import { refuseTailscale, serveMarkStore, Tailnet, watchAddresses } from './tailnet.ts'
import { spawnTailscale, tailscaleExecutable, tailscaleFound } from './tailscale.ts'
import { clearSkills, materializeSkills, readAgentSources } from './threads/agent-instructions.ts'
import { AssetCards } from './threads/asset-cards.ts'
import { Conversations } from './threads/conversations.ts'
import { panelWindows } from './threads/link-instructions.ts'
import { removedSkills } from './threads/removed-skills.ts'
import { ThreadFiles } from './threads/thread-files.ts'
import { TITLE_SCHEMA } from './titles/prompt.ts'
import { ThreadTitles } from './titles/thread-titles.ts'
import { Titler } from './titles/titler.ts'
import { reportedTransfers, Transfers } from './transfers.ts'
import { defineVideoPlatformSettings, resolveVideoPlatform } from './video-platform.ts'
import { builtWeb, hasBuiltWeb, MISSING_BUILD_WARNING, viteWeb } from './web.ts'
import { Worktrees } from './worktrees.ts'

declare const __DFS_DEVELOPMENT__: boolean | undefined
const development = typeof __DFS_DEVELOPMENT__ !== 'undefined' && __DFS_DEVELOPMENT__ === true
if (development && (!process.send || !developmentVersion() || !process.env.DFS_CONSOLE_HOME || !process.env.PORT))
  throw new Error('DFS_CONSOLE_DEV_VERSION')
const config = loadConfig()
const desktopPort = takeDesktopFlag(process.env) ? new WindowPort() : null
const nodeRuntime = takeNodeRuntime(process.env)
const resident = !desktopPort && process.env[SERVICE_ENV] === '1'
const refreshLoginPath = loginPathRefresher(process.env)
if (resident || desktopPort) {
  includeInstalledTools(config.dataDir)
  mirrorOutputToLog(config.dataDir)
}
setAmbientLanguage(envLanguage(process.env))
async function openingFailure(error: unknown): Promise<never> {
  const code = error instanceof DataLockError ? error.exitCode : DATABASE_EXIT_CODE
  const message = (error as Error).message
  if (desktopPort && code === DATABASE_EXIT_CODE) reportOpeningFailure(config.dataDir, message)
  console.error(message)
  await new Promise((done) => setTimeout(done, 200))
  process.exit(code)
}
const lock = await Promise.resolve()
  .then(() => takeDataLock(config.dataDir, config.port, desktopPort ? 'desktop' : 'service'))
  .catch(openingFailure)
process.once('exit', lock.release)
const startedOnDemand = (resident || desktopPort !== null) && takeOnDemand(config.dataDir)
if (startedOnDemand) {
  await refreshLoginPath()
  includeInstalledTools(config.dataDir)
}
const packageRoot = resolve(fileURLToPath(new URL('../../../', import.meta.url)))
const { layout: serverLayout, record: openSwitch } = await Promise.resolve()
  .then(() =>
    serviceStartup(packageRoot, resident, config, {
      entry: process.argv[1],
      module: fileURLToPath(import.meta.url),
      env: process.env,
    }),
  )
  .catch(openingFailure)
function supervisedActions(leave: () => void): Record<string, ControlAction> {
  return {
    'service-owner': () => ({
      pid: process.pid,
      parentPid: process.ppid,
      prefix: serverLayout?.prefix,
      instanceId: lock.instanceId,
    }),
    'supervised-shutdown': (body) => {
      const request = body as { pid?: unknown; instanceId?: unknown; parentPid?: unknown } | null
      if (
        desktopPort ||
        !serverLayout ||
        request?.pid !== process.pid ||
        request.instanceId !== lock.instanceId ||
        request.parentPid !== process.ppid
      )
        throw new Error('PID')
      setTimeout(() => leave(), 50)
      return { ok: true, pid: process.pid }
    },
  }
}
if (serverLayout && openSwitch?.step === 'recovery') {
  const info = recoveryInfo(openSwitch, serverLayout)
  const page = await serveRecovery({
    port: config.port,
    info,
    language: recoveryLanguage,
    tag: recoveryTag(openSwitch.id, lock.instanceId),
  }).catch((error: Error) => {
    console.error(error.message)
    process.exit(DATABASE_EXIT_CODE)
  })
  const leave = () => {
    recoveryControl.close()
    page.close()
    lock.release()
    process.exit(0)
  }
  const recoveryControl = new ControlSocket({
    dataDir: config.dataDir,
    handlers: {
      pair: () => {
        throw new Error(copyOf(serverUpdateCopy).inRecovery)
      },
      actions: () => supervisedActions(leave),
    },
  })
  await recoveryControl.start()
  console.error(copyOf(serverUpdateCopy).recoveryHint(`http://127.0.0.1:${config.port}/`))
  process.on('SIGTERM', leave)
  process.on('SIGINT', leave)
  await new Promise(() => {})
}
const manifests = loadPluginManifests(config.pluginManifests)
const consoleVersion = () =>
  serverLayout?.release || (desktopPort && process.env.DFS_DESKTOP_VERSION) || packageRelease(packageRoot) || 'dev'
const context = { config, lock, plugins: manifests.plugins, runtime: nodeRuntime, release: consoleVersion() }
const { hadDatabase, opening, ready, upgrading } = await openWorkspace(context, openSwitch, (moved) =>
  console.log(copyOf(mainCopy).moved(moved)),
).catch(openingFailure)
if (!opening.ok) {
  console.error(opening.message)
  if (desktopPort) reportOpeningFailure(config.dataDir, opening.message)
  lock.release()
  setTimeout(() => process.exit(DATABASE_EXIT_CODE), 200)
  await new Promise(() => {})
  throw new Error(opening.message)
}
const launchId = desktopPort ? process.env.DFS_DESKTOP_START_ID : undefined
delete process.env.DFS_DESKTOP_START_ID
const db = opening.db
if (opening.migrated) {
  const { from, to, backup, steps } = opening.migrated
  if (!backup) console.log(copyOf(mainCopy).created(to))
  else console.log(copyOf(mainCopy).migrated(from, to, steps.join(copyOf(mainCopy).stepSeparator), backup))
}
const existingInstall = settleProjectsDirDefault(db, hadDatabase)
const hub = new EventHub()
const settings = new Settings({ db, publish: (event) => hub.publish(event) })
const tailnet = new Tailnet({
  run: config.tailscaleAllowed ? spawnTailscale() : refuseTailscale(),
  localPort: config.port,
  allowed: config.tailscaleAllowed,
  marks: serveMarkStore(db),
})
let listener: ConsoleListener | null = null
let titler: Titler | null = null
defineConsoleSettings(settings, {
  isolated: config.isolated,
  existingInstall,
  autoTitleModel: () => titler?.describe() ?? null,
})
setAmbientLanguage(consoleLanguage(settings))
const preparedProjectsDir = prepareDefaultProjectsDir(settings)
if (preparedProjectsDir) console.log(copyOf(mainCopy).projectsDir(preparedProjectsDir))
const newProjectsDir = () => settings.get<string>(CONSOLE_SETTINGS.newProjectsDir)
const projects = new Projects(db, { isolatedRoot: config.isolated || development ? newProjectsDir() : undefined })
const creator = new ProjectCreator({ projects, newProjectsDir, publish: (event) => hub.publish(event) })
const secrets = new SecretStore(join(config.dataDir, 'secrets'))
defineProviderSettings(settings, { secrets })
defineVideoPlatformSettings(settings, secrets)
const testVideoUrl = testVideoUrlFrom(process.env)
if (testVideoUrl) console.warn(`Video platforms are replaced by the test service at ${testVideoUrl}`)
const providerConfigs = new ProviderConfigs({ settings, secrets })
const testHome = testCodexHomeFrom(process.env)
const testLogin = testHome === undefined ? undefined : new CodexTestLogin(testHome, config.dataDir)
const testProblem = testLogin?.problem()
if (testProblem) console.warn(testProblem)
const codexAuth = testLogin
  ? undefined
  : new CodexAuth({
      secrets,
      onChange: (event) => {
        if (event === 'signedIn') codexProvider.disconnect('remote')
        else codexProvider.cancelPredictions()
        void registry.refresh().catch(() => {})
      },
    })
const codexLocal = testLogin || config.isolated ? undefined : new CodexLocalLogin(db, config.dataDir)
const localCodex: CodexProvider | undefined = codexLocal
  ? new CodexProvider({
      config: () => providerConfigs.codex(),
      managed: codexLocal,
      onChange: () => void registry.refresh().catch(() => {}),
    })
  : undefined
const codexProvider = new CodexProvider({
  localCodex,
  config: () => providerConfigs.codex(),
  auth: codexAuth,
  testLogin,
  codexHome: join(config.dataDir, 'codex-home'),
  onChange: () => void registry.refresh().catch(() => {}),
})
const antigravityProvider = new AntigravityProvider({
  config: () => providerConfigs.session('antigravity'),
  onChange: () => void registry.refresh().catch(() => {}),
  referenced: (id): boolean => conversations.store.hasProviderSession('antigravity', id),
})
const providers = [
  new ClaudeProvider({ config: () => providerConfigs.claude() }),
  codexProvider,
  antigravityProvider,
  new PiProvider({ config: () => providerConfigs.session('pi'), dir: join(config.dataDir, 'pi') }),
]
const registry = new ProviderRegistry({
  providers,
  enabled: (provider) => providerConfigs.enabled(provider),
  channel: (provider) =>
    provider === 'claude' && settings.get(providerSettingKey('claude', 'updateChannel')) === 'stable'
      ? 'stable'
      : 'latest',
  bump: (provider) => providerConfigs.bump(provider),
  publish: (event) => hub.publish(event),
})
wireProviderSettings({ settings, changed: (provider) => registry.changed(provider) })
const connections = new Connections()
const localOrigin = `http://${config.host}:${config.port}`
const embedCodes = new EmbedCodes()
const currentReachability = () =>
  reachability({
    local: localOrigin,
    tailnet: tailnet.state,
    tailscaleAllowed: config.tailscaleAllowed,
    tailscaleFound: tailscaleFound(),
    lan: listener?.state ?? { kind: 'off' },
    direct: listener?.directOrigins() ?? directOrigins(config.port),
  })
let remoteRendersPage: RemoteRendersPage | null = null
let migration: MigrationProgress | null = null
const host = new PluginHost({
  beforeStart: runtimeMigrations(context, (value) => {
    migration = value
    hub.publish({ type: 'migration', migration })
  }),
  afterStart: (plugin) => {
    const state = readInventory(config.home)
    if (
      state &&
      !state.pending &&
      pluginDatabases.some(
        (id) =>
          ownerOf(id) === plugin.manifest.id && state.databases[pluginFormats[id].name] !== pluginFormats[id].version,
      )
    )
      finishUpgrade(config.home, consoleVersion())
  },
  plugins: manifests.plugins,
  resolveRepoDir: (id) => projects.resolve(id).dir,
  cacheDir: config.cacheDir,
  dataDir: config.pluginDataDir,
  hostUrl: localOrigin,
  settingValues: (plugin) => pluginSettingValues(settings, plugin),
  storage: (plugin) => storage.pluginStorage(plugin),
  storageProblem: () => storage.unreadable(),
  nodeRuntime,
  remoteRenders: (id) => remoteRendersPage?.machineOf(id) ?? null,
})
const storage = new Storage({
  db,
  home: config.home,
  fixedStorage: development,
  consoleRepo: config.repoDir,
  plugins: () => host.plugins,
  projectDirs: () => projects.list().map((project) => project.dir),
  sync: (timeoutMs) => host.syncStorage(timeoutMs),
  tasks: () => host.storageTasks(),
  recovered: () => host.restartStorageUsers(),
  restart: (failure) => void host.restart(failure.projectId, failure.pluginId),
  publish: (event) => hub.publish(event),
})
for (const note of await storage.recover()) console.log(copyOf(mainCopy).storageMove(note))
host.onChange((status) => hub.publish({ type: 'plugin', status }))
host.startIdleSweeper()
definePluginSettings(settings, host)
wireConsoleSettings({ settings, tailnet })
wirePluginSettings(settings, host)
const agentTools = new AgentTools({ origin: localOrigin, host })
const media = new MediaStore(join(config.dataDir, 'media'))
const skillsDir = join(config.dataDir, 'agent-skills')
const worktrees = new Worktrees({ dir: join(config.dataDir, 'worktrees') })
clearSkills(skillsDir)
const pluginTurns = new PluginTurnUndo(host)
const checkpoints = new Checkpoints({ db, dir: join(config.dataDir, 'checkpoints') })
const conversations = new Conversations({
  db,
  projects,
  hub,
  providers,
  enabled: (provider) => providerConfigs.enabled(provider),
  predictions: () => settings.get(CONSOLE_SETTINGS.composerPredictions) === true,
  initialEffort: (provider) => providerConfigs.initialEffort(provider),
  checkpoints,
  worktrees,
  media,
  tools: agentTools,
  threadFiles: new ThreadFiles(config.cacheDir),
  cards: new AssetCards({
    host,
    projectDir: (projectId) => {
      try {
        return projects.resolve(projectId).dir
      } catch {
        return null
      }
    },
  }),
  pluginTurns,
  windows: () => panelWindows(host.plugins.map((plugin) => plugin.manifest)),
  agentSources: () => readAgentSources(host.plugins, removedSkills(db)),
  skillsFor: (sources, language, inUse) => materializeSkills(skillsDir, sources, language, inUse),
  readEngineProject,
  onStop: (threadId) => void host.notify({ type: TURN_STOPPED_EVENT, threadId }).catch(() => {}),
})
pluginTurns.languageOf = (threadId) => conversations.store.get(threadId)?.language ?? 'zh'
agentTools.turnOf = (threadId) => conversations.currentTurn(threadId)
agentTools.onToolCall = (...args) => conversations.trackToolCall(...args)
const orchestrator = new Orchestrator({
  conversations,
  projects,
  providers: () => registry.list(),
  worktrees,
  customModels: (provider) => {
    const models = providerConfigs.customModels(provider)
    return Array.isArray(models) ? models : []
  },
})
conversations.orchestration = orchestrator
const activeTitler = new Titler({
  backends: {
    status: async (vendor, local) => {
      const check = registry.guard(vendor)
      check()
      const status = await (local ? localCodex : providers.find((provider) => provider.id === vendor))?.status()
      check()
      return status ?? null
    },
    codex: (request) => {
      const provider = request.local ? localCodex : codexProvider
      if (!provider) throw new Error(copyOf(codexCopy).localOnly)
      return provider.oneShot({ ...request, schema: TITLE_SCHEMA, beforeSend: registry.guard('codex') })
    },
    agy: (request) => antigravityProvider.oneShot({ ...request, beforeSend: registry.guard('antigravity') }),
  },
  enabled: () => settings.get(CONSOLE_SETTINGS.autoTitles) === true,
  workDir: join(config.dataDir, 'titles'),
})
titler = activeTitler
const generator = new PluginGenerator({
  usesLocalCodex: async () => (await codexProvider.status()).codexLocal?.selected === true,
  usesApiKey: () => codexAuth?.state().method === 'apiKey',
  choose: (local) => activeTitler.choose('claude', local),
  effortFor: async (choice, local) => {
    if (choice.vendor !== 'codex') return choice.effort
    const status = await (local ? localCodex : codexProvider)?.status()
    const efforts = status?.models.find((model) => model.id === choice.model)?.efforts ?? []
    return efforts.includes('medium') ? 'medium' : choice.effort
  },
  codex: ({ local, ...request }) => {
    const provider = local ? localCodex : codexProvider
    if (!provider) throw new Error(copyOf(codexCopy).localOnly)
    return provider.oneShot({ ...request, beforeSend: registry.guard('codex') })
  },
  agy: (request) => antigravityProvider.oneShot({ ...request, beforeSend: registry.guard('antigravity') }),
  workDir: join(config.dataDir, 'generate'),
})
const daily = new DailyPlugins({ host, paused: () => maintenance.locked })
const titles = new ThreadTitles({
  conversations,
  titler: activeTitler,
  projectName: (projectId) => {
    try {
      return projects.resolve(projectId).name
    } catch {
      return ''
    }
  },
  failedText: () => copyOf(titlesCopy).retitleFailed,
})
const refreshTitleModel = () =>
  void activeTitler
    .refreshPreview()
    .then(() => settings.refresh(CONSOLE_SETTINGS.autoTitles))
    .catch(() => {})
hub.subscribe((event) => {
  if (event.type === 'providers') refreshTitleModel()
})
refreshTitleModel()
const climbs = new Climbs({
  db,
  conversations,
  orchestrator,
  worktrees,
  targets: new PluginClimbTargets(host),
  media,
  publish: (climb) =>
    hub.publish({ type: 'climb', climbId: climb.id, projectId: climb.projectId, threadId: climb.threadId }),
})
agentTools.console = new ConsoleMcp(orchestrator, undefined, climbs)
agentTools.audiencesOf = (threadId) =>
  threadAudiences(conversations.store.get(threadId)?.audience, climbs.roleOf(threadId) === 'improver')
const hostThreads = wireCards(conversations, agentTools)
const hostCreated = wireCreatedNotices({
  publish: (event) => hub.publish(event),
  agentTools,
  creatorOf: (projectId) => conversations.creatorOf(projectId),
})
conversations.recover()
climbs.recover()
conversations.startIdleSweeper()
const distDir = fileURLToPath(new URL(RELEASE_BUILD ? './web/' : '../dist/', import.meta.url))
const builtWebReady = (RELEASE_BUILD || !config.dev) && hasBuiltWeb(distDir)
if (RELEASE_BUILD && !builtWebReady) throw new Error(copyOf(mainCopy).noRelease(distDir))
if (!config.dev && !builtWebReady) console.warn(MISSING_BUILD_WARNING())
const release = releaseOf()
const buildApi = {
  console: CONSOLE_API_VERSION,
  plugins: Object.fromEntries(manifests.plugins.map((plugin) => [plugin.manifest.id, plugin.manifest.apiVersion])),
}
const web = builtWebReady
  ? builtWeb(distDir, formatPageApi(buildApi.plugins))
  : await viteWeb(
      fileURLToPath(new URL('../vite.config.ts', import.meta.url)),
      config.isolated ? { repo: config.repoDir, cache: join(config.cacheDir, 'vite') } : undefined,
    )
const fileSeen = new FileSeen(db)
const filesHub = new FilesHub({ resolve: (id) => projects.resolve(id), seen: fileSeen })
const eventSockets = new EventSockets({
  files: filesHub,
  hub,
  threads: conversations,
  greeting: () => [
    { type: 'build', build: web.build(), release, api: buildApi },
    { type: 'migration', migration },
    ...(maintenance.view ? [{ type: 'maintenance' as const, maintenance: maintenance.view }] : []),
  ],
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
  home: config.home,
  guarded: () => [config.dataDir, storage.dir() ?? storage.defaultDir, config.repoDir],
  roots: () => [newProjectsDir()],
})

const nativeTool = desktopPort ? pickerTool() : null
const nativePicker = nativeTool ? new NativePicker(nativeTool) : null
const desktop = desktopPort ? new DesktopChannel(desktopPort) : null
const transfers = new Transfers((threadId, list) => hub.publish({ type: 'transfers', threadId, transfers: list }))
const editorDataDir = join(config.pluginDataDir, EDITOR_PLUGIN_ID)
const idle =
  desktop || resident || development
    ? new IdleCheck({
        conversations: () => ({ ...conversations.busyCounts(), queued: conversations.queuedCount() }),
        plugins: () => host.work(),
        transfers: () => transfers.running() > 0,
        climbs: () => climbs.store.withStatus('running').length > 0,
        storage: () => storage.moving,
        renders: () => rendersOutside(editorDataDir),
        unsaved: () => eventSockets.askUnsaved(),
      })
    : null
if (desktop && idle) desktop.answerIdleWith(() => idle.reasons())
const maintenance = new MaintenanceLock({
  writing: () => idle?.writing ?? 0,
  publish: (view) => hub.publish({ type: 'maintenance', maintenance: view }),
})
if (serverLayout && openSwitch?.step === 'switched' && openSwitch.to === serverLayout.release)
  maintenance.begin('verify', openSwitch.to)
if (typeof __DFS_DEVELOPMENT__ !== 'undefined' && __DFS_DEVELOPMENT__ && process.env.DFS_CONSOLE_DEV_VERIFY === '1')
  maintenance.begin('verify', developmentVersion() ?? null)
const updateLog = (line: string) => console.log(line)
const serverUpdates = serverLayout ? new ServerUpdates(serverLayout, updateLog) : null
if (serverUpdates) settings.defineSection({ id: UPDATES_SECTION, title: 'Updates', problem: null })
const orphanWatch = serverLayout ? watchOrphanSwitch({ layout: serverLayout, log: updateLog }) : null
const updater = serverUpdates?.updater ?? null
const autoUpdate =
  serverLayout && serverUpdates && updater && idle
    ? new AutoUpdate({
        layout: serverLayout,
        ready: () => {
          const state = updater.state
          if (state.status !== 'ready' || !state.release || !updater.downloaded) return null
          return { version: state.release.version, confirm: state.confirm !== null }
        },
        verify: async () => (await updater.verifyDownloaded()) !== null,
        idle: () => idle.reasons(),
        lock: maintenance,
        run: detachedRun(serverLayout.platform),
        log: updateLog,
        onChange: () => {},
      })
    : null
if (serverUpdates) serverUpdates.auto = autoUpdate
const localService = resident || desktop ? localServiceOf() : null

function localServiceOf() {
  const platform = process.platform
  const loginItem = desktop
    ? desktopLoginItem(config.dataDir, config.port)
    : serverLayout
      ? managedLogin(
          {
            prefix: serverLayout.prefix,
            unit: serverLayout.unit,
            dataDir: config.dataDir,
            port: config.port,
            manager: serviceManager(serverLayout.prefix, serverLayout),
          },
          process.pid,
        )
      : platform === 'linux'
        ? managedLogin(null)
        : null
  if (!loginItem || (platform !== 'linux' && platform !== 'win32' && platform !== 'darwin')) return null
  return new LocalService({
    version: consoleVersion(),
    platform,
    loginItem,
    idle: async () => (await idle?.reasons()) ?? [],
    lock: maintenance,
    shutdown: () => setTimeout(() => void shutdown(), 50),
    stoppedByUser: () => markStoppedByUser(config.dataDir),
    log: (line) => console.log(line),
  })
}

const onDemand = localService
  ? new OnDemand({
      on: startedOnDemand,
      idle: async () => (await idle?.reasons()) ?? [],
      watched: () => eventSockets.size > 0 || desktopPort?.attached === true,
      resident: async () => (await localService.view()).autostart !== false,
      release: () => localService.release(),
    })
  : null

const remoteStore = new RemoteStore(db)
const remoteIdentity = loadIdentity(secrets)
const machineName = () => settings.get<string>(CONSOLE_SETTINGS.machineName)
const publishRemote = () => {
  remote.delegation?.changed()
  hub.publish({ type: 'remote' })
  void host.stopRemoteRenders()
}

const remoteGrantee = new RemoteGrantee({
  store: remoteStore,
  identity: remoteIdentity,
  name: machineName,
  publish: publishRemote,
  version: consoleVersion,
  tailnet: tailnetCheck(config.tailscaleAllowed ? spawnTailscale() : refuseTailscale()),
})
const localAssets = hostLocalAssets(host)
const remoteWrites = new RemoteWrites({
  db,
  dir: join(config.dataDir, 'remote', 'writes'),
  name: machineName,
  pluginTurns,
  localWriter: (projectId) => conversations.projectBlocked(projectId) ?? conversations.runningIn(projectId),
  activity: () => idle?.beginWrite() ?? (() => {}),
})
const codexTools = new CodexTools({ db, host, projects, writes: remoteWrites, turns: pluginTurns, checkpoints })
const remote: RemoteService = {
  store: remoteStore,
  identity: remoteIdentity,
  name: machineName,
  grantor: new RemoteGrantor({
    grantee: remoteGrantee,
    store: remoteStore,
    identity: remoteIdentity,
    name: machineName,
    projects,
    plugins: pluginReader(hostRpc(host)),
    remoteRead: hostRemoteRead(host),
    rendersPage: hostRendersPage(host),
    assetsRelay: hostAssetsRelay(host),
    cutVoiceover: (args, context) => localAssets.call(CUT_VOICEOVER, args, { ...context, language: ambientLanguage() }),
    tickets: new DirectTickets(),
    directOrigins: () => directUploadOrigins(currentReachability().addresses),
    writes: remoteWrites,
    publish: publishRemote,
    version: consoleVersion,
  }),
  grantee: remoteGrantee,
}

const remoteBridge = new RemoteBridge(remote.grantee)
remoteBridge.assets = {
  attached: (threadId, id) => conversations.hasDeliveredAsset(threadId, id),
  local: localAssets,
  shipper: new AssetShipper({ grantee: remote.grantee, local: localAssets, transfers }),
  here: machineName,
}
remoteRendersPage = new RemoteRendersPage(remote.grantee)
const machinesRead = new MachinesRead(remote.grantee)
agentTools.remote = remoteBridge
remoteBridge.turnOf = (threadId) => conversations.currentTurn(threadId)
const remoteThreads = new RemoteThreads({
  dir: join(config.dataDir, 'remote'),
  codex: codexProvider,
  bridge: remoteBridge,
  servers: (threadId, projectId, language) => agentTools.remoteServersFor(threadId, projectId, language),
})
conversations.attachRemote(remoteThreads)
remote.delegation = new Delegation(db, remote, projects, remoteBridge, {
  threads: remoteThreads,
  conversations,
  media,
  enabled: () => providerConfigs.enabled('codex'),
  model: async () => (await codexProvider.status()).defaultModel,
})

const server = createConsoleServer({
  db,
  app: createApp({
    embedCodes,
    files: { projects, seen: fileSeen, hub: filesHub },
    items: projectItems,
    titles,
    db,
    projects,
    host,
    connections,
    conversations,
    media,
    settings,
    creator,
    registry,
    storage,
    nativePicker,
    deletion,
    climbs,
    orchestrator,
    codexLocal,
    codexAuth: codexAuth ? { auth: codexAuth, disconnect: () => codexProvider.disconnect() } : undefined,
    onboarding: new Onboarding({
      db,
      probe: probeCommand(),
      browser: () => filmBrowser(),
      tailscaleAllowed: config.tailscaleAllowed,
      tailscale: tailscaleExecutable,
      providers: (refresh) => (refresh ? registry.refresh({ refresh }) : registry.list()),
      agentTool: (id) => providerConfigs.toolState(id),
      refreshPath: async () => {
        if (!desktopPort && !resident) return false
        const before = pathOf(process.env)
        await refreshLoginPath()
        includeInstalledTools(config.dataDir)
        return pathOf(process.env) !== before
      },
      projectsDir: () => {
        const dir = newProjectsDir()
        return { path: dir, problem: newProjectsDirProblem(dir) }
      },
    }),
    updates: RELEASE_BUILD && !resident ? desktop : serverUpdates,
    localService,
    remote,
    remoteThreads,
    transfers,
    reachability: () => {
      tailnet.check()
      return currentReachability()
    },
  }),
  host,
  connections,
  eventSockets,
  agentTools,
  hostProjects: () => projects.list(),
  reserveEngineChange: (projectId, commit) =>
    remoteWrites.holder(projectId) ? null : conversations.reserveEngineChange(projectId, commit),
  hostClimbs: { source: climbs, mediaPath: (image) => media.path(image) },
  hostCreated,
  hostThreads: codexTools.threads(hostThreads),
  hostItemsChanged: (projectId, pluginId) => {
    projectItems.itemsChanged(projectId)
    void itemUses.changed(pluginId)
  },
  hostItemUses: (request) => itemUses.of(request),
  hostRemoteRead: (pluginId, input) => machinesRead.read(pluginId, input),
  hostTransfers: reportedTransfers(transfers),
  hostVideoPlatform: (asked) => resolveVideoPlatform(settings, secrets, asked, testVideoUrl),
  hostRemoteRenders: (projectId, input) =>
    remoteRendersPage ? remoteRendersPage.call(projectId, input) : Promise.reject(new Error(projectId)),
  hostHandOff: async ({ threadId, title, text, stoppedNote, audience }) => {
    const opened = await orchestrator.handOff({
      parentId: threadId,
      projectId: null,
      card: { title, text },
      ...(stoppedNote ? { stoppedNote } : {}),
      ...(audience ? { audience } : {}),
    })
    return { threadId: opened.thread.id, title: opened.thread.title, link: opened.link }
  },
  hostGenerate: (pluginId, input) => generator.generate(pluginId, input),
  activity: idle,
  maintenance,
  pages: renderGatePages(undefined, { resident }),
  currentAddress: (host) => addressForHost(currentReachability().addresses, host),
  pageLanguage: (acceptLanguage) =>
    settings.info(CONSOLE_SETTINGS.language).source === 'default'
      ? acceptLanguageOf(acceptLanguage)
      : consoleLanguage(settings),
  web,
  remote,
})
const consoleListener = new ConsoleListener({ server, port: config.port, localHost: config.host })
listener = consoleListener
const publishReachability = () => hub.publish({ type: 'reachability', reachability: currentReachability() })
consoleListener.onChange(publishReachability)
tailnet.onChange(publishReachability)
watchAddresses(
  () => consoleListener.directOrigins(),
  (tailnetChanged) => {
    publishReachability()
    if (tailnetChanged) tailnet.check()
  },
)

async function announce() {
  const pluginNames = manifests.plugins.map((plugin) =>
    copyOf(mainCopy).pluginName(localized(plugin.manifest.name), plugin.manifest.id),
  )
  console.log(copyOf(mainCopy).console(localOrigin))
  console.log(copyOf(mainCopy).dataDir(config.dataDir))
  console.log(copyOf(mainCopy).newProjects(newProjectsDir()))
  console.log(copyOf(mainCopy).storage(storage.dir() ?? storage.unreadable()))
  console.log(copyOf(mainCopy).plugins(pluginNames.join(copyOf(mainCopy).pluginSeparator) || copyOf(mainCopy).none))
  for (const problem of manifests.problems) console.warn(copyOf(mainCopy).badManifest(problem.file, problem.message))
  for (const plugin of manifests.plugins) if (plugin.settingsProblem) console.warn(plugin.settingsProblem)
  const lanState = consoleListener.state
  if (lanState.kind === 'problem') console.warn(lanState.message)
  await tailnet.apply(settings.get(CONSOLE_SETTINGS.tailnet) === true)
  if (desktopPort || config.isolated) return
  if (resident) {
    console.log(formatPairingLinks(currentReachability(), null, copyOf(mainCopy).residentPairHint))
    return
  }
  const { code } = issuePairingCode(db)
  console.log(formatPairingLinks(currentReachability(), code, copyOf(mainCopy).pairHint))
}

const control = new ControlSocket({
  dataDir: config.dataDir,
  handlers: {
    ...(desktop && desktopPort
      ? {
          window: (stream: import('node:stream').Duplex) => {
            desktopPort.attach(stream)
            desktop.language(consoleLanguage(settings))
            desktop.ready(localOrigin)
            desktop.busy(conversations.busyCounts())
          },
        }
      : {}),
    pair: () => {
      const { code } = issuePairingCode(db)
      return { text: formatPairingLinks(currentReachability(), code, copyOf(mainCopy).pairHeader), code }
    },
    actions: (): Record<string, ControlAction> => ({
      ...countActivity(
        {
          ...workbenchActions({
            db,
            embedCodes,
            localOrigin,
            embedOrigin: () => httpsOrigin(tailnet.state.kind === 'on' ? tailnet.state.url : null),
            host,
            name: machineName,
            language: () => consoleLanguage(settings),
            projects: () => projects.list(),
          }),
          ...codexTools.actions(),
        },
        idle,
      ),
      ...(resident || desktop ? residentActions() : {}),
      ...(config.isolated
        ? {
            isolated: () => ({
              pid: process.pid,
              origin: localOrigin,
              data: config.dataDir,
              name: machineName(),
              version: developmentVersion(),
              fingerprint: remoteIdentity.fingerprint,
            }),
            'isolated-stop': (body: unknown) => {
              if (body !== config.dataDir) throw new Error('Wrong isolated console')
              setTimeout(() => void shutdown(), 50)
              return { pid: process.pid }
            },
          }
        : {}),
      ...(serverUpdates
        ? {
            'update-prepare': () => serverUpdates.prepare(),
            'maintenance-begin': async (body) => {
              const to = (body as { to?: unknown } | null)?.to
              if (maintenance.view?.reason === 'stop') throw new Error('stop')
              maintenance.begin('update', typeof to === 'string' ? to : null)
              const drained = await maintenance.drain()
              return { reasons: (await idle?.reasons()) ?? [], drained }
            },
            'maintenance-check': async () => ({ reasons: (await idle?.reasons()) ?? [] }),
            'maintenance-end': (body) => {
              if (maintenance.view?.reason !== 'stop') maintenance.end()
              serverUpdates.refreshOutcome()
              const block = (body as { block?: unknown } | null)?.block
              if (isMaintenanceBlock(block)) autoUpdate?.abandon(block)
              else autoUpdate?.refresh()
              return { ok: true }
            },
            'auto-update-reload': () => {
              autoUpdate?.reload()
              return { ok: true, maintenance: autoUpdate?.maintenance.state() ?? null }
            },
            health: () =>
              healthReport({
                release: serverUpdates.layout.release,
                host,
                firstProject: () => projects.list()[0]?.id ?? null,
                dataDir: config.dataDir,
              }),
          }
        : {}),
    }),
  },
})

function residentActions(): Record<string, ControlAction> {
  return {
    workspace: () => ({
      instanceId: lock.instanceId,
      launchId,
      parentPid: process.ppid,
      pid: process.pid,
      port: config.port,
      version: consoleVersion(),
      executable: desktop ? desktopExecutable() : null,
      prefix: serverLayout?.prefix ?? null,
      name: machineName(),
      fingerprint: remoteIdentity.fingerprint,
      projects: projects.list().map((p) => p.name),
      peers: workspacePeers(remoteStore),
    }),
    addresses: () => ({ text: formatReachability(currentReachability()) }),
    idle: async () => ({ reasons: (await idle?.reasons()) ?? [] }),
    'instance-stop': (body, signal) => {
      if (!localService) throw new Error('local-service')
      return controlStop(localService, lock.instanceId, body, signal)
    },
    'on-demand': (body) => {
      onDemand?.set((body as { on?: unknown } | null)?.on === true)
      return { on: onDemand?.on === true }
    },
    ...supervisedActions(() => void shutdown()),
  }
}

server.on('error', (error: NodeJS.ErrnoException) => {
  if (server.listening) console.error(error)
})

settings.onChange(CONSOLE_SETTINGS.language, () => {
  const language = consoleLanguage(settings)
  setAmbientLanguage(language)
  hub.publish({ type: 'settings', settings: settings.snapshot().settings })
  hub.publish({ type: 'storage', storage: storage.status() })
  publishReachability()
  registry.relabel()
  host.relabel()
  desktop?.language(language)
  agentTools.forgetTitles()
  void host
    .notify({ type: LANGUAGE_CHANGED_EVENT, language })
    .catch(() => {})
    .then(() => projectItems.itemsChanged(null))
})

if (desktop) {
  hub.subscribe((event) => {
    if (event.type === 'thread') desktop.busy(conversations.busyCounts())
  })
}

const interruptedRenders = await rendersToResume(editorDataDir, join(config.cacheDir, EDITOR_PLUGIN_ID), () =>
  projects.list(),
)
const checkingStart = upgrading && !maintenance.locked
if (checkingStart) maintenance.begin('verify', consoleVersion())
startConsoleListener(settings, consoleListener).then(
  () => {
    try {
      if (upgrading) {
        db.prepare('SELECT id FROM threads LIMIT 1').get()
        if (!server.listening || (RELEASE_BUILD && !hasBuiltWeb(distDir)))
          throw new Error(copyOf(mainCopy).noRelease(distDir))
      }
      ready()
      if (checkingStart) maintenance.end()
    } catch (error) {
      server.close()
      void openingFailure(error)
      return
    }
    announce().catch((error) => console.error(copyOf(mainCopy).pairNotPrinted, error))
    control.start().catch((error) => console.error(copyOf(mainCopy).controlFailed, error))
    serverUpdates?.start()
    autoUpdate?.start()
    remote.grantor.start()
    daily.start()
    for (const projectId of interruptedRenders) void host.ensureStarted(projectId, EDITOR_PLUGIN_ID)
    if (typeof __DFS_DEVELOPMENT__ !== 'undefined' && __DFS_DEVELOPMENT__ && idle)
      developmentHost({
        idle,
        maintenance,
        web,
        shutdown,
        root: resolve(config.repoDir, '../..'),
        pluginApi: formatPageApi(buildApi.plugins),
        publish: () => hub.publish({ type: 'build', build: web.build(), release, api: buildApi }),
      })
  },
  (error: NodeJS.ErrnoException) => {
    console.error(error.code === 'EADDRINUSE' ? copyOf(mainCopy).portInUse(config.port) : error)
    process.exit(1)
  },
)

let shuttingDown = false
async function shutdown() {
  if (shuttingDown) return
  shuttingDown = true
  orphanWatch?.stop()
  onDemand?.stop()
  localService?.close()
  remote.grantor.close()
  remote.grantee.close()
  serverUpdates?.stop()
  autoUpdate?.stop()
  daily.stop()
  desktopPort?.close()
  control.close()
  eventSockets.close()
  filesHub.close()
  codexAuth?.shutdown()
  server.closeAllConnections()
  server.close()
  await Promise.allSettled([host.stopAll(), conversations.shutdown()])
  await web.close()
  db.close()
  lock.release()
  process.exit(0)
}

process.on('SIGINT', () => {
  if (!development) void shutdown()
})
process.on('SIGTERM', () => void shutdown())
