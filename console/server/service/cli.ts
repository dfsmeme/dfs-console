import { execFile, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import { ambientLanguage, copyOf, envLanguage, LANGUAGE_ENV, setAmbientLanguage } from '@dfs/contracts'
import {
  backgroundAllowed,
  clearOnDemand,
  codexPluginDir,
  codexPluginLanguage,
  markStoppedByUser,
  openCodexSession,
  requestOnDemand,
  setBackgroundAllowed,
  setCodexPluginLanguage,
  stoppedByUser,
} from '@dfs/contracts/codex-plugin'
import {
  type CodexPluginStatus,
  DATA_DIR_LOCK_FILE,
  describeDataDirLock,
  type IdleReason,
  isMaintenanceHour,
  MAINTENANCE_HOURS,
  maintenanceBlockText,
} from '@dfs/contracts/desktop'
import { canonicalDir, desktopExecutable, type LocalConsole, localChoices } from '@dfs/contracts/local-console'
import { readRecord } from '@dfs/updater/check-record'
import { CheckFailure } from '@dfs/updater/errors'
import { fileFetch } from '@dfs/updater/file-fetch'
import { DEFAULT_SERVER_EDITION, serverSource, TRIAL_MANIFEST_FILE } from '@dfs/updater/server-manifest'
import { extractTar } from '@dfs/updater/tar'
import { fetchRelease } from '@dfs/updater/updater'
import { wakeOnDemand } from '../codex-plugin/background.ts'
import { WORKBENCH_ACTION, type WorkbenchState } from '../codex-plugin/control.ts'
import {
  installPlugin,
  openCodex,
  PLUGIN_VERSION_ENV,
  type PluginCommand,
  pluginPackage,
  removePlugin,
} from '../codex-plugin/install.ts'
import { controlLink, serveWorkbench } from '../codex-plugin/mcp.ts'
import { pluginStatus } from '../codex-plugin/status.ts'
import { controlBackend } from '../codex-plugin/tool-module.ts'
import { type ControlTarget, callControl, controlTarget } from '../control-socket.ts'
import { codexPluginCopy } from '../copy/codex-plugin.ts'
import { mainCopy } from '../copy/main.ts'
import { serverUpdateCopy } from '../copy/server-update.ts'
import { serviceCopy } from '../copy/service.ts'
import { blockedStart, lockState, processAlive, readDataDirLock, uncertainLockMessage } from '../data-dir-lock.ts'
import { readAutoUpdate, writeAutoUpdate } from '../server-update/auto-update.ts'
import { layoutOf, packageKeys, type ServerLayout } from '../server-update/layout.ts'
import { RECOVERY_HEADER } from '../server-update/recovery-tag.ts'
import { RESUME_TICKET, resumeKey } from '../server-update/resume-record.ts'
import { createServerUpdater, prepareWith } from '../server-update/server-updates.ts'
import { checkLaunchState } from '../server-update/startup.ts'
import { isOpen, needsHandoff, readSwitch } from '../server-update/switch-record.ts'
import {
  BusyError,
  bootResume,
  ConfirmNeeded,
  HandoffError,
  leaveRecovery,
  pruneVersions,
  resume,
  runSwitch,
  type SwitchDeps,
  SwitchError,
} from '../server-update/switcher.ts'
import { canStartForUpdate, takeLock } from '../server-update/update-lock.ts'
import { spawnResumer } from '../server-update/watch.ts'
import { activeLock, desktopVersion, startDesktop, workspace } from './desktop-instance.ts'
import { desktopLoginItem } from './desktop-login.ts'
import { BUSY_EXIT, CONFIRM_EXIT, HANDOFF_EXIT } from './exit-codes.ts'
import {
  type InstallRecord,
  installedPrefixOf,
  linkCommand,
  placeVersion,
  readInstallRecord,
  readPackageVersion,
  servicePath,
  versionDirName,
  writeInstallRecord,
  writeUnit,
} from './install.ts'
import { blocking, hasDesktop, linuxProcessInfo, portAvailable, portOwner, sameProcess } from './instance.ts'
import { runLauncher } from './launcher.ts'
import { checkUnitWrite, managedLogin, withUnitLock } from './managed-login.ts'
import { messageBox } from './message-box.ts'
import { openBrowser, SUPERVISED, serviceManager, systemLanguage, WINDOWS } from './platform.ts'
import { currentDir } from './pointer.ts'
import { planOfRecord, setupPackage } from './setup.ts'
import { logLine, readSupervisor, startServerProcess, supervise, supervisorFiles, unitStateOf } from './supervisor.ts'
import { type Systemctl, systemctl, unitPid as unitPidOf, unitState } from './systemd.ts'
import {
  commandIn,
  DEFAULT_UNIT,
  type InstallOptions,
  type InstallPlan,
  installPlan,
  missingForNewPrefix,
  NODE_ENTRY,
  SERVER_ENTRY,
  WINDOWS_NODE_ENTRY,
  withRecorded,
} from './unit.ts'
import { bootFailure, reportUpdateStatus, statusManager } from './update-status.ts'

const READY_TIMEOUT_MS = 60_000

const packageRoot = resolve(fileURLToPath(new URL('../../../', import.meta.url)))

setAmbientLanguage(SUPERVISED ? systemLanguage(process.env) : envLanguage(process.env))
const copy = copyOf(serviceCopy)
const log = (line: string) => console.log(line)

function fail(message: string, code = 1): never {
  console.error(message)
  process.exit(code)
}

async function mustSystemctl(args: string[], run: Systemctl = systemctl) {
  const result = await run(args)
  if (!result.ok)
    fail(SUPERVISED ? copy.managerFailed(args[0] ?? '', result.out) : copy.systemctlFailed(args.join(' '), result.out))
  return result.out
}

function sleep(ms: number) {
  return new Promise((done) => setTimeout(done, ms))
}

async function waitReady(instance: Instance) {
  const { unit, dataDir, port, manager } = instance
  log(copy.waiting)
  const socket = controlTarget(dataDir)
  const deadline = Date.now() + READY_TIMEOUT_MS
  while (Date.now() < deadline) {
    const state = (await manager(['is-active', `${unit}.service`])).out
    if (state === 'failed' || state === 'inactive') {
      const problem = lockProblem(dataDir)
      if (problem) fail(problem)
      const detail = await manager(['status', '--no-pager', '-n', '5', `${unit}.service`])
      fail(copy.startFailed(unit, detail.out))
    }
    const holder = readDataDirLock(dataDir)
    const pid = await unitPidOf(manager, unit)
    if (holder && pid && holder.pid === pid && holder.kind === 'service' && holder.port === port) {
      const probe = await callControl(socket, '/ping')
      if (probe.ok) {
        log(copy.ready(`http://127.0.0.1:${port}`))
        return
      }
    }
    await sleep(1000)
  }
  fail(copy.notReady(unit))
}

const INSTALL_OPTIONS = {
  prefix: { type: 'string' },
  state: { type: 'string' },
  unit: { type: 'string' },
  'unit-dir': { type: 'string' },
  link: { type: 'string' },
  'no-link': { type: 'boolean', default: false },
  data: { type: 'string' },
  port: { type: 'string' },
  channel: { type: 'string' },
} as const

const START_OPTIONS = { 'on-demand': { type: 'boolean', default: false } } as const

const STOP_OPTIONS = {
  wait: { type: 'boolean', default: false },
  force: { type: 'boolean', default: false },
} as const

type InstallValues = {
  prefix?: string | undefined
  state?: string | undefined
  unit?: string | undefined
  'unit-dir'?: string | undefined
  link?: string | undefined
  'no-link'?: boolean | undefined
  data?: string | undefined
  port?: string | undefined
  channel?: string | undefined
}

function planOf(values: InstallValues): InstallPlan {
  try {
    const prefix = installPlan(values.prefix ? { prefix: values.prefix } : {}).prefix
    const record = readInstallRecord(prefix)
    const options = optionsOf(values)
    const missing = record ? [] : missingForNewPrefix(options)
    if (missing.length) fail(copy.newPrefixNeeds(prefix, missing.join(' ')))
    return installPlan(withRecorded(options, record))
  } catch (error) {
    const value = (error as Error).message
    fail(values.port === value ? copy.badPort(value) : copy.badUnit(value))
  }
}

function optionsOf(values: InstallValues): InstallOptions {
  return {
    ...(values.prefix ? { prefix: values.prefix } : {}),
    ...(values.state ? { state: values.state } : {}),
    ...(values.unit ? { unit: values.unit } : {}),
    ...(values['unit-dir'] ? { unitDir: values['unit-dir'] } : {}),
    ...(values.link ? { link: values.link } : {}),
    ...(values.data ? { data: values.data } : {}),
    ...(values.port ? { port: values.port } : {}),
    ...(values.channel ? { channel: values.channel } : {}),
    noLink: values['no-link'] === true,
  }
}

interface Instance {
  prefix: string
  unit: string
  dataDir: string
  port: number
  manager: Systemctl
}

function instanceOf(prefix: string, record: Pick<InstallRecord, 'unit' | 'dataDir' | 'port' | 'stateDir'>): Instance {
  return {
    prefix,
    unit: record.unit || DEFAULT_UNIT,
    dataDir: record.dataDir,
    port: record.port,
    manager: serviceManager(prefix, record),
  }
}

function localOrigin(instance: Instance) {
  return `http://127.0.0.1:${instance.port}`
}

async function setUp(plan: InstallPlan) {
  if (process.platform !== 'linux' || process.arch !== 'x64') fail(copy.notLinux)
  readPackageVersion(packageRoot)
  const path = await servicePath(process.env)
  mkdirSync(plan.unitDir, { recursive: true })
  return withUnitLock(plan.unitDir, async () => {
    await checkUnitWrite(plan, systemctl)
    const placed = placeVersion(packageRoot, plan.prefix, log)
    writeInstallRecord(plan)
    mkdirSync(plan.stateDir, { recursive: true, mode: 0o700 })
    log(copy.unitWritten(writeUnit(plan, path)))
    linkCommand(plan, log)
    await mustSystemctl(['daemon-reload'])
    return { changed: placed.previous !== null }
  })
}

function lingerOff() {
  const user = process.env.USER
  if (!user) return Promise.resolve(false)
  return new Promise<boolean>((done) => {
    execFile('loginctl', ['show-user', user, '-p', 'Linger', '--value'], { timeout: 5000 }, (error, stdout) =>
      done(!error && stdout.trim() === 'no'),
    )
  })
}

async function install(argv: string[]) {
  const { values } = parseArgs({
    args: argv,
    options: { ...INSTALL_OPTIONS, ...STOP_OPTIONS, 'no-start': { type: 'boolean', default: false } },
  })
  const fromPackage = installedPrefixOf(packageRoot) === null
  let instance: Instance
  let changed = false
  if (fromPackage) {
    const plan = planOf(values)
    instance = instanceOf(plan.prefix, plan)
    if (await running(instance)) {
      const installed = installedVersion(plan.prefix)
      const here = versionDirName(readPackageVersion(packageRoot))
      if (installed !== here) await stopInstance(instance, { wait: values.wait, force: values.force })
    }
    changed = (await setUp(plan)).changed
  } else {
    const { prefix, record } = installedRecord(values.prefix)
    if (!prefix || !record) fail(copy.notInstalled)
    instance = instanceOf(prefix, record)
    if (values.port && planOf({ port: values.port }).port !== record.port) {
      const plan = planOf({
        prefix,
        state: record.stateDir,
        unit: instance.unit,
        'unit-dir': record.unitDir,
        data: record.dataDir,
        port: values.port,
        ...(record.channel ? { channel: record.channel } : {}),
        ...(record.linkDir ? { link: record.linkDir } : { 'no-link': true }),
      })
      if (await running(instance)) await stopInstance(instance, { wait: values.wait, force: values.force })
      if (SUPERVISED) writeInstallRecord(plan)
      else {
        const path = await servicePath(process.env)
        await withUnitLock(plan.unitDir, async () => {
          await checkUnitWrite(plan, instance.manager)
          if (!isDeepStrictEqual(readInstallRecord(prefix), record)) fail(copy.mismatched)
          writeInstallRecord(plan)
          log(copy.unitWritten(writeUnit(plan, path)))
          await mustSystemctl(['daemon-reload'], instance.manager)
        })
      }
      instance = { ...instance, port: plan.port }
      changed = true
    }
  }
  const login = managedLogin(instance)
  const already = await login.enabled()
  await login.set(true)
  log(
    already && !fromPackage
      ? copy.alreadyResident
      : WINDOWS
        ? copy.residentWindows
        : SUPERVISED
          ? copy.residentMac
          : copy.resident(instance.unit),
  )
  if (!SUPERVISED && (await lingerOff())) log(copy.noLinger)
  if (values['no-start']) {
    log(copy.noStart)
    return
  }
  const { holder, ours } = await holderOf(instance)
  if (holder && !ours) {
    log(copy.lockedBy(holder.pid, holder.command))
    return
  }
  if (!changed && (await running(instance))) return printRunning(instance)
  await startInstance(instance)
}

function installedVersion(prefix: string) {
  try {
    return versionDirName(readPackageVersion(join(prefix, 'current')))
  } catch {
    return null
  }
}

async function uninstall(argv: string[]) {
  const { values } = parseArgs({ args: argv, options: { prefix: { type: 'string' } } })
  const { prefix, record } = installedRecord(values.prefix)
  if (!prefix || !record) fail(copy.notInstalled)
  const login = managedLogin(instanceOf(prefix, record))
  if (!(await login.enabled())) {
    log(copy.alreadyOnDemand)
    return
  }
  await login.set(false)
  log(copy.onDemand)
}

type Holder = NonNullable<ReturnType<typeof readDataDirLock>>

async function holderOf(instance: Instance): Promise<{ holder: Holder | null; ours: boolean }> {
  const holder = readDataDirLock(instance.dataDir)
  if (!holder || !processAlive(holder.pid)) return { holder: null, ours: false }
  const pid = await unitPidOf(instance.manager, instance.unit)
  return { holder, ours: pid > 0 && holder.kind === 'service' && holder.port === instance.port && holder.pid === pid }
}

async function running(instance: Instance) {
  const { holder, ours } = await holderOf(instance)
  if (holder && ours) return true
  const state = await unitState(instance.manager, instance.unit)
  return state === 'active' || state === 'activating' || state === 'reloading'
}

async function printAddresses(instance: Instance) {
  const reply = await callControl<{ text: string }>(controlTarget(instance.dataDir), '/addresses')
  log(reply.ok ? reply.value.text : copy.statusLocal(localOrigin(instance)))
}

async function printRunning(instance: Instance) {
  log(copy.alreadyRunning)
  await printAddresses(instance)
}

async function startInstance(instance: Instance) {
  const { holder, ours } = await holderOf(instance)
  if (holder && ours) return printRunning(instance)
  if (holder) fail(describeDataDirLock(holder, instance.dataDir))
  const state = await unitState(instance.manager, instance.unit)
  if (state === 'active' || state === 'activating') return waitReady(instance)
  if (!(await portAvailable(instance.port, () => activeLock(instance.dataDir) !== null))) {
    const owner = await portOwner(instance.port)
    fail(copy.portTaken(instance.port, owner ? copy.portOwner(owner.name, owner.pid) : null))
  }
  await instance.manager(['reset-failed', `${instance.unit}.service`])
  await mustSystemctl(['start', `${instance.unit}.service`], instance.manager)
  log(copy.started(instance.unit))
  await waitReady(instance)
  await printAddresses(instance)
}

function reasonsText(reasons: IdleReason[]) {
  return reasons.map((reason) => maintenanceBlockText(reason)).join(updateCopy().listSeparator)
}

type StopFlags = { wait: boolean; force: boolean }

async function stopInstance(instance: Instance, flags: StopFlags) {
  const { holder, ours } = await holderOf(instance)
  if (!holder) {
    const state = await unitState(instance.manager, instance.unit)
    if (!['failed', 'inactive', 'unknown'].includes(state)) fail(copy.mismatched)
    log(lockProblem(instance.dataDir) ?? copy.notRunningStop)
    return false
  }
  if (!ours) fail(copy.notOurs(describeDataDirLock(holder, instance.dataDir)))
  if (!holder.instanceId) fail(copy.legacyService)
  const info = await workspace(instance.dataDir)
  if (!info) {
    const check = await holderOf(instance)
    if (!check.ours || check.holder?.instanceId !== holder.instanceId) fail(copy.mismatched)
    signalHolder(instance.dataDir, holder, flags)
  } else {
    if (
      info.instanceId !== holder.instanceId ||
      !info.prefix ||
      canonicalDir(info.prefix) !== canonicalDir(instance.prefix)
    )
      fail(copy.mismatched)
    await checkStop(controlTarget(instance.dataDir), holder, flags, instance)
  }
  return waitGone(instance, holder.pid)
}

function signalHolder(dataDir: string, holder: Holder, flags: StopFlags) {
  if (!flags.force || SUPERVISED) fail(copy.noControlStop(controlTarget(dataDir).path))
  if (
    !holder.instanceId ||
    activeLock(dataDir)?.instanceId !== holder.instanceId ||
    !sameProcess(holder, linuxProcessInfo(holder.pid))
  )
    fail(copy.pidMismatch(holder.pid))
  log(copy.byPid(holder.pid))
  process.kill(holder.pid, 'SIGTERM')
}

async function checkStop(socket: ControlTarget, holder: Holder, flags: StopFlags, instance?: Instance) {
  const request = {
    pid: holder.pid,
    instanceId: holder.instanceId,
    command: randomBytes(16).toString('hex'),
    force: flags.force,
  }
  const send = <T>(phase: string) =>
    callControl<T>(socket, '/instance-stop', { body: { ...request, phase }, timeoutMs: 30000 })
  let cancelling: Promise<never> | undefined
  const interrupt = () => {
    cancelling ??= (async () => {
      await begun
      const reply = await send<{ cancelled: boolean }>('cancel')
      console.error(reply.ok && reply.value.cancelled ? copy.waitCancelled : copy.mismatched)
      process.exit(130)
    })()
  }
  process.on('SIGINT', interrupt)
  process.on('SIGTERM', interrupt)
  const begun = send('begin')
  try {
    const started = await begun
    if (cancelling) return await cancelling
    if (!started.ok) fail(started.message)
    let shown = ''
    for (;;) {
      if (instance) {
        const current = await holderOf(instance)
        if (cancelling) return await cancelling
        if (!current.ours || current.holder?.instanceId !== holder.instanceId) {
          await send('cancel')
          fail(copy.mismatched)
        }
      }
      const asked = await send<{ stopped: boolean; reasons: IdleReason[] }>('poll')
      if (cancelling) return await cancelling
      if (!asked.ok) {
        await send('cancel')
        fail(asked.message)
      }
      const { stopped, reasons } = asked.value
      if (stopped) {
        if (reasons.length) log(copy.forced(reasonsText(reasons)))
        log(copy.stopping)
        return
      }
      if (!flags.wait) {
        await send('cancel')
        console.error(copy.busy(reasonsText(reasons)))
        process.exit(BUSY_EXIT)
      }
      const text = reasonsText(reasons)
      if (text !== shown) log(copy.waitingFor(text))
      shown = text
      await sleep(5000)
      if (cancelling) return await cancelling
    }
  } finally {
    process.off('SIGINT', interrupt)
    process.off('SIGTERM', interrupt)
  }
}

async function waitGone(instance: Instance, pid: number) {
  const deadline = Date.now() + 90_000
  while (Date.now() < deadline) {
    const state = await unitState(instance.manager, instance.unit)
    if (!processAlive(pid) && state !== 'active' && state !== 'deactivating') {
      log(copy.stopped)
      return true
    }
    await sleep(500)
  }
  fail(copy.stopTimeout(instance.unit))
}

async function installedInstance(prefixOption: string | undefined) {
  const { prefix, record } = installedRecord(prefixOption)
  if (!prefix || !record) fail(copy.notInstalled)
  return instanceOf(prefix, record)
}

async function startTarget(values: InstallValues) {
  if (installedPrefixOf(packageRoot) !== null) return installedInstance(values.prefix)
  const plan = planOf(values)
  const record = readInstallRecord(plan.prefix)
  const installed = record ? installedVersion(plan.prefix) : null
  const here = versionDirName(readPackageVersion(packageRoot))
  if (record && installed && installed !== here) fail(copy.otherInstalled(installed, here))
  await setUp(plan)
  return instanceOf(plan.prefix, plan)
}

async function startAs(dataDir: string, onDemand: boolean, start: () => Promise<unknown>) {
  if (activeLock(dataDir)) {
    await start()
    if (!onDemand && !process.env.DFS_DESKTOP_LAUNCH)
      await callControl(controlTarget(dataDir), '/on-demand', { body: { on: false } })
    return
  }
  if (onDemand) requestOnDemand(dataDir)
  else clearOnDemand(dataDir)
  await start()
}

async function start(argv: string[]) {
  const { values } = parseArgs({ args: argv, options: { ...INSTALL_OPTIONS, ...START_OPTIONS } })
  const instance = await startTarget(values)
  await startAs(instance.dataDir, values['on-demand'], () => startInstance(instance))
}

async function stop(argv: string[]) {
  const { values } = parseArgs({ args: argv, options: { prefix: { type: 'string' }, ...STOP_OPTIONS } })
  const instance = await installedInstance(values.prefix)
  await stopInstance(instance, values)
  markStoppedByUser(instance.dataDir)
}

async function restart(argv: string[]) {
  const { values } = parseArgs({ args: argv, options: { prefix: { type: 'string' }, ...STOP_OPTIONS } })
  const instance = await installedInstance(values.prefix)
  await stopInstance(instance, values)
  await startInstance(instance)
}

async function open(argv: string[]) {
  const { values } = parseArgs({ args: argv, options: { prefix: { type: 'string' } } })
  const instance = await installedInstance(values.prefix)
  if (!(await running(instance))) await startInstance(instance)
  const url = `${localOrigin(instance)}/`
  if (!SUPERVISED && !hasDesktop(process.env)) {
    log(copy.noBrowser(url))
    return
  }
  log((await openBrowser(url)) ? copy.opened(url) : copy.noBrowser(url))
}

function installedRecord(prefixOption: string | undefined) {
  const prefix = prefixOption ? resolve(prefixOption) : installedPrefixOf(packageRoot)
  const record = prefix ? readInstallRecord(prefix) : null
  return { prefix, record }
}

async function pair(argv: string[]) {
  const { values } = parseArgs({ args: argv, options: { prefix: { type: 'string' }, data: { type: 'string' } } })
  const { record } = installedRecord(values.prefix)
  const dataDir = values.data ? resolve(values.data) : (record?.dataDir ?? null)
  if (!dataDir) fail(copy.notInstalled)
  const reply = await callControl<{ text: string }>(controlTarget(dataDir), '/pair')
  if (reply.ok) {
    log(reply.value.text)
    return
  }
  const holder = readDataDirLock(dataDir)
  if (reply.reason === 'failed' || (holder && processAlive(holder.pid))) fail(copy.noControl(reply.message))
  fail(copy.notRunning(dataDir))
}

function lockProblem(dir: string) {
  const state = lockState(dir)
  const path = join(dir, DATA_DIR_LOCK_FILE)
  if (state === 'unknown') return uncertainLockMessage(dir)
  if (state === 'interrupted') return copyOf(mainCopy).interruptedLock(path)
  return null
}

async function status(argv: string[]) {
  const { values } = parseArgs({ args: argv, options: { prefix: { type: 'string' } } })
  const { prefix, record } = installedRecord(values.prefix)
  if (!prefix || !record) fail(copy.notInstalled)
  if (typeof record.stateDir !== 'string' || !isAbsolute(record.stateDir)) fail(copy.mismatched)
  log(copy.statusPrefix(prefix))
  try {
    const version = readPackageVersion(currentDir(prefix))
    log(copy.statusVersion(version.version, version.build))
  } catch (error) {
    log((error as Error).message)
  }
  log(copy.statusData(record.dataDir))
  log(copy.statusPort(record.port))
  const holder = readDataDirLock(record.dataDir)
  log(holder && processAlive(holder.pid) ? copy.statusHolder(holder.pid, holder.command) : copy.statusNoHolder)
  const layout = layoutOf(prefix, currentDir(prefix))
  const instance = instanceOf(prefix, record)
  instance.manager = statusManager(instance.manager)
  const {
    holder: own,
    ours,
    enabled,
    state,
  } = await reportUpdateStatus(record.stateDir, layout, log, async () => {
    const binding = await holderOf(instance)
    const enabled = await managedLogin(instance).enabled()
    const state = await instance.manager(['is-active', `${instance.unit}.service`])
    return { ...binding, enabled, state: state.out }
  })
  log(own && ours ? copy.statusRunning(own.pid) : (lockProblem(record.dataDir) ?? copy.statusStopped))
  log(copy.statusMode(enabled))
  log(copy.statusUnit(instance.unit, state))
  if (layout) log(layout.edition === DEFAULT_SERVER_EDITION ? autoLine(layout) : updateCopy().trialOnly)
  if (own && ours) {
    await printAddresses(instance)
    const info = await workspace(record.dataDir)
    if (info) log(copy.workspace(info.name, info.fingerprint, info.projects, info.peers))
    else if (!own.instanceId) log(copy.legacyService)
  } else log(copy.statusLocal(localOrigin(instance)))
}

function autoLine(layout: ServerLayout) {
  const settings = readAutoUpdate(layout)
  const hour = `${String(settings.startHour).padStart(2, '0')}:00`
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  return settings.enabled ? updateCopy().autoOn(hour, MAINTENANCE_HOURS, zone) : updateCopy().autoOff
}

async function setAuto(layout: ServerLayout, auto: string | undefined, hour: string | undefined) {
  const patch: { enabled?: boolean; startHour?: number } = {}
  if (auto !== undefined) {
    if (auto !== 'on' && auto !== 'off') fail(updateCopy().badAuto)
    patch.enabled = auto === 'on'
  }
  if (hour !== undefined) {
    const value = Number(hour)
    if (!/^\d{1,2}$/.test(hour) || !isMaintenanceHour(value)) fail(updateCopy().badHour)
    patch.startHour = value
  }
  mkdirSync(layout.stateDir, { recursive: true, mode: 0o700 })
  const error = writeAutoUpdate(layout, patch)
  if (error) fail(updateCopy().autoSaveFailed(error))
  await callControl(controlTarget(layout.dataDir), '/auto-update-reload')
  log(autoLine(layout))
}

function updateCopy() {
  return copyOf(serverUpdateCopy)
}

function updateLayout(prefixOption: string | undefined) {
  const { prefix } = installedRecord(prefixOption)
  const layout = prefix ? layoutOf(prefix, packageRoot) : null
  if (!layout) fail(copy.notInstalled)
  return layout
}

function logToFile(layout: ServerLayout, line: string) {
  try {
    appendFileSync(layout.logFile, `${new Date().toISOString()} ${line}\n`, { mode: 0o600 })
  } catch {}
}

function switchDeps(layout: ServerLayout, ownsLock: () => boolean): SwitchDeps {
  mkdirSync(layout.stateDir, { recursive: true, mode: 0o700 })
  const socket = controlTarget(layout.dataDir)
  const manager = serviceManager(layout.prefix, layout, layout.platform)
  return {
    layout,
    ownsLock,
    log: (line) => {
      try {
        console.log(line)
      } catch {}
      logToFile(layout, line)
    },
    systemctl: manager,
    serviceId: async () => {
      const { holder, ours } = await holderOf({ ...layout, manager })
      if (!ours || !holder) return null
      const current = activeLock(layout.dataDir)
      if (
        !current ||
        current.pid !== holder.pid ||
        current.startedAt !== holder.startedAt ||
        current.instanceId !== holder.instanceId ||
        current.kind !== holder.kind ||
        current.port !== holder.port
      )
        return null
      return holder.instanceId ?? JSON.stringify([holder.pid, holder.startedAt, holder.port])
    },
    control: (path, body, timeoutMs) =>
      callControl(socket, `/${path}`, { ...(body === undefined ? {} : { body }), ...(timeoutMs ? { timeoutMs } : {}) }),
    pageStatus: async (url) => {
      const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10_000) })
      await response.arrayBuffer()
      return { status: response.status, recovery: response.headers.get(RECOVERY_HEADER) }
    },
    prepareHere: () => {
      const updater = createServerUpdater(layout)
      return prepareWith(updater)
    },
    blockingText: (reasons) => reasons.map((reason) => maintenanceBlockText(reason)).join(updateCopy().listSeparator),
    stopAfter: process.env.DFS_UPDATE_STOP_AFTER ?? null,
  }
}

