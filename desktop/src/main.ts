import { type ChildProcess, execFile, spawn } from 'node:child_process'
import { createWriteStream, mkdirSync, readFileSync, type WriteStream } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { copyOf, localized, setAmbientLanguage } from '@dfs/contracts'
import {
  type ConsoleToDesktop,
  DATABASE_EXIT_CODE,
  type IdleReason,
  isConsoleMessage,
  loginShellArgs,
  MAINTENANCE_NOTICE_NIGHTS,
  macFirstOpenNote,
  maintenanceBlockText,
  parseLoginPath,
  type UpdateState,
} from '@dfs/contracts/desktop'
import { failureText } from '@dfs/updater/errors'
import { MAINTENANCE_FILE, Maintenance } from '@dfs/updater/maintenance'
import { app, BrowserWindow, dialog, Menu, nativeImage, session, shell, Tray } from 'electron'
import { ClientShell, connectionStore, secureOriginsOf } from './client/shell.ts'
import { mainCopy } from './copy/main.ts'
import { opensExternally } from './external.ts'
import { readLanguage, writeLanguage } from './language.ts'
import {
  type Busy,
  busyLabel,
  crashMessage,
  type DesktopManifest,
  dataDirOf,
  EDITION_NAMES,
  isQuitRequest,
  LOCKED_EXIT_CODE,
  mergePath,
  portOf,
  quitWarning,
  serverEnv,
  serverLayout,
  updateFeedOf,
  updateKeysOf,
} from './launch.ts'
import { type DesktopMode, MODE_NAMES, readMode, writeMode } from './mode.ts'
import { outcomeDetail, outcomeLine, UpdateRunner } from './update-runner.ts'
import { UPDATE_SETTINGS_FILE } from './update-settings.ts'
import { updateDialog, updateMenuLabel } from './updates.ts'

const APP_NAME = 'DFS Console'
const APP_ID = 'com.dfs.console'
const windows = process.platform === 'win32'
const SHELL_TIMEOUT_MS = 5000
const STOP_TIMEOUT_MS = 15000
const HEALTH_RETRY_MS = 1000

const dataDir = dataDirOf(process.env, homedir())
const port = portOf(process.env)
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
const mode = readMode(userDataDir, dataDir)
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

let window: BrowserWindow | null = null
let tray: Tray | null = null
let server: ChildProcess | null = null
let origin: string | null = null
let busy: Busy = { running: 0, waiting: 0 }
let quitting = false
let stopped = false
let problem: string | null = null
let runner: UpdateRunner | null = null
let clientShell: ClientShell | null = null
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

function createWindow() {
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
  window.once('ready-to-show', () => window?.show())
  window.on('close', (event) => {
    if (quitting) return
    event.preventDefault()
    window?.hide()
  })
  window.on('session-end', () => runner?.markSessionEnd())
  window.on('closed', () => {
    window = null
  })
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (origin && url.startsWith(origin)) return { action: 'allow' }
    if (opensExternally(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event, url) => {
    if (origin && url.startsWith(origin)) return
    event.preventDefault()
    if (opensExternally(url)) void shell.openExternal(url)
  })
  if (origin) void openConsole()
  else showMessage(problem ?? copyOf(mainCopy).starting)
}

function escapeHtml(text: string) {
  return text.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`)
}

function messagePage(text: string) {
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>${APP_NAME}</title>
<style>:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:grid;place-items:center;font:15px/1.7 system-ui,sans-serif;background:Canvas;color:CanvasText}p{max-width:42rem;padding:0 24px;white-space:pre-wrap}</style>
<body><p>${escapeHtml(text)}</p></body></html>`
}

function showMessage(text: string) {
  void window?.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(messagePage(text))}`)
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
    await window.loadURL(`${origin}/`)
    return
  }
  server?.send?.({ type: 'pair' })
}

function onServerMessage(message: ConsoleToDesktop) {
  if (message.type === 'ready') {
    origin = message.origin
    writeLog(copyOf(mainCopy).serverReady(origin))
    void openConsole()
    if (runner?.verifying) void checkHealth(origin)
    return
  }
  if (message.type === 'pair') {
    void window?.loadURL(`${origin}/pair#token=${message.code}`)
    return
  }
  if (message.type === 'language') {
    setAmbientLanguage(message.language)
    writeLanguage(userDataDir, message.language)
    updateTray()
    return
  }
  if (message.type === 'busy') {
    busy = { running: message.running, waiting: message.waiting }
    updateTray()
    return
  }
  if (message.type === 'switch-to-client') {
    void switchToClient()
    return
  }
  if (message.type === 'database') {
    writeLog(message.message)
    if (runner?.verifying) {
      const verifier = runner
      stopped = true
      void verifier.failed(copyOf(mainCopy).databaseFailed(message.message), stopServer).then((left) => {
        if (left) return
        announceOutcome()
        showDatabaseProblem(message.message)
      })
      return
    }
    showDatabaseProblem(message.message)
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
  if (message.type === 'locked') {
    writeLog(message.message)
    stopped = true
    dialog.showErrorBox(copyOf(mainCopy).dataDirBusy, message.message)
    quitNow()
  }
}

