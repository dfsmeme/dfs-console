import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createWriteStream, mkdirSync, readFileSync, type WriteStream } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  ambientLanguage,
  copyOf,
  LANGUAGE_ENV,
  LOCALES,
  localized,
  progressText,
  setAmbientLanguage,
} from '@dfs/contracts'
import { backgroundAllowed, codexSessions } from '@dfs/contracts/codex-plugin'
import {
  CODEX_PLUGIN,
  type ConsoleToDesktop,
  type IdleReason,
  INSTALL_TOOL,
  isConsoleMessage,
  loginShellArgs,
  MAINTENANCE_NOTICE_NIGHTS,
  macFirstOpenNote,
  maintenanceBlockText,
  OPEN_CONNECTIONS,
  parseLoginPath,
  type UpdateState,
} from '@dfs/contracts/desktop'
import { localChoices, localLock } from '@dfs/contracts/local-console'
import { callControl, connectWindow, controlTarget, type LocalWorkspace } from '@dfs/contracts/local-control'
import { failureText } from '@dfs/updater/errors'
import { MAINTENANCE_FILE, Maintenance } from '@dfs/updater/maintenance'
import { PROGRESS } from '@dfs/updater/upgrade'
import { app, BrowserWindow, dialog, Menu, Notification, nativeImage, session, shell, Tray } from 'electron'
import { ClientShell, connectionStore, secureOriginsOf } from './client/shell.ts'
import type { UploadHub } from './client/uploads/hub.ts'
import { matchesOrigin } from './client/web-session.ts'
import { codexPluginActions } from './codex-plugin.ts'
import { mainCopy } from './copy/main.ts'
import { opensExternally } from './external.ts'
import { hostUploads } from './host-uploads.ts'
import { readLanguage, writeLanguage } from './language.ts'
import {
  appImageWindowLaunch,
  type Busy,
  busyLabel,
  type DesktopManifest,
  EDITION_NAMES,
  isQuitRequest,
  mergePath,
  ownedInstance,
  quitWarning,
  RESTORE_WINDOW_FLAG,
  serverEnv,
  serverLayout,
  takeShellLock,
  updateFeedOf,
  updateKeysOf,
  updateWarning,
} from './launch.ts'
import { askBeforeLeaving } from './leave-page.ts'
import { NotifyPermission } from './notify-permission.ts'
import { allowFileReveal } from './reveal-file.ts'
import { disconnectText, watchServiceStop } from './service-stop.ts'
import { allowShowWindow, handleFromPage } from './show-window.ts'
import { installRequest, installTool } from './tool-install.ts'
import { outcomeDetail, outcomeLine, UpdateRunner } from './update-runner.ts'
import { UPDATE_SETTINGS_FILE } from './update-settings.ts'
import { updateDialog, updateMenuLabel } from './updates.ts'
import { workspaceVerifier } from './workspace.ts'

const APP_NAME = 'DFS Console'
const APP_ID = 'com.dfs.console'
const windows = process.platform === 'win32'
const SHELL_TIMEOUT_MS = 5000
const HEALTH_RETRY_MS = 1000

if (process.env.DFS_APPIMAGE_TMPDIR) {
  process.env.TMPDIR = process.env.DFS_APPIMAGE_TMPDIR
  delete process.env.DFS_APPIMAGE_TMPDIR
}

const selection = localChoices()
const dataDir = selection.selected?.dataDir ?? join(homedir(), '.config', 'dfs-console', 'chooser')
let port = selection.selected?.port ?? 0
const manifest = JSON.parse(readFileSync(join(app.getAppPath(), 'package.json'), 'utf8')) as DesktopManifest
const layout = serverLayout({
  packaged: app.isPackaged,
  appPath: app.getAppPath(),
  resourcesPath: process.resourcesPath,
  manifest,
})
const logDir = join(dataDir, 'logs')
const logFile = join(logDir, 'desktop.log')
const updateFeed = updateFeedOf(manifest, app.isPackaged, process.env)
const updateKeys = updateKeysOf(manifest, app.isPackaged, process.env)

const userDataDir = join(dataDir, 'desktop')
app.setName(APP_NAME)
app.setPath('userData', userDataDir)
if (windows) app.setAppUserModelId(APP_ID)
const connections = connectionStore(userDataDir)
const secureOrigins = secureOriginsOf(connections)
if (secureOrigins.length)
  app.commandLine.appendSwitch('unsafely-treat-insecure-origin-as-secure', secureOrigins.join(','))