async function checkOnly(layout: ServerLayout) {
  const keys = packageKeys(layout.packageRoot)
  log(updateCopy().checkChannel(layout.channel))
  if (!keys.length) fail(updateCopy().noKeys)
  try {
    const found = await fetchRelease({
      fetch: fileFetch,
      source: serverSource({
        channel: layout.channel,
        keys,
        platform: layout.platform,
        arch: layout.arch,
        edition: layout.edition,
      }),
      current: layout.release,
      seen: readRecord(layout.checkFile, Date.now()).seen,
    })
    const newer = found.version !== layout.release
    log(newer ? updateCopy().checkNewer(found.version, layout.release) : updateCopy().checkNone(layout.release))
  } catch (error) {
    fail(error instanceof CheckFailure ? error.message : (error as Error).message)
  }
}

function rejectLock(layout: ServerLayout, reason: string | number): never {
  const copy = updateCopy()
  if (typeof reason === 'number') fail(copy.busy(reason))
  if (reason === 'handoff') {
    const message = copy.handoff(layout.switchFile)
    logToFile(layout, message)
    fail(message, HANDOFF_EXIT)
  }
  if (reason === 'unknown') fail(copy.lockUnknown(layout.lockFile))
  if (reason === 'unclaimed') fail(copy.unclaimed)
  fail(copy.resumeBusy)
}

