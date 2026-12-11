import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  acceptLanguageOf,
  copyOf,
  envLanguage,
  LANGUAGE_CHANGED_EVENT,
  localized,
  setAmbientLanguage,
} from '@dfs/contracts'
import { DATABASE_EXIT_CODE, describeDataDirLock } from '@dfs/contracts/desktop'
import { CONSOLE_SETTINGS, providerSettingKey } from '../shared/api.ts'
import { RELEASE_BUILD } from '../shared/edition.ts'
import { AntigravityProvider } from './agents/antigravity.ts'
import { ClaudeProvider } from './agents/claude.ts'
import { CodexProvider } from './agents/codex.ts'
import { CodexAuth } from './agents/codex-auth.ts'
import { PiProvider } from './agents/pi.ts'
import { ProviderRegistry } from './agents/registry.ts'
import { createApp } from './app.ts'
import { Checkpoints } from './checkpoints/checkpoints.ts'
import { Climbs } from './climbs/climbs.ts'
import { PluginClimbTargets } from './climbs/targets.ts'
import { loadConfig } from './config.ts'
import { Connections } from './connections.ts'
import {
  consoleLanguage,
  defineConsoleSettings,
  newProjectsDirProblem,
  prepareDefaultProjectsDir,
  settleProjectsDirDefault,
  wireConsoleSettings,
  wireLanDirect,
} from './console-settings.ts'
import { mainCopy } from './copy/main.ts'
import { acquireDataDirLock, launchCommand } from './data-dir-lock.ts'
import { CONSOLE_DB_FILE, prepareDataDir } from './db.ts'
import { DesktopChannel, processPort, takeDesktopFlag } from './desktop.ts'
import { EventSockets } from './event-sockets.ts'
import { EventHub } from './events.ts'
import { renderGatePages } from './gate-page.ts'
import { migrateLegacyHome } from './home.ts'
import { createConsoleServer } from './http-server.ts'
import { ConsoleListener } from './listener.ts'
import { loginPathRefresher } from './login-path.ts'
import { MediaStore } from './media.ts'
import { takeNodeRuntime } from './node-runtime.ts'
import { Onboarding, probeCommand } from './onboarding.ts'
import { ConsoleMcp } from './orchestrator/mcp.ts'
import { Orchestrator } from './orchestrator/orchestrator.ts'
import { issuePairingCode } from './pairing-codes.ts'
import { formatPairingLink, pairingTailnetProblem, pairingUrl } from './pairing-links.ts'
import { AgentTools } from './plugins/agent-tools.ts'
import { wireCards } from './plugins/cards.ts'
import { wireCreatedNotices } from './plugins/created.ts'
import { PluginHost } from './plugins/host.ts'
import { loadPluginManifests } from './plugins/manifests.ts'
import { PluginProjectDelete } from './plugins/project-delete.ts'
import { definePluginSettings, pluginSettingValues, wirePluginSettings } from './plugins/settings.ts'
import { threadAudiences } from './plugins/tool-audience.ts'
import { PluginTurnUndo } from './plugins/turn-undo.ts'
import { ProjectCreator } from './project-creation.ts'
import { ProjectDeletion } from './project-deletion.ts'
import { Projects, projectEngineOf } from './projects.ts'
import { defineProviderSettings, ProviderConfigs, wireProviderSettings } from './provider-settings.ts'
import { SecretStore } from './secrets.ts'
import { Settings } from './settings.ts'
import { Storage } from './storage.ts'
import { refuseTailscale, TAILNET_OFF_NOTE, Tailnet } from './tailnet.ts'
import { spawnTailscale, tailscaleExecutable } from './tailscale.ts'
import { clearSkills, materializeSkills, readAgentSources } from './threads/agent-instructions.ts'
import { Conversations } from './threads/conversations.ts'
import { panelWindows } from './threads/link-instructions.ts'
import { removedSkills } from './threads/removed-skills.ts'
import { builtWeb, hasBuiltWeb, MISSING_BUILD_WARNING, viteWeb } from './web.ts'
import { Worktrees } from './worktrees.ts'