let log: WriteStream | null = null
function openLog() {
  if (log) return
  mkdirSync(logDir, { recursive: true })
  log = createWriteStream(logFile, { flags: 'a' })
}
function writeLog(line: string) {
  log?.write(`[${new Date().toISOString()}] ${line}\n`)
}

const notifyPermission = new NotifyPermission({
  appId: APP_ID,
  userDataDir,
  request: () => Notification.isSupported(),
  openUrl: (url) => shell.openExternal(url),
  log: writeLog,
})

let window: BrowserWindow | null = null
let takeServiceStop: ReturnType<typeof watchServiceStop> | undefined
let tray: Tray | null = null
let server: Awaited<ReturnType<typeof connectWindow>> | null = null
let origin: string | null = null
let busy: Busy = { running: 0, waiting: 0 }
let quitting = false
let confirmingUpdate = false
let replacing: symbol | null = null
let stopped = false
let problem: string | null = null
let runner: UpdateRunner | null = null
let clientShell: ClientShell | null = null
let uploads: UploadHub | null = null
let uploadLabels = ''
const updaterOf = () => runner?.updater ?? null
let maintenance: Maintenance | null = null
let idleQueries = 0
const idleWaiters = new Map<number, (reasons: IdleReason[]) => void>()
const IDLE_ANSWER_MS = 15_000

function publishedState(state: UpdateState): UpdateState {
  return { ...state, maintenance: maintenance?.state() ?? null }
}

function iconPath(name: string) {
  return join(app.getAppPath(), 'resources', name)
}

function loginPath(): Promise<string | null> {
  const loginShell = process.env.SHELL
  if (!loginShell || process.platform === 'win32') return Promise.resolve(null)
  return new Promise((resolvePath) => {
    execFile(
      loginShell,
      loginShellArgs(),
      { windowsHide: true, timeout: SHELL_TIMEOUT_MS, env: process.env },
      (error, stdout) => {
        if (error) writeLog(copyOf(mainCopy).shellPathFailed(error.message))
        resolvePath(parseLoginPath(stdout ?? ''))
      },
    )
  })
}

function showWindow() {
  if (!window) createWindow()
  if (!window) return
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
}

function createWindow(inactive = false) {
  window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    show: false,
    title: APP_NAME,
    icon: iconPath('icon.png'),
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, preload: join(__dirname, 'host-preload.cjs') },
  })
  takeServiceStop = watchServiceStop(window.webContents, () => origin)
  localActions(window)
  allowShowWindow(window.webContents, () => origin, showWindow)
  notifyPermission.allow(
    window.webContents,
    () => origin,
    () => Boolean(window?.isFocused()),
  )
  window.once('ready-to-show', () => (inactive ? window?.showInactive() : window?.show()))
  window.on('close', (event) => {
    if (quitting) return
    event.preventDefault()
    window?.hide()
  })
  askBeforeLeaving(window.webContents, () => window, { title: APP_NAME, decide: decideLeave })
  window.webContents.on('did-navigate', () => {
    replacing = null
  })
  window.on('session-end', () => runner?.markSessionEnd())
  window.on('closed', () => {
    takeServiceStop = undefined
    window = null
  })
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (origin && matchesOrigin(url, origin))
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          webPreferences: {
            contextIsolation: true,
            sandbox: true,
            preload: join(__dirname, 'host-path-preload.cjs'),
          },
        },
      }
    if (opensExternally(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event, url) => {
    if (origin && matchesOrigin(url, origin)) return
    event.preventDefault()
    if (opensExternally(url)) void shell.openExternal(url)
  })
  if (origin) void openConsole()
  else void showMessage(problem ?? copyOf(mainCopy).starting)
}