async function bootHook(layout: ServerLayout) {
  checkLaunchState(layout.prefix, layout.stateDir, process.env)
  const pending = readSwitch(layout.switchFile)
  if (needsHandoff(layout.switchFile, pending)) {
    if (!canStartForUpdate(layout, pending)) rejectLock(layout, 'handoff')
    return
  }
  if (!isOpen(pending)) return
  const lock = takeLock(layout.lockFile, { layout, timeout: 0 })
  if (!lock.ok) {
    if (lock.reason === 'unknown' || lock.reason === 'handoff') rejectLock(layout, lock.reason)
    return
  }
  try {
    const record = readSwitch(layout.switchFile)
    if (!record || !isOpen(record)) return
    const blocked = blockedStart(layout.dataDir)
    if (blocked) {
      lock.release()
      fail(blocked)
    }
    await bootResume(switchDeps(layout, lock.owns), record, async (step) => {
      lock.release()
      return spawnResumer(layout)(step)
    })
  } catch (error) {
    if (error instanceof HandoffError) logToFile(layout, error.message)
    throw error
  } finally {
    lock.release()
  }
}

async function update(argv: string[]) {
  const { values } = parseArgs({
    args: argv,
    options: {
      prefix: { type: 'string' },
      check: { type: 'boolean', default: false },
      confirm: { type: 'boolean', default: false },
      boot: { type: 'boolean', default: false },
      here: { type: 'boolean', default: false },
      resume: { type: 'boolean', default: false },
      'leave-recovery': { type: 'boolean', default: false },
      scheduled: { type: 'boolean', default: false },
      auto: { type: 'string' },
      hour: { type: 'string' },
      from: { type: 'string' },
    },
  })
  const layout = updateLayout(values.prefix)
  if (values.from !== undefined) return updateFrom(layout, resolve(values.from), values.confirm)
  if (values.boot) return bootHook(layout)
  const repair = values.resume || values['leave-recovery']
  if (!repair && layout.edition !== DEFAULT_SERVER_EDITION) fail(updateCopy().trialOnly)
  if (values.auto !== undefined || values.hour !== undefined) return setAuto(layout, values.auto, values.hour)
  if (values.check) return checkOnly(layout)
  const ticket = process.env[RESUME_TICKET]
  delete process.env[RESUME_TICKET]
  process.on('SIGHUP', () => {})
  const pending = values.resume && readSwitch(layout.switchFile)
  const lock = takeLock(
    layout.lockFile,
    values.resume
      ? {
          layout,
          resume: { file: layout.switchFile, key: pending && isOpen(pending) ? resumeKey(pending) : null },
          ticket,
        }
      : { layout },
  )
  if (!lock.ok) rejectLock(layout, lock.reason)
  const deps = switchDeps(layout, lock.owns)
  try {
    if (values.resume) {
      const record = readSwitch(layout.switchFile)
      if (record && isOpen(record)) await resume(deps, record)
    } else if (values['leave-recovery']) await leaveRecovery(deps)
    else await runSwitch(deps, { confirm: values.confirm, auto: values.scheduled })
  } catch (error) {
    if (error instanceof SwitchError) logToFile(layout, error.message)
    const open = readSwitch(layout.switchFile)
    if (
      values.scheduled &&
      !(error instanceof BusyError) &&
      !(error instanceof HandoffError) &&
      !isOpen(open) &&
      !needsHandoff(layout.switchFile, open)
    )
      await deps.control('maintenance-end', { block: 'package' }, 10_000)
    lock.release()
    throw error
  }
  lock.release()
}