const config = loadConfig()
const desktopPort = takeDesktopFlag(process.env) ? processPort() : null
const nodeRuntime = takeNodeRuntime(process.env)
const lock = acquireDataDirLock(config.dataDir, {
  port: config.port,
  kind: desktopPort ? 'desktop' : 'service',
  command: launchCommand(process.env, process.argv),
  cwd: process.cwd(),
})
if (!lock.ok) {
  const message = describeDataDirLock(lock.holder, config.dataDir)
  console.error(message)
  desktopPort?.send({ type: 'locked', message })
  setTimeout(() => process.exit(3), 200)
  await new Promise(() => {})
}
setAmbientLanguage(envLanguage(process.env))
for (const moved of migrateLegacyHome(config)) console.log(copyOf(mainCopy).moved(moved))
const hadDatabase = existsSync(join(config.dataDir, CONSOLE_DB_FILE))
const opening = prepareDataDir(config.dataDir)
if (!opening.ok) {
  console.error(opening.message)
  desktopPort?.send({ type: 'database', message: opening.message })
  if (lock.ok) lock.release()
  setTimeout(() => process.exit(DATABASE_EXIT_CODE), 200)
  await new Promise(() => {})
  throw new Error(opening.message)
}
const db = opening.db
if (opening.migrated) {
  const { from, to, backup, steps } = opening.migrated
  if (!backup) console.log(copyOf(mainCopy).created(to))
  else console.log(copyOf(mainCopy).migrated(from, to, steps.join(copyOf(mainCopy).stepSeparator), backup))
}
const existingInstall = settleProjectsDirDefault(db, hadDatabase)
const manifests = loadPluginManifests(config.pluginManifests)
const hub = new EventHub()
const settings = new Settings({ db, publish: (event) => hub.publish(event) })
const tailnet = new Tailnet({
  run: config.tailscaleAllowed ? spawnTailscale() : refuseTailscale(),
  localPort: config.port,
})
let listener: ConsoleListener | null = null
defineConsoleSettings(settings, {
  tailnetNote: () => tailnet.note(),
  lanNote: () => listener?.note() ?? null,
  existingInstall,
})
setAmbientLanguage(consoleLanguage(settings))
const preparedProjectsDir = prepareDefaultProjectsDir(settings)
if (preparedProjectsDir) console.log(copyOf(mainCopy).projectsDir(preparedProjectsDir))
const newProjectsDir = () => settings.get<string>(CONSOLE_SETTINGS.newProjectsDir)
const projects = new Projects(db)
const creator = new ProjectCreator({ db, projects, newProjectsDir, publish: (event) => hub.publish(event) })
const secrets = new SecretStore(join(config.dataDir, 'secrets'))
defineProviderSettings(settings, { secrets })
const providerConfigs = new ProviderConfigs({ settings, secrets })
const codexAuth = new CodexAuth({ secrets, onChange: () => void registry.refresh().catch(() => {}) })
const codexProvider = new CodexProvider({
  config: () => providerConfigs.codex(),
  auth: codexAuth,
  codexHome: join(config.dataDir, 'codex-home'),
})
const providers = [
  new ClaudeProvider({ config: () => providerConfigs.claude() }),
  codexProvider,
  new AntigravityProvider({
    config: () => providerConfigs.session('antigravity'),
    probeDir: join(config.dataDir, 'antigravity-probe'),
  }),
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
const host = new PluginHost({
  plugins: manifests.plugins,
  resolveRepoDir: (id) => projects.resolve(id).dir,
  cacheDir: config.cacheDir,
  dataDir: config.pluginDataDir,
  hostUrl: localOrigin,
  settingValues: (plugin) => pluginSettingValues(settings, plugin),
  storage: (plugin) => storage.pluginStorage(plugin),
  nodeRuntime,
})
const storage = new Storage({
  db,
  home: config.home,
  consoleRepo: config.repoDir,
  plugins: () => host.plugins,
  projectDirs: () => projects.list().map((project) => project.dir),
  sync: () => host.syncStorage(),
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
const conversations = new Conversations({
  db,
  projects,
  hub,
  providers,
  enabled: (provider) => providerConfigs.enabled(provider),
  initialEffort: (provider) => providerConfigs.initialEffort(provider),
  checkpoints: new Checkpoints({ db, dir: join(config.dataDir, 'checkpoints') }),
  worktrees,
  media,
  tools: agentTools,
  pluginTurns,
  windows: () => panelWindows(host.plugins.map((plugin) => plugin.manifest)),
  agentSources: () => readAgentSources(host.plugins, removedSkills(db)),
  skillsFor: (sources, language, inUse) => materializeSkills(skillsDir, sources, language, inUse),
  engineOf: projectEngineOf,
})
pluginTurns.languageOf = (threadId) => conversations.store.get(threadId)?.language ?? 'zh'
agentTools.turnOf = (threadId) => conversations.currentTurn(threadId)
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
const web = builtWebReady
  ? builtWeb(distDir)
  : await viteWeb(fileURLToPath(new URL('../vite.config.ts', import.meta.url)))

const eventSockets = new EventSockets({
  hub,
  threads: conversations,
  greeting: () => ({ type: 'build', build: web.build() }),
})
const deletion = new ProjectDeletion({
  projects,
  conversations,
  plugins: new PluginProjectDelete(host),
  host,
  worktrees,
  publish: (event) => hub.publish(event),
  home: config.home,
  guarded: () => [config.dataDir, storage.dir(), config.repoDir],
  roots: () => [newProjectsDir()],
})

const desktop = desktopPort ? new DesktopChannel(desktopPort, { issueCode: () => issuePairingCode(db).code }) : null

const server = createConsoleServer({
  db,
  app: createApp({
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
    deletion,
    climbs,
    orchestrator,
    codexAuth: { auth: codexAuth, disconnect: () => codexProvider.disconnect() },
    onboarding: new Onboarding({
      db,
      probe: probeCommand(),
      tailscale: () => tailscaleExecutable(),
      providers: (refresh) => registry.list({ refresh }),
      ...(desktopPort ? { refreshPath: loginPathRefresher(process.env) } : {}),
      projectsDir: () => {
        const dir = newProjectsDir()
        return { path: dir, problem: newProjectsDirProblem(dir) }
      },
    }),
    updates: RELEASE_BUILD ? desktop : null,
    pairingOrigins: () => {
      const state = tailnet.state
      return {
        local: localOrigin,
        tailnet: state.kind === 'on' ? state.url : null,
        tailnetProblem: pairingTailnetProblem(state),
        lan: listener?.origins() ?? [],
      }
    },
    desktop: desktopPort ? { switchToClient: () => desktopPort.send({ type: 'switch-to-client' }) } : null,
  }),
  host,
  connections,
  eventSockets,
  agentTools,
  hostProjects: () => projects.list(),
  hostClimbs: { source: climbs, mediaPath: (image) => media.path(image) },
  hostCreated,
  hostThreads,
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
  pages: renderGatePages(),
  pageLanguage: (acceptLanguage) =>
    settings.info(CONSOLE_SETTINGS.language).source === 'default'
      ? acceptLanguageOf(acceptLanguage)
      : consoleLanguage(settings),
  web,
})
const consoleListener = new ConsoleListener({ server, port: config.port })
listener = consoleListener
wireLanDirect(settings, consoleListener)

async function announce() {
  const pluginNames = manifests.plugins.map((plugin) =>
    copyOf(mainCopy).pluginName(localized(plugin.manifest.name), plugin.manifest.id),
  )
  console.log(copyOf(mainCopy).console(localOrigin))
  console.log(copyOf(mainCopy).dataDir(config.dataDir))
  console.log(copyOf(mainCopy).newProjects(newProjectsDir()))
  console.log(copyOf(mainCopy).storage(storage.dir()))
  console.log(copyOf(mainCopy).plugins(pluginNames.join(copyOf(mainCopy).pluginSeparator) || copyOf(mainCopy).none))
  for (const problem of manifests.problems) console.warn(copyOf(mainCopy).badManifest(problem.file, problem.message))
  for (const plugin of manifests.plugins) if (plugin.settingsProblem) console.warn(plugin.settingsProblem)
  const lanState = consoleListener.state
  if (lanState.kind === 'problem') console.warn(lanState.message)
  if (desktopPort) {
    if (settings.get(CONSOLE_SETTINGS.tailnet)) await tailnet.apply(true)
    return
  }
  const { code } = issuePairingCode(db)
  console.log(copyOf(mainCopy).pairHint)
  console.log(formatPairingLink(copyOf(mainCopy).local, pairingUrl(localOrigin, code)))
  for (const origin of consoleListener.origins()) {
    console.log(formatPairingLink(copyOf(mainCopy).lan, pairingUrl(origin, code)))
  }
  if (!settings.get(CONSOLE_SETTINGS.tailnet)) {
    console.log(TAILNET_OFF_NOTE())
    return
  }
  await tailnet.apply(true)
  const state = tailnet.state
  if (state.kind === 'problem') console.warn(copyOf(mainCopy).tailnet(state.message))
  else if (state.kind === 'on') console.log(formatPairingLink('tailnet', pairingUrl(state.url, code)))
}

server.on('error', (error: NodeJS.ErrnoException) => {
  if (server.listening) console.error(error)
})

settings.onChange(CONSOLE_SETTINGS.language, () => {
  const language = consoleLanguage(settings)
  setAmbientLanguage(language)
  hub.publish({ type: 'settings', settings: settings.snapshot().settings })
  hub.publish({ type: 'storage', storage: storage.status() })
  registry.relabel()
  desktop?.language(language)
  agentTools.forgetTitles()
  host.notify({ type: LANGUAGE_CHANGED_EVENT, language }).catch(() => {})
})

if (desktop) {
  hub.subscribe((event) => {
    if (event.type === 'thread') desktop.busy(conversations.busyCounts())
  })
}

consoleListener.start(settings.get(CONSOLE_SETTINGS.lanDirect) === true).then(
  () => {
    desktop?.language(consoleLanguage(settings))
    desktop?.ready(localOrigin)
    announce().catch((error) => console.error(copyOf(mainCopy).pairNotPrinted, error))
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
  eventSockets.close()
  codexAuth.shutdown()
  server.closeAllConnections()
  server.close()
  await Promise.allSettled([host.stopAll(), conversations.shutdown()])
  await web.close()
  db.close()
  if (lock.ok) lock.release()
  process.exit(0)
}

desktopPort?.onDisconnect(() => {
  console.error(copyOf(mainCopy).desktopGone)
  void shutdown()
})
process.on('SIGINT', () => void shutdown())
process.on('SIGTERM', () => void shutdown())