function escapeHtml(text: string) {
  return text.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`)
}

function messagePage(text: string) {
  return `<!doctype html><html lang="${LOCALES[ambientLanguage()]}"><meta charset="utf-8"><title>${APP_NAME}</title>
<style>:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:grid;place-items:center;font:15px/1.7 system-ui,sans-serif;background:Canvas;color:CanvasText}p{max-width:42rem;padding:0 24px;white-space:pre-wrap;overflow-wrap:anywhere}section{width:min(84vw,24rem)}small{display:block;opacity:.72;margin:4px 0 14px}progress{display:block;width:100%;height:10px;accent-color:#328378}@media(prefers-color-scheme:dark){progress{accent-color:#5ad2bd}}</style>
<body><p>${escapeHtml(text)}</p><section hidden role="status"><strong></strong><small></small><progress></progress></section></body></html>`
}

function decideLeave() {
  if (quitting) return 'stay'
  if (!replacing) return null
  const page = window?.webContents.getURL() ?? ''
  return origin && !matchesOrigin(page, origin) ? 'leave' : 'stay'
}

async function openPage(url: string) {
  if (!window) return true
  return window.loadURL(url).then(
    () => true,
    () => false,
  )
}

async function replacePage(url: string) {
  const turn = Symbol()
  replacing = turn
  try {
    return await openPage(url)
  } finally {
    if (replacing === turn) replacing = null
  }
}

function showMessage(text: string) {
  return replacePage(`data:text/html;charset=utf-8,${encodeURIComponent(messagePage(text))}`)
}

async function paired() {
  if (!origin) return false
  try {
    const res = await session.defaultSession.fetch(`${origin}/api/session`)
    return res.ok
  } catch {
    return false
  }
}

async function openConsole() {
  if (!origin || !window) return
  if (await paired()) {
    await replacePage(`${origin}/`)
    return
  }
  const response = await callControl<{ code: string }>(control, '/pair')
  if (!response.ok || !response.value.code) {
    void showMessage(copyOf(mainCopy).disconnected)
    return
  }
  await replacePage(`${origin}/pair#token=${response.value.code}`)
}

function onServerMessage(message: ConsoleToDesktop) {
  if (message.type === 'ready') {
    takeServiceStop?.()
    origin = message.origin
    writeLog(copyOf(mainCopy).serverReady(origin))
    startUploads()
    void openConsole()
    if (runner?.verifying) void checkHealth(origin)
    return
  }
  if (message.type === 'language') {
    const changed = message.language !== ambientLanguage()
    setAmbientLanguage(message.language)
    writeLanguage(userDataDir, message.language)
    if (changed) void codexPlugin.refresh()
    updateTray()
    clientShell?.refresh()
    return
  }
  if (message.type === 'busy') {
    busy = { running: message.running, waiting: message.waiting }
    updateTray()
    return
  }
  if (message.type === 'update-check') {
    void updaterOf()?.check({ manual: true })
    return
  }
  if (message.type === 'update-install') {
    void installUpdate()
    return
  }
  if (message.type === 'update-mode') {
    runner?.setMode(message.mode)
    return
  }
  if (message.type === 'update-maintenance') {
    const patch: { enabled?: boolean; startHour?: number } = {}
    if (message.enabled !== undefined) patch.enabled = message.enabled
    if (message.startHour !== undefined) patch.startHour = message.startHour
    maintenance?.set(patch)
    return
  }
  if (message.type === 'idle') {
    idleWaiters.get(message.id)?.(message.reasons)
    return
  }
}

function showDatabaseProblem(text: string, inactive: boolean) {
  stopped = true
  const message = copyOf(mainCopy).notOpened(text)
  problem = message
  void showMessage(message).then((shown) => {
    if (!shown && !inactive && problem === message) dialog.showErrorBox(APP_NAME, message)
  })
  if (!inactive) showWindow()
}

async function checkHealth(at: string) {
  let status: number | string = 0
  while (runner?.verifying && origin === at) {
    try {
      const res = await session.defaultSession.fetch(`${at}/api/health`)
      status = res.status
      if (res.ok) {
        runner.verified()
        return
      }
    } catch (error) {
      status = (error as Error).message
    }
    if (status !== 401) break
    await new Promise((resolveWait) => setTimeout(resolveWait, HEALTH_RETRY_MS))
  }
  if (origin === at) await failVerification(copyOf(mainCopy).healthFailed(status))
}

async function failVerification(reason: string) {
  const verifier = runner
  if (!verifier?.verifying) return false
  const left = await verifier.failed(reason, async () => {
    stopped = true
    await stopServer()
  })
  if (!left) announceOutcome()
  return left
}

const control = controlTarget(dataDir)
let owned: string | null = null
let connectedId: string | undefined
let connectedPid: number | null = null
let starting: Promise<void> | null = null

async function runCommand(action: string, extra: string[] = [], options: Record<string, string> = {}) {
  const path = mergePath(await loginPath(), process.env.PATH)
  const env = serverEnv({ ...process.env, DFS_CONSOLE_HOME: dataDir, PORT: port ? String(port) : undefined }, path)
  Object.assign(env, options)
  return new Promise<string>((resolve, reject) => {
    execFile(
      process.execPath,
      [join(layout.entry, '..', 'service.js'), 'desktop', action, ...extra],
      { windowsHide: true, cwd: layout.serverDir, env, timeout: 125000 },
      (error, stdout, stderr) => {
        if (error) reject(new Error(stderr.trim() || stdout.trim() || error.message))
        else resolve(stdout)
      },
    )
  })
}