const TRIAL_DIR = /^trial-[0-9a-f]{8}$/
const TRIAL_PACKAGE = /^packages\/[A-Za-z0-9][A-Za-z0-9._+-]*$/

async function updateFrom(layout: ServerLayout, file: string, confirm: boolean) {
  if (!existsSync(file)) fail(updateCopy().noTrial(file))
  if (!packageKeys(layout.packageRoot).length) fail(updateCopy().noKeys)
  process.on('SIGHUP', () => {})
  const lock = takeLock(layout.lockFile, { layout })
  if (!lock.ok) rejectLock(layout, lock.reason)
  const dir = join(layout.stateDir, `trial-${randomBytes(4).toString('hex')}`)
  const deps = switchDeps(layout, lock.owns)
  for (const name of readdirSync(layout.stateDir))
    if (TRIAL_DIR.test(name)) rmSync(join(layout.stateDir, name), { recursive: true, force: true })
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    try {
      extractTar(file, dir, (name) => name === TRIAL_MANIFEST_FILE || TRIAL_PACKAGE.test(name))
    } catch {
      throw new SwitchError(updateCopy().badTrial(file))
    }
    if (!existsSync(join(dir, TRIAL_MANIFEST_FILE))) throw new SwitchError(updateCopy().badTrial(file))
    const updater = createServerUpdater(layout, { trialDir: dir })
    deps.log(updateCopy().fromTrial(file))
    await runSwitch(deps, { confirm, prepared: () => prepareWith(updater) })
  } catch (error) {
    if (error instanceof SwitchError) logToFile(layout, error.message)
    lock.release()
    rmSync(dir, { recursive: true, force: true })
    if (error instanceof ConfirmNeeded) {
      console.error(error.message)
      process.exit(CONFIRM_EXIT)
    }
    throw error
  }
  lock.release()
  rmSync(dir, { recursive: true, force: true })
}

