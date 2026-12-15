import { type ChildProcess, execFile, spawn } from 'node:child_process'
import { createWriteStream, mkdirSync, readFileSync, type WriteStream } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { copyOf, localized, setAmbientLanguage } from '@dfs/contracts'
import {
  type ConsoleToDesktop,
  DATABASE_EXIT_CODE,
  isConsoleMessage,
  loginShellArgs,
  macFirstOpenNote,
  parseLoginPath,
  type UpdateState,
} from '@dfs/contracts/desktop'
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
} from './launch.ts'
import { type DesktopMode, MODE_NAMES, readMode, writeMode } from './mode.ts'
import { UPDATE_CHECK_FILE } from './update-check.ts'
import {
  applyAppImage,
  failureText,
  feedAllowed,
  installKindOf,
  Updater,
  updateDialog,
  updateFailedCode,
  updateMenuLabel,
  updatePlatformOf,
  windowsInstallCommand,
} from './updates.ts'

const APP_NAME = 'DFS Console'
const APP_ID = 'com.dfs.console'
const windows = process.platform === 'win32'
const SHELL_TIMEOUT_MS = 5000
const STOP_TIMEOUT_MS = 15000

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
let updater: Updater | null = null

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
    stopped = true
    problem = copyOf(mainCopy).notOpened(message.message)
    showMessage(problem)
    showWindow()
    return
  }
  if (message.type === 'update-check') {
    void updater?.check({ manual: true })
    return
  }
  if (message.type === 'update-install') {
    void installUpdate()
    return
  }
  if (message.type === 'locked') {
    writeLog(message.message)
    stopped = true
    dialog.showErrorBox(copyOf(mainCopy).dataDirBusy, message.message)
    quitNow()
  }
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
  if (updater) child.send({ type: 'update', state: updater.state })
  child.on('exit', (code, signal) => {
    server = null
    writeLog(copyOf(mainCopy).serverExit(code, signal))
    if (quitting || stopped) return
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
  void stopServer().then(() => {
    writeLog(copyOf(mainCopy).shellExit)
    app.exit(0)
  })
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
  const label = updater ? updateMenuLabel(updater.state) : null
  if (!updater || !label) return []
  const state = updater.state
  const click = state.release ? () => void showUpdate() : showUpdateSettings
  return [{ label, enabled: state.status !== 'downloading', click }, { type: 'separator' }]
}

function showUpdateSettings() {
  showWindow()
  if (origin && window) void window.loadURL(`${origin}/settings/updates`)
}

async function showUpdate() {
  const state = updater?.state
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
  else if (state.release?.url) void shell.openExternal(state.release.url)
}

async function installUpdate() {
  const downloaded = updater?.downloaded
  const appImage = process.env.APPIMAGE
  if (!updater || !downloaded || (!appImage && !windows) || quitting) return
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
  writeLog(copyOf(mainCopy).updateStopping(updater.state.release?.version))
  await stopServer()
  if (windows) {
    installOnWindows(downloaded)
    return
  }
  if (!appImage) return
  let target: string
  try {
    target = applyAppImage({ appImage, current: updater.state.current, downloaded })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    writeLog(copyOf(mainCopy).updateFailed(message))
    quitting = false
    updateTray()
    dialog.showErrorBox(copyOf(mainCopy).noUpdate, message)
    showMessage(copyOf(mainCopy).starting)
    await startServer()
    return
  }
  writeLog(copyOf(mainCopy).updateSwapped(target))
  app.releaseSingleInstanceLock()
  spawn(target, process.argv.slice(1), { windowsHide: true, detached: true, stdio: 'ignore', env: process.env }).unref()
  app.exit(0)
}

async function updateNotApplied(message: string) {
  writeLog(copyOf(mainCopy).updateFailed(message))
  quitting = false
  updateTray()
  dialog.showErrorBox(copyOf(mainCopy).noUpdate, message)
  showMessage(copyOf(mainCopy).starting)
  await startServer()
}

function installOnWindows(installer: string) {
  const command = windowsInstallCommand({ installer, app: process.execPath, env: process.env })
  writeLog(copyOf(mainCopy).updateInstalling(installer))
  let child: ChildProcess
  try {
    child = spawn(command.file, command.args, { detached: true, stdio: 'ignore', windowsHide: true })
  } catch (error) {
    void updateNotApplied(error instanceof Error ? error.message : String(error))
    return
  }
  child.once('error', (error) => void updateNotApplied(error.message))
  child.once('spawn', () => {
    child.unref()
    app.releaseSingleInstanceLock()
    app.exit(0)
  })
}

function reportFailedUpdate() {
  const code = updateFailedCode(process.argv)
  if (code === null) return
  const message = copyOf(mainCopy).updateNotInstalled(code)
  writeLog(message)
  void dialog.showMessageBox({ type: 'warning', title: APP_NAME, message })
}

let loggedFailure: number | null = null

function onUpdate(state: UpdateState) {
  if (state.error) writeLog(copyOf(mainCopy).updateLog(state.error))
  const failure = state.check.failure
  if (failure && failure.at !== loggedFailure) {
    loggedFailure = failure.at
    writeLog(copyOf(mainCopy).updateLog(failureText(failure)))
  }
  if (server?.connected) server.send({ type: 'update', state })
  updateTray()
}

function startUpdater() {
  if (!updateFeed) return
  if (!feedAllowed(updateFeed)) {
    writeLog(copyOf(mainCopy).badFeed(updateFeed))
    return
  }
  updater = new Updater({
    current: app.getVersion(),
    feed: updateFeed,
    platform: updatePlatformOf(process.platform),
    arch: process.arch,
    install: installKindOf(process.platform, process.env),
    dir: join(dataDir, 'desktop', 'updates'),
    fetch: (url, init) => fetch(url, init),
    store: join(userDataDir, UPDATE_CHECK_FILE),
    onChange: onUpdate,
    onStoreError: (message) => writeLog(copyOf(mainCopy).updateLog(message)),
  })
  updater.start()
}

function trayMenu() {
  return Menu.buildFromTemplate([
    { label: copyOf(mainCopy).openConsole, click: showWindow },
    { type: 'separator' },
    ...updateItems(),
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
    startUpdater()
    createTray()
    createWindow()
    reportFailedUpdate()
    await startServer()
  })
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
    chooseHost: () => {
      app.off('second-instance', onSecondInstance)
      app.off('activate', showClient)
      for (const signal of ['SIGINT', 'SIGTERM'] as const) process.off(signal, quitClient)
      startHost()
    },
  })
  const showClient = () => client.show()
  const quitClient = () => app.quit()
  const onSecondInstance = (_event: Electron.Event, argv: string[]) => {
    if (isQuitRequest(argv)) quitClient()
    else showClient()
  }
  app.on('second-instance', onSecondInstance)
  app.on('activate', showClient)
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, quitClient)
  void app.whenReady().then(() => {
    loadLanguage()
    openLog()
    writeLog(choose ? copyOf(mainCopy).firstOpen : copyOf(mainCopy).clientOpen)
    client.start(choose)
  })
}

if (!app.requestSingleInstanceLock() || isQuitRequest(process.argv)) {
  app.exit(0)
} else {
  app.on('window-all-closed', () => {})
  if (mode === 'host') startHost()
  else startClient(mode === null)
}