function showMigration() {
  if (!window || origin || !window.webContents.getURL().startsWith('data:')) return
  try {
    const { instance, value } = JSON.parse(readFileSync(join(dataDir, PROGRESS), 'utf8'))
    if (instance && instance === localLock(dataDir)?.instanceId)
      window.webContents.send('dfs-migration', { ...progressText(value), done: value.done, total: value.total })
  } catch {}
}

async function startServer(inactive = false) {
  if (starting) return starting
  const watching = setInterval(showMigration, 100)
  starting = attach()
    .catch(async (error: Error) => {
      writeLog(error.message)
      if (!(await failVerification(error.message))) showDatabaseProblem(error.message, inactive)
    })
    .finally(() => {
      clearInterval(watching)
      starting = null
    })
  return starting
}

async function attach() {
  stopped = false
  problem = null
  const launchId = randomBytes(16).toString('hex')
  await runCommand('start', [], { DFS_DESKTOP_LAUNCH: launchId })
  const holder = localLock(dataDir)
  if (!holder) throw new Error(copyOf(mainCopy).disconnected)
  const info = await verifiedWorkspace(holder)
  if (!info) throw new Error(copyOf(mainCopy).disconnected)
  owned = selection.selected?.prefix ? null : ownedInstance(launchId, info)
  await connectTo(holder)
}

function disconnected() {
  const interrupted = takeServiceStop?.() ?? null
  server = null
  owned = null
  connectedPid = null
  connectedId = undefined
  busy = { running: 0, waiting: 0 }
  updateTray()
  origin = null
  if (!quitting && !stopped) {
    stopped = true
    void showMessage(disconnectText(interrupted))
    if (runner?.verifying) void failVerification(copyOf(mainCopy).disconnected)
  }
}

type LocalHolder = NonNullable<ReturnType<typeof localLock>>

const codexPlugin = codexPluginActions({
  run: (action) => runCommand('codex', [action, '--json', '--data', dataDir], { [LANGUAGE_ENV]: ambientLanguage() }),
  log: writeLog,
})

const verifiedWorkspace = workspaceVerifier(selection.selected, {
  workspace: () => callControl<LocalWorkspace>(control, '/workspace', { timeoutMs: 3000 }),
  verifyLegacy: async (signature) => {
    await runCommand('status', [], { DFS_DESKTOP_VERIFY: signature })
  },
})

async function observeService() {
  if (quitting || starting) return
  const holder = localLock(dataDir)
  if (connectedPid && (connectedPid !== holder?.pid || connectedId !== holder?.instanceId)) {
    server?.close()
    disconnected()
  }
  if (!stopped || !holder) return
  showMigration()
  if (!(await verifiedWorkspace(holder))) return
  if (!stopped || quitting || starting || localLock(dataDir)?.pid !== holder.pid) return
  starting = connectTo(holder)
    .catch(() => disconnected())
    .finally(() => {
      starting = null
    })
  await starting
}

async function connectTo(holder: LocalHolder) {
  stopped = false
  problem = null
  connectedPid = holder.pid
  connectedId = holder.instanceId
  port = holder.port
  if (selection.selected?.prefix) {
    onServerMessage({ type: 'ready', origin: `http://127.0.0.1:${port}` })
    return
  }
  const connection = await connectWindow(
    control,
    (message) => {
      if (isConsoleMessage(message)) onServerMessage(message)
    },
    () => {
      if (server !== connection) return
      disconnected()
    },
  )
  server = connection
  const current = updaterOf()
  if (current) connection.send({ type: 'update', state: publishedState(current.state) })
}

async function stopServer(force = false) {
  if (selection.selected?.prefix) return
  if (!connectedId) {
    if (localLock(dataDir)) throw new Error(copyOf(mainCopy).disconnected)
    return
  }
  await runCommand('stop', force ? ['--force'] : [], { DFS_DESKTOP_TARGET: connectedId })
  server?.close()
  server = null
  origin = null
}

