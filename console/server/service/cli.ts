import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { copyOf, envLanguage, setAmbientLanguage } from '@dfs/contracts'
import { isMaintenanceHour, MAINTENANCE_HOURS, maintenanceBlockText } from '@dfs/contracts/desktop'
import { readRecord } from '@dfs/updater/check-record'
import { CheckFailure } from '@dfs/updater/errors'
import { fileFetch } from '@dfs/updater/file-fetch'
import { serverSource } from '@dfs/updater/server-manifest'
import { fetchRelease } from '@dfs/updater/updater'
import { callControl, controlSocketPath } from '../control-socket.ts'
import { serverUpdateCopy } from '../copy/server-update.ts'
import { serviceCopy } from '../copy/service.ts'
import { processAlive, readDataDirLock } from '../data-dir-lock.ts'
import { readAutoUpdate, writeAutoUpdate } from '../server-update/auto-update.ts'
import { layoutOf, packageKeys, packageRootName, type ServerLayout } from '../server-update/layout.ts'
import { createServerUpdater, prepareWith, SERVER_ARCH, SERVER_PLATFORM } from '../server-update/server-updates.ts'
import { isOpen, readSwitch, type SwitchRecord } from '../server-update/switch-record.ts'
import {
  BusyError,
  bootResume,
  leaveRecovery,
  outcomeText,
  resume,
  runSwitch,
  type SwitchDeps,
  SwitchError,
} from '../server-update/switcher.ts'
import { lockHolder, takeLock } from '../server-update/update-lock.ts'
import {
  installedPrefixOf,
  linkCommand,
  placeVersion,
  readInstallRecord,
  readPackageVersion,
  servicePath,
  writeInstallRecord,
  writeUnit,
} from './install.ts'
import { systemctl, systemdRun, unitPid as unitPidOf } from './systemd.ts'
import { DEFAULT_UNIT, installPlan } from './unit.ts'

const READY_TIMEOUT_MS = 60_000

const packageRoot = resolve(fileURLToPath(new URL('../../../', import.meta.url)))

setAmbientLanguage(envLanguage(process.env))
const copy = copyOf(serviceCopy)
const log = (line: string) => console.log(line)

function fail(message: string): never {
  console.error(message)
  process.exit(1)
}

async function mustSystemctl(args: string[]) {
  const result = await systemctl(args)
  if (!result.ok) fail(copy.systemctlFailed(args.join(' '), result.out))
  return result.out
}

function sleep(ms: number) {
  return new Promise((done) => setTimeout(done, ms))
}

async function waitReady(unit: string, dataDir: string, port: number) {
  log(copy.waiting)
  const socket = controlSocketPath(dataDir)
  const deadline = Date.now() + READY_TIMEOUT_MS
  while (Date.now() < deadline) {
    const state = (await systemctl(['is-active', `${unit}.service`])).out
    if (state === 'failed' || state === 'inactive') {
      const detail = await systemctl(['status', '--no-pager', '-n', '5', `${unit}.service`])
      fail(copy.startFailed(unit, detail.out))
    }
    const holder = readDataDirLock(dataDir)
    const pid = await unitPidOf(systemctl, unit)
    if (holder && pid && holder.pid === pid) {
      const probe = await callControl(socket, '/ping')
      if (probe.ok || probe.reason === 'failed') {
        log(copy.ready(`http://127.0.0.1:${port}`))
        return
      }
    }
    await sleep(1000)
  }
  fail(copy.notReady(unit))
}

async function install(argv: string[]) {
  if (process.platform !== 'linux' || process.arch !== 'x64') fail(copy.notLinux)
  const { values } = parseArgs({
    args: argv,
    options: {
      prefix: { type: 'string' },
      state: { type: 'string' },
      unit: { type: 'string' },
      'unit-dir': { type: 'string' },
      link: { type: 'string' },
      'no-link': { type: 'boolean', default: false },
      data: { type: 'string' },
      port: { type: 'string' },
      channel: { type: 'string' },
      'no-start': { type: 'boolean', default: false },
    },
  })
  let plan: ReturnType<typeof installPlan>
  try {
    plan = installPlan({
      ...(values.prefix ? { prefix: values.prefix } : {}),
      ...(values.state ? { state: values.state } : {}),
      ...(values.unit ? { unit: values.unit } : {}),
      ...(values['unit-dir'] ? { unitDir: values['unit-dir'] } : {}),
      ...(values.link ? { link: values.link } : {}),
      ...(values.data ? { data: values.data } : {}),
      ...(values.port ? { port: values.port } : {}),
      ...(values.channel ? { channel: values.channel } : {}),
      noLink: values['no-link'],
    })
  } catch (error) {
    const value = (error as Error).message
    fail(values.port === value ? copy.badPort(value) : copy.badUnit(value))
  }
  readPackageVersion(packageRoot)
  placeVersion(packageRoot, plan.prefix, log)
  writeInstallRecord(plan)
  mkdirSync(plan.stateDir, { recursive: true, mode: 0o700 })
  log(copy.unitWritten(writeUnit(plan, await servicePath(process.env))))
  linkCommand(plan, log)
  await mustSystemctl(['daemon-reload'])
  await mustSystemctl(['enable', `${plan.unit}.service`])
  if (values['no-start']) {
    log(copy.noStart)
    return
  }
  const holder = readDataDirLock(plan.dataDir)
  const mine = await unitPidOf(systemctl, plan.unit)
  if (holder && processAlive(holder.pid) && holder.pid !== mine) {
    log(copy.lockedBy(holder.pid, holder.command))
    return
  }
  await systemctl(['reset-failed', `${plan.unit}.service`])
  await mustSystemctl(['restart', `${plan.unit}.service`])
  log(copy.started(plan.unit))
  await waitReady(plan.unit, plan.dataDir, plan.port)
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
  const reply = await callControl<{ text: string }>(controlSocketPath(dataDir), '/pair')
  if (reply.ok) {
    log(reply.value.text)
    return
  }
  const holder = readDataDirLock(dataDir)
  if (reply.reason === 'failed' || (holder && processAlive(holder.pid))) fail(copy.noControl(reply.message))
  fail(copy.notRunning(dataDir))
}