function windowsPrefix(argv: string[]) {
  const { values } = parseArgs({ args: argv, options: { prefix: { type: 'string' } } })
  return supervisedPrefix(values.prefix)
}

function supervisedPrefix(option: string | undefined) {
  if (!SUPERVISED) fail(copy.windowsOnly)
  const installed = installedPrefixOf(packageRoot)
  const prefix = resolve(option ?? installed ?? '')
  if (installed?.toLowerCase() !== prefix.toLowerCase()) fail(copy.setupOutside(packageRoot, prefix))
  return installed
}

async function setup(argv: string[]) {
  const prefix = windowsPrefix(argv)
  await setupPackage({
    prefix,
    packageRoot,
    platform: process.platform,
    dataDir: resolve(process.env.DFS_CONSOLE_HOME || join(homedir(), '.dfs-console')),
    service(plan) {
      const instance = instanceOf(prefix, plan)
      return {
        running: () => running(instance),
        stop: () => stopForInstaller(instance),
        start: () => startInstance(instance),
      }
    },
    log,
  })
}

async function stopForInstaller(instance: Instance) {
  const asked = await callControl<{ reasons: IdleReason[] }>(controlTarget(instance.dataDir), '/idle', {
    timeoutMs: 30_000,
  })
  const busy = asked.ok ? blocking(asked.value.reasons) : []
  if (busy.length) {
    const text = copy.busy(reasonsText(busy))
    console.error(text)
    await messageBox(text, { title: 'DFS Console', kind: 'error' })
    process.exit(BUSY_EXIT)
  }
  await stopInstance(instance, { wait: false, force: false })
}