function quitNow(force = false) {
  if (quitting) return
  quitting = true
  clientShell?.quit()
  uploads?.stop()
  updateTray()
  void (async () => {
    await starting
    if (keptForCodex() && (await callControl(control, '/on-demand', { body: { on: true } })).ok) return
    if ((owned && connectedId === owned && localLock(dataDir)?.instanceId === owned) || updaterOf()?.installsOnQuit())
      await stopServer(force)
    await installOnQuit()
  })()
    .catch((error: Error) => writeLog(error.message))
    .finally(() => {
      writeLog(copyOf(mainCopy).shellExit)
      app.exit(0)
    })
}

function keptForCodex() {
  return (
    owned !== null &&
    connectedId === owned &&
    !updaterOf()?.installsOnQuit() &&
    backgroundAllowed(dataDir) &&
    codexSessions(dataDir).length > 0
  )
}

async function installOnQuit() {
  if (!runner || runner.verifying) return
  try {
    await runner.installOnQuit()
  } catch (error) {
    writeLog(copyOf(mainCopy).updateFailed(error instanceof Error ? error.message : String(error)))
  }
}

function relaunch() {
  const appImage = process.env.APPIMAGE
  app.relaunch(appImage ? { execPath: appImage, args: process.argv.slice(1) } : undefined)
  app.exit(0)
}

function loadLanguage() {
  setAmbientLanguage(readLanguage(userDataDir, [...app.getPreferredSystemLanguages(), app.getLocale()]))
}

async function confirmQuit() {
  const holderId = owned ? localLock(dataDir)?.instanceId : undefined
  const checkedId = (holderId && holderId !== owned) || keptForCodex() ? null : owned
  const work = checkedId ? await askServerIdle() : []
  const warning = [
    quitWarning(checkedId ? busy : { running: 0, waiting: 0 }, (uploads?.pending ?? 0) + (clientShell?.pending ?? 0)),
    ...work.filter((r) => r !== 'turn' || !busy.running).map((r) => maintenanceBlockText(r)),
  ]
    .filter(Boolean)
    .join('\n')
  if (warning) {
    const { response } = await dialog.showMessageBox({
      type: 'warning',
      title: APP_NAME,
      message: warning,
      detail: copyOf(mainCopy).quitBody,
      buttons: [copyOf(mainCopy).quit, copyOf(mainCopy).cancel],
      defaultId: 1,
      cancelId: 1,
    })
    if (response !== 0) return
  }
  quitNow(Boolean(warning && checkedId && checkedId === owned))
}

function updateItems(): Electron.MenuItemConstructorOptions[] {
  const updater = updaterOf()
  const label = updater ? updateMenuLabel(updater.state) : null
  if (!updater || !label) return []
  const state = updater.state
  const click = state.release ? () => void showUpdate() : showUpdateSettings
  return [{ label, enabled: state.status !== 'downloading', click }, { type: 'separator' }]
}

function maintenanceItems(): Electron.MenuItemConstructorOptions[] {
  const state = maintenance?.active ? maintenance.state() : null
  if (!state || state.deferredNights < MAINTENANCE_NOTICE_NIGHTS || !state.lastBlock) return []
  const label = copyOf(mainCopy).maintenanceDeferred(state.deferredNights, maintenanceBlockText(state.lastBlock))
  return [{ label, click: showUpdateSettings }, { type: 'separator' }]
}

function showUpdateSettings() {
  showWindow()
  if (origin) void openPage(`${origin}/settings/updates`)
}

async function showUpdate() {
  const state = updaterOf()?.state
  const dialogInfo = state ? updateDialog(state, macFirstOpenNote()) : null
  if (!state || !dialogInfo) return
  const { response } = await dialog.showMessageBox({
    type: 'info',
    title: APP_NAME,
    message: dialogInfo.message,
    detail: dialogInfo.detail,
    buttons: dialogInfo.buttons,
    defaultId: 0,
    cancelId: 1,
  })
  if (response !== 0) return
  if (dialogInfo.action === 'install') await installUpdate()
  else if (dialogInfo.action === 'retry') void updaterOf()?.check({ manual: true })
  else if (state.release?.url) void shell.openExternal(state.release.url)
}

async function confirmUpdate(): Promise<{ force: boolean } | null> {
  const warning = updateWarning(busy, origin ? await askIdle() : [])
  if (!warning) return { force: false }
  const { response } = await dialog.showMessageBox({
    type: 'warning',
    title: APP_NAME,
    message: warning,
    detail: copyOf(mainCopy).updateBody,
    buttons: [copyOf(mainCopy).restartUpdate, copyOf(mainCopy).cancel],
    defaultId: 1,
    cancelId: 1,
  })
  return response === 0 ? { force: true } : null
}

