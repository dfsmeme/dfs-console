import { appendFileSync, existsSync, readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { copyOf, setAmbientLanguage } from '@dfs/contracts'
import { app, dialog, Notification, protocol, shell } from 'electron'
import { directory, inside, location, plainFile, requirePublicKey } from '../../scripts/dev-files.ts'
import { ClientShell, connectionStore, secureOriginsOf } from '../client/shell.ts'
import { developmentCopy } from '../copy/client/development.ts'
import { mainCopy } from '../copy/main.ts'
import { readLanguage } from '../language.ts'
import { isQuitRequest, quitWarning, takeShellLock } from '../launch.ts'
import { NotifyPermission } from '../notify-permission.ts'
import { pageLoader, SCHEME } from './page.ts'
import { QuitFlow } from './quit.ts'
import { ClientSync, type Enrollment } from './sync.ts'

const name = 'DFS Console Dev'
const home = directory(location(join(homedir(), '.dfs-console-dev-client')), true)
const userDataDir = directory(join(home, 'desktop'), true)
const root = join(home, 'channel')
app.setName(name)
app.setPath('userData', userDataDir)
app.setPath('sessionData', userDataDir)
protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true } }])

function choose(): Enrollment | undefined {
  const copy = copyOf(developmentCopy)
  const [source] = dialog.showOpenDialogSync({ title: copy.source, properties: ['openDirectory'] }) ?? []
  if (!source) return
  const [file] = dialog.showOpenDialogSync({ title: copy.key, properties: ['openFile'] }) ?? []
  if (!file) return
  try {
    const path = directory(location(source))
    if (inside(path, realpathSync.native(file)) || plainFile(file).size > 128) throw new Error('Invalid key file')
    const publicKey = readFileSync(file, 'utf8').trim()
    requirePublicKey(publicKey)
    if (
      dialog.showMessageBoxSync({
        type: 'question',
        message: copy.confirm,
        detail: copy.detail(path, publicKey),
        buttons: [copy.start, copy.cancel],
        defaultId: 1,
        cancelId: 1,
      }) === 0
    )
      return { source: path, publicKey }
  } catch {
    dialog.showErrorBox(name, copy.invalid)
  }
}

function confirmQuit(client: ClientShell) {
  const message = quitWarning({ running: 0, waiting: 0 }, client.pending)
  return (
    !message ||
    dialog.showMessageBoxSync({
      type: 'warning',
      title: name,
      message,
      buttons: [copyOf(mainCopy).quit, copyOf(mainCopy).cancel],
      defaultId: 1,
      cancelId: 1,
    }) === 0
  )
}

function launch() {
  const store = connectionStore(userDataDir)
  const secureOrigins = secureOriginsOf(store)
  if (secureOrigins.length)
    app.commandLine.appendSwitch('unsafely-treat-insecure-origin-as-secure', secureOrigins.join(','))
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => app.quit())
  void app.whenReady().then(() => {
    setAmbientLanguage(readLanguage(userDataDir, [...app.getPreferredSystemLanguages(), app.getLocale()]))
    const version = app.getVersion()
    const log = (line: string) =>
      appendFileSync(join(home, 'desktop.log'), `[${new Date().toISOString()}] ${line}\n`, { mode: 0o600 })
    let sync: ClientSync
    const client: ClientShell = new ClientShell({
      appName: name,
      version,
      appPath: app.getAppPath(),
      shellDir: __dirname,
      userDataDir,
      store,
      secureOrigins,
      notifyPermission: new NotifyPermission({
        appId: 'com.dfs.console.dev',
        userDataDir,
        request: () => Notification.isSupported(),
        openUrl: (url) => shell.openExternal(url),
        log,
      }),
      log,
      relaunch: () => {
        app.relaunch()
        app.quit()
      },
      uploadsChanged: () => {},
      development: {
        state: () => sync.state(),
        title: (host, alias) => {
          const copy = copyOf(developmentCopy)
          const local = `${name} v${version} · ${sync.state().version ?? copy.builtIn}`
          return alias ? `${local} — ${host?.hostName ?? alias} · ${host?.version ?? copy.unavailable}` : local
        },
        menu: () => {
          const copy = copyOf(developmentCopy)
          const enrolled = existsSync(root)
          return {
            label: copy.menu,
            submenu: [
              {
                label: sync.running ? copy.stop : enrolled ? copy.start : copy.choose,
                enabled: sync.state().status !== 'stopping',
                click: () => {
                  if (sync.running) return void sync.stop()
                  const enrollment = enrolled ? undefined : choose()
                  if (enrolled || enrollment) sync.start(true, enrollment)
                },
              },
            ],
          }
        },
        ready: () => {
          if (existsSync(root)) sync.start(false)
        },
      },
    })
    sync = new ClientSync({ root, preview: pageLoader(client, __dirname), changed: () => client.updatesChanged() })
    const quit = new QuitFlow({
      confirm: () => confirmQuit(client),
      accept: () => client.quit(),
      running: () => sync.running,
      stop: () => sync.stop(),
      exit: () => app.exit(0),
    })
    app.on('before-quit', (event) => quit.beforeQuit(event))
    app.on('will-quit', (event) => quit.willQuit(event))
    app.on('activate', () => {
      if (!quit.accepted) client.show()
    })
    app.on('second-instance', (_event, argv) => {
      if (isQuitRequest(argv)) app.quit()
      else if (!quit.accepted) client.show()
    })
    client.show()
    if (store.lastOpenedId) void client.open(store.lastOpenedId)
  })
}

if (!takeShellLock(app, process.argv)) app.exit(0)
else launch()