async function teardown(argv: string[]) {
  const prefix = windowsPrefix(argv)
  if (!readInstallRecord(prefix)) return
  const instance = instanceOf(prefix, planOfRecord(prefix))
  if (await running(instance)) await stopForInstaller(instance)
  const login = managedLogin(instance)
  if (await login.enabled()) await login.set(false)
  log(copy.teardownDone)
}

async function launchService(argv: string[]) {
  const { values } = parseArgs({
    args: argv,
    options: { prefix: { type: 'string' }, login: { type: 'boolean', default: false }, trial: { type: 'string' } },
  })
  const prefix = supervisedPrefix(values.prefix)
  const args = values.trial ? ['--trial', values.trial] : values.login ? ['--login'] : []
  process.exit(await runLauncher({ prefix, argv: args }))
}

async function superviseService(argv: string[]) {
  const prefix = windowsPrefix(argv)
  const plan = planOfRecord(prefix)
  checkLaunchState(prefix, plan.stateDir, process.env)
  const files = supervisorFiles(plan.stateDir)
  const other = readSupervisor(plan.stateDir)
  if (other && other.pid !== process.pid && processAlive(other.pid) && unitStateOf(other) !== 'inactive') return
  const layout = layoutOf(prefix, packageRoot)
  if (layout) pruneVersions({ layout, log: (line) => logLine(files.log, line) })
  await supervise({
    stateDir: plan.stateDir,
    log: (line) => logLine(files.log, line),
    blocked: () => blockedStart(plan.dataDir),
    beforeStart: () => {
      const [node, ...args] = commandIn(packageRoot)
      if (!node) return
      const result = spawnSync(node, [...args, 'update', '--boot', '--prefix', prefix], {
        stdio: ['ignore', 'ignore', 'pipe'],
        encoding: 'utf8',
        windowsHide: true,
      })
      const message = bootFailure(result, plan.stateDir)
      if (message) logLine(files.log, message)
    },
    startServer: () => {
      const dir = currentDir(prefix)
      return startServerProcess({
        prefix,
        stateDir: plan.stateDir,
        node: join(dir, WINDOWS ? WINDOWS_NODE_ENTRY : NODE_ENTRY),
        entry: join(dir, SERVER_ENTRY),
        cwd: join(dir, 'app'),
        dataDir: plan.dataDir,
        port: plan.port,
        logFile: files.log,
      })
    },
  })
}