async function installUpdate() {
  const current = runner
  if (!current?.canInstall() || quitting || confirmingUpdate) return
  confirmingUpdate = true
  const confirmed = await confirmUpdate().finally(() => {
    confirmingUpdate = false
  })
  if (!confirmed || quitting || !current.canInstall()) return
  quitting = true
  updateTray()
  writeLog(copyOf(mainCopy).updateStopping(current.updater?.state.release?.version))
  try {
    await stopServer(confirmed.force)
  } catch (error) {
    writeLog((error as Error).message)
    quitting = false
    updateTray()
    if (window?.isVisible()) dialog.showErrorBox(APP_NAME, (error as Error).message)
    return
  }
  let installed = false
  let failure: string | null = null
  try {
    installed = await current.install(true)
  } catch (error) {
    failure = error instanceof Error ? error.message : String(error)
  }
  if (installed) {
    app.exit(0)
    return
  }
  const message = failure ?? current.updater?.state.error ?? copyOf(mainCopy).noUpdate
  writeLog(copyOf(mainCopy).updateFailed(message))
  quitting = false
  updateTray()
  dialog.showErrorBox(copyOf(mainCopy).noUpdate, message)
  void showMessage(copyOf(mainCopy).starting)
  await startServer()
}

function announceOutcome() {
  const outcome = runner?.takeAnnouncement()
  if (!outcome) return
  void dialog.showMessageBox({
    type: outcome.kind === 'installed' ? 'info' : 'warning',
    title: APP_NAME,
    message: outcomeLine(outcome),
    detail: outcomeDetail(outcome),
  })
}

let loggedFailure: number | null = null

function onUpdate(state: UpdateState) {
  if (state.error) writeLog(copyOf(mainCopy).updateLog(state.error))
  const failure = state.check.failure
  if (failure && failure.at !== loggedFailure) {
    loggedFailure = failure.at
    writeLog(copyOf(mainCopy).updateLog(failureText(failure)))
  }
  server?.send({ type: 'update', state: publishedState(state) })
  updateTray()
  clientShell?.refresh()
}

async function askIdle(): Promise<IdleReason[]> {
  const reasons = await askServerIdle()
  return (uploads?.pending || clientShell?.pending) && !reasons.includes('upload') ? [...reasons, 'upload'] : reasons
}

function askServerIdle(): Promise<IdleReason[]> {
  const child = server
  if (!child || !origin) return Promise.resolve(['no-answer'])
  const id = ++idleQueries
  return new Promise((resolve) => {
    const timer = setTimeout(() => finish(['no-answer']), IDLE_ANSWER_MS)
    const finish = (reasons: IdleReason[]) => {
      clearTimeout(timer)
      idleWaiters.delete(id)
      resolve(reasons)
    }
    idleWaiters.set(id, finish)
    child.send({ type: 'idle-query', id })
  })
}

async function maintenanceInstall() {
  const current = runner
  if (!current?.canInstall() || quitting) return false
  quitting = true
  updateTray()
  writeLog(copyOf(mainCopy).updateStopping(current.updater?.state.release?.version))
  try {
    await stopServer()
  } catch (error) {
    writeLog((error as Error).message)
    quitting = false
    updateTray()
    if (window?.isVisible()) dialog.showErrorBox(APP_NAME, (error as Error).message)
    return false
  }
  let installed = false
  try {
    installed = await current.install(true)
  } catch (error) {
    writeLog(copyOf(mainCopy).updateFailed(error instanceof Error ? error.message : String(error)))
  }
  if (installed) {
    app.exit(0)
    return true
  }
  quitting = false
  updateTray()
  await startServer()
  return false
}

function startMaintenance(current: UpdateRunner) {
  maintenance?.stop()
  maintenance = null
  const updater = current.updater
  if (!updater || updater.state.mode === null) return
  maintenance = new Maintenance({
    settingsFile: join(userDataDir, UPDATE_SETTINGS_FILE),
    recordFile: join(userDataDir, MAINTENANCE_FILE),
    current: app.getVersion(),
    available: () => updater.state.mode === 'auto',
    pending: () => {
      const version = updater.state.release?.version
      return updater.installsOnQuit() && version && !current.verifying ? { version } : null
    },
    idle: askIdle,
    verify: async () => (await updater.verifyDownloaded()) !== null,
    install: maintenanceInstall,
    onChange: () => onUpdate(updater.state),
    onLog: writeLog,
    onStoreError: (message) => writeLog(copyOf(mainCopy).updateLog(message)),
  })
  maintenance.outcome(updater.state.outcome, false)
  maintenance.start()
}

