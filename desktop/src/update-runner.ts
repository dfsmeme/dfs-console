import { type ChildProcess, spawn } from 'node:child_process'
import { accessSync, constants, rmSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { copyOf } from '@dfs/contracts'
import type { UpdateMode, UpdateOutcome, UpdateState } from '@dfs/contracts/desktop'
import { UPDATE_CHECK_FILE } from '@dfs/updater/check-record'
import type { DataVerdict } from '@dfs/updater/data'
import { type TrustedKey, trustedKey } from '@dfs/updater/envelope'
import type { Updater } from '@dfs/updater/updater'
import { readInventory, requireDatabases, rollbackCheck, withInstallSnapshot } from '@dfs/updater/upgrade'
import { app, BrowserWindow } from 'electron'
import { mainCopy } from './copy/main.ts'
import {
  INSTALL_FILE,
  INSTALL_RESULT_FILE,
  type InstallFile,
  type InstallRecord,
  keepLeftover,
  powerShellCommand,
  readInstallFile,
  readInstallResult,
  removeLeftovers,
  removePrevious,
  replacementTarget,
  rollbackAppImage,
  startupCase,
  swapAppImage,
  VERIFY_TIMEOUT_MS,
  windowsInstallScript,
  windowsPreviousOf,
  windowsRollbackScript,
  writeInstallFile,
} from './update-install.ts'
import { UPDATE_SETTINGS_FILE } from './update-settings.ts'
import { desktopUpdater, feedAllowed, installKindOf, packageKindOf, updatePlatformOf } from './updates.ts'

export interface RunnerOptions {
  managedService: boolean
  dataDir: string
  port: number
  userDataDir: string
  feed: string | null
  keys: readonly string[]
  logFile: string
  log: (line: string) => void
  onChange: (state: UpdateState) => void
  onOutcome?: (outcome: UpdateOutcome) => void
  onTimeout?: (reason: string) => void
}

type Spawn = (file: string, args: string[]) => ChildProcess

const detached: Spawn = (file, args) =>
  spawn(file, args, { detached: true, stdio: 'ignore', windowsHide: true, env: process.env })

export class UpdateRunner {
  readonly #options: RunnerOptions
  readonly #installFile: string
  readonly #resultFile: string
  readonly #windows = process.platform === 'win32'
  #file: InstallFile
  #verifying: InstallRecord | null = null
  #verifyTimer: NodeJS.Timeout | null = null
  #sessionEnding = false
  #announce: UpdateOutcome | null = null
  updater: Updater | null = null

  constructor(options: RunnerOptions) {
    this.#options = options
    this.#installFile = join(options.userDataDir, INSTALL_FILE)
    this.#resultFile = join(options.userDataDir, INSTALL_RESULT_FILE)
    this.#file = readInstallFile(this.#installFile)
    this.#startup()
    this.#createUpdater()
  }

  get verifying() {
    return this.#verifying !== null
  }

  takeAnnouncement() {
    const outcome = this.#announce
    this.#announce = null
    return outcome
  }

  markSessionEnd() {
    this.#sessionEnding = true
  }

  #save() {
    try {
      writeInstallFile(this.#installFile, this.#file)
    } catch (error) {
      this.#options.log(copyOf(mainCopy).updateLog((error as Error).message))
    }
  }

  #outcome(outcome: UpdateOutcome, announce: boolean) {
    this.#file.outcome = outcome
    if (announce) this.#announce = outcome
    this.updater?.setOutcome(outcome)
    this.#options.log(copyOf(mainCopy).updateLog(outcomeLine(outcome)))
    this.#options.onOutcome?.(outcome)
  }

  #startup() {
    const current = app.getVersion()
    const result = readInstallResult(this.#resultFile)
    const found = startupCase(this.#file.record, current, result)
    if (found.kind === 'verify') {
      this.#verifying = found.record
      this.#verifyTimer = setTimeout(() => {
        const reason = copyOf(mainCopy).verifyTimeout
        if (this.#options.onTimeout) this.#options.onTimeout(reason)
        else void this.failed(reason)
      }, VERIFY_TIMEOUT_MS)
      return
    }
    if (found.kind === 'not-installed') {
      const code = found.code
      this.#file.record = null
      this.#file.skip = found.record.to
      this.#outcome(
        {
          kind: 'not-installed',
          from: found.record.from,
          to: found.record.to,
          at: Date.now(),
          reason: code === '-2' ? copyOf(mainCopy).backupFailed : copyOf(mainCopy).installerCode(code ?? '?'),
          backups: null,
          log: this.#options.logFile,
        },
        true,
      )
      rmSync(this.#resultFile, { force: true })
      this.#save()
      return
    }
    if (found.kind === 'stale') {
      this.#file.record = null
      rmSync(this.#resultFile, { force: true })
      this.#save()
    }
    if (this.#file.outcome && this.#file.outcome.to !== current && this.#file.outcome.from !== current) {
      this.#file.outcome = null
      this.#save()
    }
    if (this.#file.announce && this.#file.outcome) {
      this.#announce = this.#file.outcome
      this.#file.announce = false
      this.#save()
    }
  }

  verified() {
    const record = this.#verifying
    if (!record) return
    if (!this.#options.managedService) {
      const state = readInventory(this.#options.dataDir)
      if (!state || state.release !== record.to || state.pending) throw new Error(copyOf(mainCopy).disconnected)
      requireDatabases(this.#options.dataDir, record.databases)
    }
    this.#verifying = null
    if (this.#verifyTimer) clearTimeout(this.#verifyTimer)
    this.#verifyTimer = null
    try {
      removePrevious(record)
    } catch (error) {
      this.#options.log(copyOf(mainCopy).updateLog((error as Error).message))
    }
    removeLeftovers(this.#file)
    this.#file.record = null
    this.#file.skip = null
    rmSync(this.#resultFile, { force: true })
    this.#outcome(
      { kind: 'installed', from: record.from, to: record.to, at: Date.now(), reason: null, backups: null, log: null },
      false,
    )
    this.#save()
  }

  async failed(reason: string, stop?: () => Promise<void>) {
    const record = this.#verifying
    if (!record) return false
    this.#verifying = null
    if (this.#verifyTimer) clearTimeout(this.#verifyTimer)
    this.#verifyTimer = null
    const verdict = (): DataVerdict => {
      if (this.#options.managedService) return { compatible: true, newer: [], missing: [], unreadable: [] }
      try {
        return rollbackCheck(this.#options.dataDir, record.databases)
      } catch {
        return { compatible: false, unreadable: [this.#options.dataDir], missing: [], newer: [] }
      }
    }
    let data = verdict()
    if (data.compatible) {
      try {
        await stop?.()
        data = verdict()
      } catch (error) {
        data = { compatible: false, unreadable: [(error as Error).message], missing: [], newer: [] }
      }
    }
    this.#options.log(copyOf(mainCopy).verifyFailedLog(record.to, reason, dataNote(data)))
    const backups = join(this.#options.dataDir, 'backups')
    if (!data.compatible) {
      keepLeftover(this.#file, record.previous)
      this.#file.record = null
      this.#outcome(
        {
          kind: 'kept-new',
          from: record.from,
          to: record.to,
          at: Date.now(),
          reason: copyOf(mainCopy).reasons(reason, dataNote(data)),
          backups,
          log: this.#options.logFile,
        },
        true,
      )
      this.#save()
      return false
    }
    this.#file.record = null
    this.#file.skip = record.to
    this.#file.outcome = {
      kind: 'rolled-back',
      from: record.from,
      to: record.to,
      at: Date.now(),
      reason,
      backups: null,
      log: this.#options.logFile,
    }
    this.#file.announce = true
    this.#save()
    try {
      if (record.kind === 'appimage') {
        const restored = rollbackAppImage(record)
        app.releaseSingleInstanceLock()
        detached(restored, process.argv.slice(1)).unref()
      } else {
        const command = powerShellCommand(windowsRollbackScript({ app: record.app, pid: process.pid }), process.env)
        app.releaseSingleInstanceLock()
        detached(command.file, command.args).unref()
      }
    } catch (error) {
      this.#options.log(copyOf(mainCopy).updateLog((error as Error).message))
      keepLeftover(this.#file, record.previous)
      this.#file.outcome = {
        ...this.#file.outcome,
        kind: 'kept-new',
        reason: copyOf(mainCopy).reasons(reason, (error as Error).message),
      }
      this.#announce = this.#file.outcome
      this.#file.announce = false
      this.updater?.setOutcome(this.#file.outcome)
      this.#save()
      return false
    }
    app.exit(0)
    return true
  }

  #createUpdater() {
    const { feed, log } = this.#options
    if (!feed) return
    if (!feedAllowed(feed)) {
      log(copyOf(mainCopy).badFeed(feed))
      return
    }
    let keys: TrustedKey[]
    try {
      keys = this.#options.keys.map(trustedKey)
    } catch {
      keys = []
    }
    if (!keys.length) {
      log(copyOf(mainCopy).noUpdateKeys)
      return
    }
    const appImage = process.env.APPIMAGE
    this.updater = desktopUpdater({
      current: app.getVersion(),
      feed,
      platform: updatePlatformOf(process.platform),
      arch: process.arch,
      install: installKindOf(process.platform, process.env),
      kind: packageKindOf(process.platform, process.env),
      keys,
      settings: join(this.#options.userDataDir, UPDATE_SETTINGS_FILE),
      dir: join(this.#options.dataDir, 'desktop', 'updates'),
      fetch: (url, init) => fetch(url, init),
      store: join(this.#options.userDataDir, UPDATE_CHECK_FILE),
      backups: join(this.#options.dataDir, 'backups'),
      recovery: copyOf(mainCopy).recoveryUrl,
      folderWritable: () => (appImage ? unwritable(dirname(appImage)) : null),
      skip: this.#file.skip,
      outcome: this.#file.outcome,
      onChange: this.#options.onChange,
      onStoreError: (message) => log(copyOf(mainCopy).updateLog(message)),
      onLog: (message) => log(copyOf(mainCopy).updateLog(message)),
    })
  }

  setMode(mode: UpdateMode) {
    this.updater?.setMode(mode)
  }

  #record(
    kind: InstallRecord['kind'],
    appPath: string,
    target: string,
    previous: string,
    databases: Record<string, number>,
  ): InstallRecord {
    const updater = this.updater
    return {
      from: app.getVersion(),
      to: updater?.state.release?.version ?? '',
      at: Date.now(),
      kind,
      app: appPath,
      target,
      previous,
      databases,
    }
  }

  canInstall() {
    return Boolean(this.updater?.downloaded && (this.#windows || process.env.APPIMAGE))
  }

  async installOnQuit() {
    const updater = this.updater
    if (!updater?.installsOnQuit()) return false
    if (this.#windows && this.#sessionEnding) return false
    return this.install(false)
  }

  async install(relaunch: boolean): Promise<boolean> {
    const updater = this.updater
    if (!updater || !this.canInstall()) return false
    const file = await updater.verifyDownloaded()
    if (!file) return false
    const appImage = process.env.APPIMAGE
    const version = updater.state.release?.version ?? ''
    const install = async (databases: Record<string, number>) => {
      if (this.#windows) {
        const record = this.#record(
          'windows',
          process.execPath,
          process.execPath,
          windowsPreviousOf(process.execPath),
          databases,
        )
        rmSync(this.#resultFile, { force: true })
        this.#file.record = record
        writeInstallFile(this.#installFile, this.#file)
        const script = windowsInstallScript({
          installer: file,
          app: process.execPath,
          result: this.#resultFile,
          pid: process.pid,
          relaunch,
        })
        const command = powerShellCommand(script, process.env)
        this.#options.log(copyOf(mainCopy).updateInstalling(file))
        try {
          await new Promise<void>((resolveSpawn, rejectSpawn) => {
            const child = detached(command.file, command.args)
            child.once('error', rejectSpawn)
            child.once('spawn', () => {
              child.unref()
              resolveSpawn()
            })
          })
        } catch (error) {
          this.#file.record = null
          this.#save()
          throw error
        }
        app.releaseSingleInstanceLock()
        return true
      }
      if (!appImage) return false
      const target = replacementTarget(appImage, app.getVersion(), basename(file))
      this.#file.record = this.#record('appimage', appImage, target, `${appImage}.previous`, databases)
      writeInstallFile(this.#installFile, this.#file)
      swapAppImage({ appImage, current: app.getVersion(), downloaded: file })
      this.#options.log(
        relaunch ? copyOf(mainCopy).updateSwapped(target) : copyOf(mainCopy).updateSwappedOnQuit(target),
      )
      if (relaunch) {
        app.releaseSingleInstanceLock()
        detached(target, process.argv.slice(1)).unref()
      }
      return true
    }
    if (this.#options.managedService) return install({})
    return withInstallSnapshot(this.#options.dataDir, this.#options.port, version, ({ databases }) =>
      install(databases),
    )
  }

  launchInstallPending() {
    if (!this.#windows) return null
    return this.updater?.pendingInstall() ?? null
  }

  async launchInstall() {
    const updater = this.updater
    if (!updater) return false
    const version = updater.state.release?.version ?? ''
    const splash = new BrowserWindow({
      width: 360,
      height: 120,
      frame: false,
      resizable: false,
      show: false,
      center: true,
      webPreferences: { sandbox: true, contextIsolation: true },
    })
    const text = copyOf(mainCopy).updatingTo(version)
    void splash.loadURL(
      `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><meta charset="utf-8"><style>:root{color-scheme:light dark}body{margin:0;height:100vh;display:grid;place-items:center;font:15px system-ui,sans-serif;background:Canvas;color:CanvasText}</style><body>${text.replace(/[&<>]/g, '')}</body>`)}`,
    )
    splash.once('ready-to-show', () => splash.show())
    const ready = await updater.prepareLaunchInstall()
    if (!ready) {
      splash.destroy()
      return false
    }
    try {
      const installed = await this.install(true)
      if (!installed) splash.destroy()
      return installed
    } catch (error) {
      this.#options.log(copyOf(mainCopy).updateFailed((error as Error).message))
      splash.destroy()
      return false
    }
  }
}

function unwritable(dir: string) {
  try {
    accessSync(dir, constants.W_OK)
    return null
  } catch {
    return dir
  }
}

export function dataNote(data: DataVerdict) {
  const copy = copyOf(mainCopy)
  const parts = [
    data.newer.length ? copy.dataNewer(data.newer.join(', ')) : null,
    data.missing.length ? copy.dataMissing(data.missing.join(', ')) : null,
    data.unreadable.length ? copy.dataUnreadable(data.unreadable.join(', ')) : null,
  ].filter(Boolean)
  return parts.length ? parts.join(copy.reasonSeparator) : copy.dataSame
}

export function outcomeLine(outcome: UpdateOutcome) {
  const copy = copyOf(mainCopy)
  if (outcome.kind === 'installed') return copy.outcomeInstalled(outcome.from, outcome.to)
  if (outcome.kind === 'rolled-back') return copy.outcomeRolledBack(outcome.to, outcome.from, outcome.reason ?? '')
  if (outcome.kind === 'not-installed') return copy.outcomeNotInstalled(outcome.to, outcome.reason ?? '')
  return copy.outcomeKeptNew(outcome.to)
}

export function outcomeDetail(outcome: UpdateOutcome) {
  const copy = copyOf(mainCopy)
  return [
    outcome.kind === 'kept-new' && outcome.reason ? outcome.reason : null,
    outcome.backups ? copy.backupsAt(outcome.backups) : null,
    outcome.log ? copy.logAt(outcome.log) : null,
  ]
    .filter(Boolean)
    .join('\n')
}