async function stopDesktop(dataDir: string, flags: { wait: boolean; force: boolean }) {
  const lock = activeLock(dataDir)
  if (!lock) return log(lockProblem(dataDir) ?? copy.notRunningStop)
  if (!lock.instanceId) fail(copy.legacyService)
  const state = await workspace(dataDir)
  if (process.env.DFS_DESKTOP_TARGET && process.env.DFS_DESKTOP_TARGET !== lock.instanceId)
    fail(copy.pidMismatch(lock.pid))
  if (
    lock.kind !== 'desktop' ||
    (state && (state.executable !== desktopExecutable() || state.instanceId !== lock.instanceId))
  )
    fail(copy.notOurs(describeDataDirLock(lock, dataDir)))
  if (!state) {
    const entry = fileURLToPath(new URL('./server.js', import.meta.url))
    if (lock.command !== [process.execPath, entry].join(' ')) fail(copy.notOurs(describeDataDirLock(lock, dataDir)))
    signalHolder(dataDir, lock, flags)
  } else await checkStop(controlTarget(dataDir), lock, flags)
  const deadline = Date.now() + 90000
  while (activeLock(dataDir)?.instanceId === lock.instanceId) {
    if (Date.now() > deadline) fail(copy.desktopFailed('timeout', dataDir))
    await sleep(150)
  }
  log(copy.stopped)
}

function ownCommand(target: LocalConsole): PluginCommand {
  if (target.prefix) {
    const [command = '', ...args] = commandIn(WINDOWS ? currentDir(target.prefix) : join(target.prefix, 'current'))
    return { command, args }
  }
  if (process.env.APPIMAGE) return { command: process.env.APPIMAGE, args: [] }
  const entry = fileURLToPath(new URL('./service.js', import.meta.url))
  return process.versions.electron
    ? { command: process.execPath, args: [entry, 'desktop'], env: { ELECTRON_RUN_AS_NODE: '1' } }
    : { command: process.execPath, args: [entry, 'desktop'] }
}

const DESKTOP_VARIABLES = [
  'DISPLAY',
  'WAYLAND_DISPLAY',
  'XAUTHORITY',
  'XDG_RUNTIME_DIR',
  'XDG_CURRENT_DESKTOP',
  'XDG_CONFIG_HOME',
  'XDG_DATA_HOME',
  'DBUS_SESSION_BUS_ADDRESS',
]

function codexTarget(data: string | undefined) {
  const remembered = localChoices()
  if (!data) return remembered.selected
  const dir = canonicalDir(data)
  return (
    remembered.choices.find((choice) => choice.dataDir === dir) ??
    localChoices({ ...process.env, DFS_CONSOLE_HOME: dir }).selected
  )
}

const CODEX_ACTIONS = ['install', 'refresh', 'remove', 'status', 'background-on', 'background-off', 'mcp']

function serveCodex(target: LocalConsole, command: string, args: string[], env: Record<string, string>) {
  const { dataDir, prefix, port } = target
  const run = (extra: string[]) =>
    new Promise<void>((done, reject) => {
      const child = execFile(
        command,
        [...args, 'start', ...extra, ...(prefix ? [] : ['--data', dataDir, '--port', String(port)])],
        { env: { ...process.env, ...env, [LANGUAGE_ENV]: ambientLanguage() }, windowsHide: true },
        (error, stdout, stderr) =>
          error ? reject(new Error(stderr.trim() || stdout.trim() || error.message)) : done(),
      )
      child.stdin?.end()
    })
  const held = async () => {
    if (!prefix) return false
    const instance = await installedInstance(prefix)
    const resident = await managedLogin(instance)
      .enabled()
      .catch(() => false)
    return resident && (await unitState(instance.manager, instance.unit)) === 'inactive'
  }
  setAmbientLanguage(codexPluginLanguage(dataDir) ?? ambientLanguage())
  const close = openCodexSession(dataDir, process.env[PLUGIN_VERSION_ENV] ?? null)
  process.once('exit', close)
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(signal, () => process.exit(0))
  return serveWorkbench(
    controlLink(controlTarget(dataDir), join(codexPluginDir(dataDir), 'origin'), {
      start: () => run([]),
      wake: wakeOnDemand({ dataDir, start: () => run(['--on-demand']), held }),
      openBrowser: async (url) => (SUPERVISED || hasDesktop(process.env)) && (await openBrowser(url)),
    }),
    desktopVersion(),
    controlBackend(controlTarget(dataDir)),
  ).then(() => process.exit(0))
}

async function codexLanguage(dataDir: string) {
  const reply = await callControl<WorkbenchState>(controlTarget(dataDir), `/${WORKBENCH_ACTION}`)
  const language = reply.ok ? reply.value.language : codexPluginLanguage(dataDir)
  if (language) setAmbientLanguage(language)
}

async function serviceOf(target: LocalConsole): Promise<Pick<CodexPluginStatus, 'autostart' | 'service'>> {
  const login = target.prefix
    ? managedLogin(await installedInstance(target.prefix))
    : desktopLoginItem(target.dataDir, target.port)
  return {
    autostart: await login.enabled().catch(() => null),
    service: activeLock(target.dataDir) ? 'running' : stoppedByUser(target.dataDir) ? 'stopped-by-user' : 'stopped',
  }
}