function startUpdater() {
  runner?.updater?.stop()
  maintenance?.stop()
  maintenance = null
  runner = new UpdateRunner({
    managedService: Boolean(selection.selected?.prefix),
    port,
    dataDir,
    userDataDir,
    feed: updateFeed,
    keys: updateKeys,
    logFile,
    log: writeLog,
    onChange: onUpdate,
    onOutcome: (outcome) => maintenance?.outcome(outcome),
    onTimeout: (reason) => void failVerification(reason),
  })
  return runner
}

async function installedAtLaunch(current: UpdateRunner) {
  if (!current.launchInstallPending()) return false
  return current.launchInstall()
}

function startUploads() {
  if (uploads) {
    uploads.wake()
    return
  }
  uploads = hostUploads({
    userDataDir,
    origin: () => origin,
    window: () => window,
    show: showWindow,
    log: writeLog,
    onChange: () => {
      const labels = JSON.stringify(uploads?.trayItems().map((item) => item.label ?? '') ?? [])
      if (labels === uploadLabels) return
      uploadLabels = labels
      updateTray()
    },
  })
  uploads.start()
}

function trayMenu() {
  return Menu.buildFromTemplate([
    { label: copyOf(mainCopy).openConsole, click: reopenWindow },
    { label: copyOf(mainCopy).connections, click: openConnections },
    { type: 'separator' },
    ...(uploads?.trayItems() ?? []),
    ...(clientShell
      ?.trayItems()
      .map((item) => (item.label ? { ...item, label: copyOf(mainCopy).pairedUpload(item.label) } : item)) ?? []),
    ...updateItems(),
    ...maintenanceItems(),
    { label: busyLabel(busy), enabled: false },
    { label: copyOf(mainCopy).editionPort(localized(EDITION_NAMES[layout.edition]), port), enabled: false },
    { type: 'separator' },
    ...(uploads ? [uploads.keepAwakeItem(), { type: 'separator' as const }] : []),
    {
      label: quitting ? copyOf(mainCopy).quitting : copyOf(mainCopy).quit,
      enabled: !quitting,
      click: () => void confirmQuit(),
    },
  ])
}

function updateTray() {
  if (!tray) return
  const updater = updaterOf()
  const update = updater ? updateMenuLabel(updater.state) : null
  tray.setToolTip(copyOf(mainCopy).tooltip(APP_NAME, busyLabel(busy), update ? `\n${update.replace(/…$/, '')}` : ''))
  tray.setContextMenu(trayMenu())
}

function createTray() {
  const image = nativeImage.createFromPath(iconPath(process.platform === 'darwin' ? 'trayTemplate.png' : 'tray.png'))
  tray = new Tray(image)
  tray.on('click', reopenWindow)
  updateTray()
}

function reopenWindow() {
  showWindow()
  if (stopped || (selection.selected?.prefix && localLock(dataDir)?.pid !== connectedPid)) void startServer()
}

function startHost() {
  const restore = process.platform === 'darwin' && process.argv.includes(RESTORE_WINDOW_FLAG)
  app.on('second-instance', (_event, argv) => {
    if (isQuitRequest(argv)) quitNow()
    else reopenWindow()
  })
  if (!restore) app.on('activate', reopenWindow)
  app.on('before-quit', (event) => {
    if (quitting) return
    event.preventDefault()
    void confirmQuit()
  })
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => quitNow())
  void app.whenReady().then(async () => {
    loadLanguage()
    openLog()
    if (process.platform !== 'darwin') Menu.setApplicationMenu(null)
    const current = startUpdater()
    if (await installedAtLaunch(current)) {
      app.exit(0)
      return
    }
    current.updater?.start()
    startMaintenance(current)
    startConnections()
    createTray()
    createWindow(restore)
    if (restore) window?.once('ready-to-show', () => app.on('activate', reopenWindow))
    if (window?.webContents.isLoading())
      await new Promise<void>((resolve) => {
        const done = () => resolve()
        window?.webContents.once('did-stop-loading', done)
      })
    announceOutcome()
    setInterval(() => void observeService(), 1500).unref()
    await startServer(restore)
    await codexPlugin.refresh()
  })
}

function openConnections() {
  clientShell?.showList()
}