async function status(argv: string[]) {
  const { values } = parseArgs({ args: argv, options: { prefix: { type: 'string' } } })
  const { prefix, record } = installedRecord(values.prefix)
  if (!prefix || !record) fail(copy.notInstalled)
  log(copy.statusPrefix(prefix))
  try {
    const version = readPackageVersion(join(prefix, 'current'))
    log(copy.statusVersion(version.version, version.build))
  } catch (error) {
    log(copy.statusVersion((error as Error).message, ''))
  }
  const unit = record.unit || DEFAULT_UNIT
  log(copy.statusUnit(unit, (await systemctl(['is-active', `${unit}.service`])).out))
  log(copy.statusData(record.dataDir))
  log(copy.statusPort(record.port))
  const holder = readDataDirLock(record.dataDir)
  log(holder && processAlive(holder.pid) ? copy.statusHolder(holder.pid, holder.command) : copy.statusNoHolder)
  const layout = layoutOf(prefix, join(prefix, 'current'))
  const switched = layout ? readSwitch(layout.switchFile) : null
  if (switched && isOpen(switched)) log(updateCopy().statusSwitch(switched.step, switched.from, switched.to))
  else if (switched?.outcome) log(updateCopy().statusOutcome(outcomeText(switched.outcome)))
  if (layout) log(autoLine(layout))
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
  await callControl(controlSocketPath(layout.dataDir), '/auto-update-reload')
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

function switchDeps(layout: ServerLayout): SwitchDeps {
  mkdirSync(layout.stateDir, { recursive: true, mode: 0o700 })
  const socket = controlSocketPath(layout.dataDir)
  return {
    layout,
    log: (line) => {
      try {
        console.log(line)
      } catch {}
      logToFile(layout, line)
    },
    systemctl,
    control: (path, body, timeoutMs) =>
      callControl(socket, `/${path}`, { ...(body === undefined ? {} : { body }), ...(timeoutMs ? { timeoutMs } : {}) }),
    pageStatus: async (url) => (await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10_000) })).status,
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
      source: serverSource({ channel: layout.channel, keys, platform: SERVER_PLATFORM, arch: SERVER_ARCH }),
      current: layout.release,
      seen: readRecord(layout.checkFile, Date.now()).seen,
    })
    const newer = found.version !== layout.release
    log(newer ? updateCopy().checkNewer(found.version, layout.release) : updateCopy().checkNone(layout.release))
  } catch (error) {
    fail(error instanceof CheckFailure ? error.message : (error as Error).message)
  }
}

function spawnResumer(layout: ServerLayout) {
  return async (record: SwitchRecord) => {
    const command = join(layout.prefix, 'versions', record.fromDir, 'bin', 'dfs-console')
    const result = await systemdRun(`${layout.unit}-resume-${record.id}-${Date.now().toString(36)}`, [
      command,
      'update',
      '--resume',
      '--prefix',
      layout.prefix,
    ])
    if (!result.ok) throw new Error(result.out)
  }
}

async function bootHook(layout: ServerLayout, here: boolean) {
  if (lockHolder(layout.lockFile)) return
  const record = readSwitch(layout.switchFile)
  if (!record || record.step === 'done') return
  if (!here && packageRootName(packageRoot) !== record.fromDir) {
    const other = join(layout.prefix, 'versions', record.fromDir, 'bin', 'dfs-console')
    if (existsSync(other)) {
      spawnSync(other, ['update', '--boot', '--here', '--prefix', layout.prefix], { stdio: 'inherit' })
      return
    }
  }
  await bootResume(switchDeps(layout), record, spawnResumer(layout))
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
    },
  })
  const layout = updateLayout(values.prefix)
  if (values.auto !== undefined || values.hour !== undefined) return setAuto(layout, values.auto, values.hour)
  if (values.check) return checkOnly(layout)
  if (values.boot) return bootHook(layout, values.here)
  process.on('SIGHUP', () => {})
  process.stdout.on('error', () => {})
  const lock = takeLock(layout.lockFile)
  if (!lock.ok) fail(updateCopy().busy(lock.holder.pid))
  const deps = switchDeps(layout)
  try {
    if (values.resume) {
      const record = readSwitch(layout.switchFile)
      if (record && isOpen(record)) await resume(deps, record)
    } else if (values['leave-recovery']) await leaveRecovery(deps)
    else await runSwitch(deps, { confirm: values.confirm, auto: values.scheduled })
  } catch (error) {
    if (error instanceof SwitchError) logToFile(layout, error.message)
    const open = readSwitch(layout.switchFile)
    if (values.scheduled && !(error instanceof BusyError) && !(open && isOpen(open)))
      await deps.control('maintenance-end', { block: 'package' }, 10_000)
    lock.release()
    fail((error as Error).message)
  }
  lock.release()
}

const [command, ...rest] = process.argv.slice(2)
const commands: Record<string, (argv: string[]) => Promise<void>> = { install, pair, status, update }
if (!command || command === 'help' || command === '--help' || command === '-h') {
  log(copy.usage)
} else if (!commands[command]) {
  fail(`${copy.unknownCommand(command)}\n\n${copy.usage}`)
} else {
  await commands[command](rest).catch((error: Error) => fail(error.message))
}