function showDatabaseProblem(text: string) {
  stopped = true
  problem = copyOf(mainCopy).notOpened(text)
  showMessage(problem)
  showWindow()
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

async function startServer() {
  const path = mergePath(await loginPath(), process.env.PATH)
  const child = spawn(process.execPath, [layout.entry], {
    windowsHide: true,
    cwd: layout.serverDir,
    env: serverEnv({ ...process.env, PORT: String(port) }, path),
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  })
  server = child
  writeLog(copyOf(mainCopy).serverStart(localized(EDITION_NAMES[layout.edition]), layout.entry, port, dataDir))
  child.stdout?.on('data', (chunk: Buffer) => log?.write(chunk))
  child.stderr?.on('data', (chunk: Buffer) => log?.write(chunk))
  child.on('message', (message) => {
    if (isConsoleMessage(message)) onServerMessage(message)
  })
  const current = updaterOf()
  if (current) child.send({ type: 'update', state: publishedState(current.state) })
  child.on('exit', (code, signal) => {
    server = null
    writeLog(copyOf(mainCopy).serverExit(code, signal))
    if (quitting || stopped) return
    if (runner?.verifying) {
      void failVerification(copyOf(mainCopy).serverExited(signal ?? code)).then((left) => {
        if (!left) void onCrash(code, signal)
      })
      return
    }
    if (code === LOCKED_EXIT_CODE || code === DATABASE_EXIT_CODE) return
    void onCrash(code, signal)
  })
}

async function onCrash(code: number | null, signal: string | null) {
  origin = null
  const { response } = await dialog.showMessageBox({
    type: 'error',
    title: APP_NAME,
    message: crashMessage(code, signal, logFile),
    buttons: [copyOf(mainCopy).restart, copyOf(mainCopy).quit],
    defaultId: 0,
    cancelId: 1,
  })
  if (response === 0) {
    showMessage(copyOf(mainCopy).starting)
    await startServer()
  } else quitNow()
}

function stopServer(): Promise<void> {
  const child = server
  if (!child || child.exitCode !== null) return Promise.resolve()
  return new Promise((resolveStop) => {
    const timer = setTimeout(() => child.kill('SIGKILL'), STOP_TIMEOUT_MS)
    child.once('exit', () => {
      clearTimeout(timer)
      resolveStop()
    })
    if (windows && child.connected) child.disconnect()
    else child.kill('SIGTERM')
  })
}

function quitNow() {
  if (quitting) return
  quitting = true
  updateTray()
  void stopServer()
    .then(() => installOnQuit())
    .then(() => {
      writeLog(copyOf(mainCopy).shellExit)
      app.exit(0)
    })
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

function setMode(next: DesktopMode) {
  writeMode(userDataDir, next)
  writeLog(copyOf(mainCopy).modeChanged(localized(MODE_NAMES[next])))
}

async function switchToClient() {
  const warning = quitWarning(busy)
  const options = {
    type: 'question' as const,
    title: APP_NAME,
    message: copyOf(mainCopy).toClientTitle,
    detail: [warning, copyOf(mainCopy).toClientBody].filter(Boolean).join('\n'),
    buttons: [copyOf(mainCopy).toClient, copyOf(mainCopy).cancel],
    defaultId: 1,
    cancelId: 1,
  }
  showWindow()
  const { response } = window ? await dialog.showMessageBox(window, options) : await dialog.showMessageBox(options)
  if (response !== 0 || quitting) return
  setMode('client')
  quitting = true
  updateTray()
  await stopServer()
  relaunch()
}

async function confirmQuit() {
  const warning = quitWarning(busy)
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
  quitNow()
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
  if (origin && window) void window.loadURL(`${origin}/settings/updates`)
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

async function installUpdate() {
  const current = runner
  if (!current?.canInstall() || quitting) return
  if (busy.running) {
    const { response } = await dialog.showMessageBox({
      type: 'warning',
      title: APP_NAME,
      message: copyOf(mainCopy).updateBusy(busy.running),
      detail: copyOf(mainCopy).updateBusyDetail,
      buttons: [copyOf(mainCopy).restartUpdate, copyOf(mainCopy).cancel],
      defaultId: 1,
      cancelId: 1,
    })
    if (response !== 0) return
  }
  quitting = true
  updateTray()
  writeLog(copyOf(mainCopy).updateStopping(current.updater?.state.release?.version))
  await stopServer()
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
  showMessage(copyOf(mainCopy).starting)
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
  if (server?.connected) server.send({ type: 'update', state: publishedState(state) })
  updateTray()
  clientShell?.updatesChanged()
}

function askIdle(): Promise<IdleReason[]> {
  const child = server
  if (!child?.connected || !origin) return Promise.resolve(['no-answer'])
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
  await stopServer()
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
  if (current.role !== 'host' || !updater || updater.state.mode === null) return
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

function startUpdater(role: 'host' | 'client') {
  runner?.updater?.stop()
  maintenance?.stop()
  maintenance = null
  runner = new UpdateRunner({
    role,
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

function trayMenu() {
  return Menu.buildFromTemplate([
    { label: copyOf(mainCopy).openConsole, click: showWindow },
    { type: 'separator' },
    ...updateItems(),
    ...maintenanceItems(),
    { label: busyLabel(busy), enabled: false },
    { label: copyOf(mainCopy).editionPort(localized(EDITION_NAMES[layout.edition]), port), enabled: false },
    { type: 'separator' },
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
  const image = nativeImage.createFromPath(iconPath('tray.png'))
  tray = new Tray(image)
  tray.on('click', showWindow)
  updateTray()
}

function startHost() {
  app.on('second-instance', (_event, argv) => {
    if (isQuitRequest(argv)) quitNow()
    else showWindow()
  })
  app.on('activate', showWindow)
  app.on('before-quit', (event) => {
    if (quitting) return
    event.preventDefault()
    void confirmQuit()
  })
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, quitNow)
  void app.whenReady().then(async () => {
    loadLanguage()
    openLog()
    if (process.platform !== 'darwin') Menu.setApplicationMenu(null)
    const current = runner?.role === 'host' ? runner : startUpdater('host')
    if (await installedAtLaunch(current)) {
      app.exit(0)
      return
    }
    current.updater?.start()
    startMaintenance(current)
    createTray()
    createWindow()
    announceOutcome()
    await startServer()
  })
}

async function installClientNow() {
  const current = runner
  if (!current?.canInstall()) return
  let failure: string | null = null
  try {
    if (await current.install(true)) {
      app.exit(0)
      return
    }
  } catch (error) {
    failure = error instanceof Error ? error.message : String(error)
  }
  const message = failure ?? current.updater?.state.error ?? copyOf(mainCopy).noUpdate
  writeLog(copyOf(mainCopy).updateFailed(message))
  dialog.showErrorBox(copyOf(mainCopy).noUpdate, message)
}

function startClient(choose: boolean) {
  const client = new ClientShell({
    appName: APP_NAME,
    version: app.getVersion(),
    appPath: app.getAppPath(),
    shellDir: __dirname,
    userDataDir,
    store: connections,
    secureOrigins,
    log: writeLog,
    setMode,
    relaunch,
    updates: {
      state: () => updaterOf()?.state ?? null,
      label: () => {
        const updater = updaterOf()
        return updater ? updateMenuLabel(updater.state) : null
      },
      check: () => void updaterOf()?.check({ manual: true }),
      setMode: (next) => runner?.setMode(next),
      install: installClientNow,
      sessionEnd: () => runner?.markSessionEnd(),
    },
    chooseHost: () => {
      app.off('second-instance', onSecondInstance)
      app.off('activate', showClient)
      for (const signal of ['SIGINT', 'SIGTERM'] as const) process.off(signal, quitClient)
      app.off('will-quit', onWillQuit)
      clientShell = null
      startHost()
    },
  })
  const showClient = () => client.show()
  const quitClient = () => app.quit()
  const onSecondInstance = (_event: Electron.Event, argv: string[]) => {
    if (isQuitRequest(argv)) quitClient()
    else showClient()
  }
  let leaving = false
  const onWillQuit = (event: Electron.Event) => {
    if (leaving) return
    leaving = true
    event.preventDefault()
    const current = runner
    void (current ? current.installOnQuit() : Promise.resolve(false))
      .catch((error: unknown) => {
        writeLog(copyOf(mainCopy).updateFailed(error instanceof Error ? error.message : String(error)))
      })
      .finally(() => {
        writeLog(copyOf(mainCopy).shellExit)
        app.exit(0)
      })
  }
  clientShell = client
  app.on('second-instance', onSecondInstance)
  app.on('activate', showClient)
  app.on('will-quit', onWillQuit)
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, quitClient)
  void app.whenReady().then(async () => {
    loadLanguage()
    openLog()
    writeLog(choose ? copyOf(mainCopy).firstOpen : copyOf(mainCopy).clientOpen)
    const current = startUpdater('client')
    if (await installedAtLaunch(current)) {
      app.exit(0)
      return
    }
    current.updater?.start()
    client.start(choose)
    client.onUiReady(() => {
      current.verified()
      announceOutcome()
    })
  })
}

if (!app.requestSingleInstanceLock() || isQuitRequest(process.argv)) {
  app.exit(0)
} else {
  app.on('window-all-closed', () => {})
  if (mode === 'host') startHost()
  else startClient(mode === null)
}