function startConnections() {
  clientShell = new ClientShell({
    appName: APP_NAME,
    version: app.getVersion(),
    appPath: app.getAppPath(),
    shellDir: __dirname,
    userDataDir,
    store: connections,
    uploadsChanged: updateTray,
    secureOrigins,
    notifyPermission,
    log: writeLog,
    relaunch,
    updates: {
      state: () => updaterOf()?.state ?? null,
      check: () => void updaterOf()?.check({ manual: true }),
      setMode: (next) => runner?.setMode(next),
      install: installUpdate,
      sessionEnd: () => runner?.markSessionEnd(),
    },
  })
}

function localActions(host: BrowserWindow) {
  allowFileReveal(
    host,
    () => origin,
    (file) => shell.showItemInFolder(file),
  )
  const contents = host.webContents
  handleFromPage(
    contents,
    () => origin,
    OPEN_CONNECTIONS,
    () => openConnections(),
  )
  handleFromPage(
    contents,
    () => origin,
    CODEX_PLUGIN,
    (value) => {
      if (value !== 'status' && (!host.isVisible() || !host.isFocused()))
        throw new Error(copyOf(mainCopy).codexUnfocused)
      return codexPlugin.act(value)
    },
  )
  handleFromPage(
    contents,
    () => origin,
    INSTALL_TOOL,
    (value) => {
      const at = origin
      const page = contents.getURL()
      const tool = installRequest(value, page)
      if (!at || !tool) return 'unavailable'
      if (!host.isVisible() || !host.isFocused()) return 'cancelled'
      const valid = () =>
        !host.isDestroyed() && host === window && host.isVisible() && at === origin && contents.getURL() === page
      return installTool(
        tool,
        dataDir,
        async () => {
          const response = await contents.session.fetch(`${at}/api/onboarding`, { redirect: 'error' })
          if (!response.ok) throw new Error()
          return (await response.json()).tools
        },
        loginPath,
        async (source, kind) => {
          if (!valid() || !host.isFocused()) return false
          const copy = copyOf(mainCopy)
          const name = {
            claude: 'Claude Code',
            codex: 'Codex',
            antigravity: 'Antigravity CLI',
            pi: 'Pi',
            git: 'Git',
            node: 'Node.js 24 + npm + npx',
            ffmpeg: 'FFmpeg',
            tailscale: 'Tailscale',
          }[tool]
          if (kind === 'occupied') {
            await dialog.showMessageBox(host, {
              type: 'warning',
              message: copy.toolOccupied(name),
              detail: copy.toolRecovery(join(dataDir, 'tools', tool)),
            })
            return valid()
          }
          const { response } = await dialog.showMessageBox(host, {
            type: 'question',
            message: kind === 'repair' ? copy.repairNode : copy.installTool(name, source),
            detail: {
              repair: copy.toolBackup,
              guide: copy.toolGuide,
              system: copy.toolSystem,
              private: tool === 'node' ? copy.toolNode : copy.toolAgent,
            }[kind],
            buttons: [copy.cancel, copy.toolContinue],
            defaultId: 0,
            cancelId: 0,
          })
          return response === 1 && valid()
        },
        (url) => shell.openExternal(url),
      )
    },
  )
}

if (process.argv.includes('--dfs-login')) {
  void runCommand(
    'start',
    process.argv.filter((arg) => arg.startsWith('--data=') || arg.startsWith('--port=')),
  ).then(
    () => app.exit(0),
    () => app.exit(1),
  )
} else if (!selection.selected && !isQuitRequest(process.argv)) {
  void app.whenReady().then(async () => {
    loadLanguage()
    const result = await dialog.showMessageBox({
      type: 'question',
      title: APP_NAME,
      message: selection.unavailable
        ? copyOf(mainCopy).missingData(selection.unavailable)
        : copyOf(mainCopy).chooseData,
      buttons: [...selection.choices.map((c) => c.dataDir), copyOf(mainCopy).cancel],
      cancelId: selection.choices.length,
      noLink: true,
    })
    const choice = selection.choices[result.response]
    if (choice) {
      selection.remember(choice)
      relaunch()
    } else app.exit(0)
  })
} else if (!takeShellLock(app, process.argv)) {
  app.exit(0)
} else {
  const launch = appImageWindowLaunch(dataDir, process.execPath, process.env, process.argv.slice(1))
  if (launch) {
    app.releaseSingleInstanceLock()
    app.relaunch(launch)
    app.exit(0)
  } else {
    app.on('window-all-closed', () => {})
    startHost()
  }
}