async function codex(argv: string[]) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { data: { type: 'string' }, json: { type: 'boolean', default: false } },
  })
  const [action = ''] = positionals
  if (positionals.length !== 1 || !CODEX_ACTIONS.includes(action)) fail(copyOf(codexPluginCopy).usage)
  const target = codexTarget(values.data)
  if (!target) fail(copy.chooseData)
  const { command, args, env = {} } = ownCommand(target)
  if (action === 'mcp') return serveCodex(target, command, args, env)
  const { dataDir } = target
  const dir = codexPluginDir(dataDir)
  await codexLanguage(dataDir)
  const text = copyOf(codexPluginCopy)
  const plugin = pluginPackage(
    {
      command,
      args: [...args, 'codex', 'mcp', '--data', dataDir],
      env,
      env_vars: process.platform === 'linux' ? DESKTOP_VARIABLES : [],
    },
    desktopVersion(),
  )
  const status = () => pluginStatus(dataDir, plugin, () => openCodex(dataDir))
  if (action === 'background-on' || action === 'background-off')
    setBackgroundAllowed(dataDir, action === 'background-on')
  if (action === 'install' || action === 'remove' || (action === 'refresh' && (await status()).state === 'outdated')) {
    const found = await openCodex(dataDir)
    if (!found) fail(text.noCodex)
    if (action === 'remove') await removePlugin(dir, found.run)
    else {
      await installPlugin(dir, plugin, found.run)
      setCodexPluginLanguage(dataDir, ambientLanguage())
    }
  }
  if (!values.json && action === 'install') return log(text.installed)
  if (!values.json && action === 'remove') return log(text.removed)
  const current: CodexPluginStatus = {
    ...(await status()),
    ...(await serviceOf(target)),
    background: backgroundAllowed(dataDir),
  }
  if (values.json) return log(JSON.stringify(current))
  if (current.codex) log(`Codex ${current.codex.version ?? ''}`)
  log(`${text.title} ${current.version ?? ''} · ${text.status[current.state]}`)
  if (current.problem) log(current.problem)
  log(text.background(current.background))
}

async function desktopCommand(argv: string[]) {
  const [action, ...args] = argv
  if (action === 'codex') return codex(args)
  if (!action || ['help', '-h', '--help'].includes(action)) return log(copy.desktopUsage)
  if (!['install', 'uninstall', 'start', 'status', 'stop', 'restart', 'open', 'pair'].includes(action))
    fail(copy.unknownCommand(action))
  const { values } = parseArgs({
    args,
    options: {
      ...INSTALL_OPTIONS,
      ...START_OPTIONS,
      ...STOP_OPTIONS,
      'no-start': { type: 'boolean', default: false },
    },
  })
  const env = { ...process.env }
  if (values.prefix) env.DFS_CONSOLE_SERVER_PREFIX = values.prefix
  const selection = localChoices(env)
  const target = values.data ? localChoices({ ...env, DFS_CONSOLE_HOME: values.data }).selected : selection.selected
  if (!target)
    fail(
      [
        selection.unavailable ? copy.missingData(selection.unavailable) : copy.chooseData,
        ...selection.choices.map((c) => c.dataDir),
      ].join('\n'),
    )
  const { dataDir, prefix } = target
  if (values.port) {
    const port = Number(values.port)
    if (!Number.isInteger(port) || port < 1 || port > 65535 || (prefix && target.port !== port))
      fail(copy.badPort(values.port))
    target.port = port
  }
  const managed = prefix ? await installedInstance(prefix) : null
  if (managed && canonicalDir(managed.dataDir) !== dataDir) fail(copy.notInstalled)
  const login = managed ? managedLogin(managed) : desktopLoginItem(dataDir, target.port)
  if (action === 'pair') return pair(['--data', dataDir])
  if (action === 'status') {
    const verify = process.env.DFS_DESKTOP_VERIFY
    if (verify) {
      if (!managed) fail(copy.notInstalled)
      const { holder, ours } = await holderOf(managed)
      if (
        !ours ||
        !holder ||
        holder.instanceId ||
        holder.kind !== 'service' ||
        holder.port !== managed.port ||
        verify !== JSON.stringify([holder.pid, holder.port, holder.startedAt]) ||
        !(await callControl(controlTarget(dataDir), '/ping')).ok
      )
        fail(copy.notInstalled)
      return
    }
    if (managed) return status(['--prefix', managed.prefix])
    const info = await workspace(dataDir)
    const lock = activeLock(dataDir)
    log(copy.statusVersion(info?.version ?? desktopVersion(), 'desktop'))
    log(info ? copy.statusRunning(info.pid) : (lockProblem(dataDir) ?? copy.statusStopped))
    log(copy.statusData(dataDir))
    log(copy.statusPort(info?.port ?? target.port))
    const enabled = await login.enabled()
    log(copy.desktopMode(enabled))
    log(copy.login(enabled))
    if (lock && !info) log(describeDataDirLock(lock, dataDir))
    const addresses = info && (await callControl<{ text: string }>(controlTarget(dataDir), '/addresses'))
    log(addresses?.ok ? addresses.value.text : copy.statusLocal(`http://127.0.0.1:${target.port}`))
    if (info) log(copy.workspace(info.name, info.fingerprint, info.projects, info.peers))
    return
  }
  if (action === 'install' || action === 'uninstall') {
    await login.set(action === 'install')
    log(copy.login(await login.enabled()))
    if (action === 'uninstall' || values['no-start']) return
  }
  if (action === 'stop' || action === 'restart') {
    if (managed && process.env.DFS_DESKTOP_TARGET) fail(copy.notInstalled)
    if (managed) await stopInstance(managed, values)
    else await stopDesktop(dataDir, values)
    if (action === 'stop') {
      if (!process.env.DFS_DESKTOP_TARGET) markStoppedByUser(dataDir)
      return
    }
  }
  let port = target.port
  const onDemand = values['on-demand']
  if (managed) {
    await startAs(dataDir, onDemand, () => startInstance(managed))
    if (!(await callControl(controlTarget(managed.dataDir), '/ping')).ok) await waitReady(managed)
  } else {
    await startAs(dataDir, onDemand, async () => {
      port = (await startDesktop(target)).port
    })
    if (values.port && !env.DFS_CONSOLE_LOGIN) await desktopLoginItem(dataDir, port).syncPort()
    log(copy.ready(`http://127.0.0.1:${port}`))
  }
  if ((values.data || values.port) && !process.env.DFS_CONSOLE_HOME && !env.DFS_CONSOLE_LOGIN)
    selection.remember({ ...target, port })
  if (action === 'open') {
    const url = `http://127.0.0.1:${port}/`
    if (!SUPERVISED && !hasDesktop(process.env)) return log(copy.noBrowser(url))
    log((await openBrowser(url)) ? copy.opened(url) : copy.noBrowser(url))
  }
}

const [command, ...rest] = process.argv.slice(2)
process.stdout.on('error', () => {})
const commands: Record<string, (argv: string[]) => Promise<unknown>> = {
  desktop: desktopCommand,
  start,
  stop,
  restart,
  status,
  open,
  pair,
  codex,
  update,
  install,
  uninstall,
  setup,
  teardown,
  supervise: superviseService,
  launch: launchService,
}
if (!command || command === 'help' || command === '--help' || command === '-h') {
  log(copy.usage)
} else if (!commands[command]) {
  fail(`${copy.unknownCommand(command)}\n\n${copy.usage}`)
} else {
  await commands[command](rest).catch((error: Error) =>
    fail(error.message, error instanceof HandoffError ? HANDOFF_EXIT : 1),
  )
}
