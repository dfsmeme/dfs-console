import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join, win32 } from 'node:path'
import { copyOf } from '@dfs/contracts'
import type { UpdateOutcome } from '@dfs/contracts/desktop'
import { powerShellArgs, windowsPowerShell } from '@dfs/contracts/process'
import { updatesCopy } from './copy/updates.ts'

export const INSTALL_FILE = 'update-install.json'
export const INSTALL_RESULT_FILE = 'update-install-result.txt'
export const PREVIOUS_SUFFIX = '.previous'
export const VERIFY_TIMEOUT_MS = 2 * 60_000

export type InstallKind = 'appimage' | 'windows'

export interface InstallRecord {
  from: string
  to: string
  at: number
  kind: InstallKind
  app: string
  target: string
  previous: string
  databases: Record<string, number>
}

export interface InstallFile {
  record: InstallRecord | null
  outcome: UpdateOutcome | null
  skip: string | null
  announce: boolean
  leftovers: string[]
}

const EMPTY: InstallFile = { record: null, outcome: null, skip: null, announce: false, leftovers: [] }

function str(value: unknown) {
  return typeof value === 'string' && value ? value : null
}

function recordOf(value: unknown): InstallRecord | null {
  const item = value as Record<string, unknown> | null
  if (!item || typeof item !== 'object') return null
  const from = str(item.from)
  const to = str(item.to)
  const app = str(item.app)
  const target = str(item.target)
  const previous = str(item.previous)
  const kind = item.kind === 'appimage' || item.kind === 'windows' ? item.kind : null
  if (!from || !to || !app || !target || !previous || !kind) return null
  const databases: Record<string, number> = {}
  const raw = item.databases as Record<string, unknown> | null
  if (raw && typeof raw === 'object')
    for (const [name, version] of Object.entries(raw))
      if (Number.isInteger(version)) databases[name] = version as number
  return { from, to, at: typeof item.at === 'number' ? item.at : 0, kind, app, target, previous, databases }
}

const OUTCOME_KINDS = new Set(['installed', 'rolled-back', 'not-installed', 'kept-new'])

function outcomeOf(value: unknown): UpdateOutcome | null {
  const item = value as Record<string, unknown> | null
  if (!item || typeof item !== 'object' || !OUTCOME_KINDS.has(item.kind as string)) return null
  const from = str(item.from)
  const to = str(item.to)
  if (!from || !to) return null
  return {
    kind: item.kind as UpdateOutcome['kind'],
    from,
    to,
    at: typeof item.at === 'number' ? item.at : 0,
    reason: str(item.reason),
    backups: str(item.backups),
    log: str(item.log),
  }
}

export function readInstallFile(file: string): InstallFile {
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
    return {
      record: recordOf(raw.record),
      outcome: outcomeOf(raw.outcome),
      skip: str(raw.skip),
      announce: raw.announce === true,
      leftovers: Array.isArray(raw.leftovers)
        ? raw.leftovers.filter((item): item is string => typeof item === 'string')
        : [],
    }
  } catch {
    return { ...EMPTY }
  }
}

export function writeInstallFile(file: string, value: InstallFile) {
  mkdirSync(dirname(file), { recursive: true })
  const staging = `${file}.tmp`
  writeFileSync(staging, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600, flush: true })
  renameSync(staging, file)
}

export function readInstallResult(file: string) {
  try {
    const text = readFileSync(file, 'utf8').trim()
    return text || null
  } catch {
    return null
  }
}

export type StartupCase =
  | { kind: 'none' }
  | { kind: 'verify'; record: InstallRecord }
  | { kind: 'not-installed'; record: InstallRecord; code: string | null }
  | { kind: 'stale'; record: InstallRecord }

export function startupCase(record: InstallRecord | null, current: string, result: string | null): StartupCase {
  if (!record) return { kind: 'none' }
  if (current === record.to) return { kind: 'verify', record }
  if (current === record.from) return { kind: 'not-installed', record, code: result }
  return { kind: 'stale', record }
}

export function replacementTarget(appImage: string, current: string, assetName: string) {
  return basename(appImage).includes(current) ? join(dirname(appImage), assetName) : appImage
}

export class SwapError extends Error {}

function swapFailure(error: unknown, dir: string) {
  const code = (error as NodeJS.ErrnoException).code
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS')
    return new SwapError(copyOf(updatesCopy).noPermission(dir))
  if (code === 'ENOSPC') return new SwapError(copyOf(updatesCopy).noRoom(dir))
  return new SwapError(copyOf(updatesCopy).swapFailed(error instanceof Error ? error.message : String(error)))
}

export function swapAppImage(options: { appImage: string; current: string; downloaded: string }) {
  const { appImage } = options
  const target = replacementTarget(appImage, options.current, basename(options.downloaded))
  const staging = `${target}.update`
  const previous = `${appImage}${PREVIOUS_SUFFIX}`
  try {
    copyFileSync(options.downloaded, staging)
    chmodSync(staging, 0o755)
  } catch (error) {
    rmSync(staging, { force: true })
    throw swapFailure(error, dirname(target))
  }
  try {
    rmSync(previous, { force: true })
    renameSync(appImage, previous)
  } catch (error) {
    rmSync(staging, { force: true })
    throw swapFailure(error, dirname(target))
  }
  try {
    renameSync(staging, target)
  } catch (error) {
    rmSync(staging, { force: true })
    try {
      renameSync(previous, appImage)
    } catch {}
    throw swapFailure(error, dirname(target))
  }
  rmSync(options.downloaded, { force: true })
  return { target, previous }
}

export function rollbackAppImage(record: Pick<InstallRecord, 'app' | 'target' | 'previous'>) {
  if (!existsSync(record.previous)) throw new SwapError(copyOf(updatesCopy).previousGone(record.previous))
  renameSync(record.previous, record.app)
  if (record.target !== record.app) rmSync(record.target, { force: true })
  return record.app
}

export function removePrevious(record: Pick<InstallRecord, 'previous'>) {
  rmSync(record.previous, { force: true, recursive: true })
}

export function keepLeftover(file: InstallFile, previous: string) {
  if (!file.leftovers.includes(previous)) file.leftovers = [...file.leftovers, previous]
}

export function removeLeftovers(file: InstallFile) {
  const failed: string[] = []
  for (const previous of file.leftovers) {
    try {
      removePrevious({ previous })
    } catch {
      failed.push(previous)
    }
  }
  file.leftovers = failed
}

export function windowsPreviousOf(app: string) {
  return `${win32.dirname(app)}${PREVIOUS_SUFFIX}`
}

export const UPDATE_FAILED_FLAG = '--update-failed'

export function windowsInstallerArgs(relaunch: boolean) {
  return relaunch ? ['/S', '--updated', '--force-run'] : ['/S', '--updated']
}

function powerShellString(value: string) {
  return `'${value.replaceAll("'", "''")}'`
}

function waitFor(pid: number) {
  return `try{Wait-Process -Id ${Math.floor(pid)} -Timeout 60 -ErrorAction SilentlyContinue}catch{}`
}

export function windowsInstallScript(options: {
  installer: string
  app: string
  result: string
  pid: number
  relaunch: boolean
}) {
  const dir = win32.dirname(options.app)
  const args = windowsInstallerArgs(options.relaunch).map(powerShellString).join(',')
  return [
    `$installer=${powerShellString(options.installer)}`,
    `$app=${powerShellString(options.app)}`,
    `$dir=${powerShellString(dir)}`,
    `$prev=${powerShellString(windowsPreviousOf(options.app))}`,
    `$result=${powerShellString(options.result)}`,
    waitFor(options.pid),
    '$code=0',
    'try{if(Test-Path -LiteralPath $prev){Remove-Item -LiteralPath $prev -Recurse -Force};Copy-Item -LiteralPath $dir -Destination $prev -Recurse -Force}catch{$code=-2}',
    `if($code -eq 0){try{$p=Start-Process -FilePath $installer -ArgumentList ${args} -PassThru;$null=$p.Handle;$p.WaitForExit();$code=$p.ExitCode}catch{$code=-1}}`,
    'if($code -ne 0 -and $code -ne -2){try{if(Test-Path -LiteralPath $dir){Remove-Item -LiteralPath $dir -Recurse -Force};Rename-Item -LiteralPath $prev -NewName (Split-Path -Leaf $dir)}catch{}}',
    'Set-Content -LiteralPath $result -Value $code',
    options.relaunch
      ? `if($code -ne 0){Start-Process -FilePath $app -ArgumentList ('${UPDATE_FAILED_FLAG}='+$code)}`
      : null,
  ]
    .filter(Boolean)
    .join(';')
}

export function windowsRollbackScript(options: { app: string; pid: number }) {
  const dir = win32.dirname(options.app)
  return [
    `$app=${powerShellString(options.app)}`,
    `$dir=${powerShellString(dir)}`,
    `$prev=${powerShellString(windowsPreviousOf(options.app))}`,
    waitFor(options.pid),
    'try{if(Test-Path -LiteralPath $prev){if(Test-Path -LiteralPath $dir){Remove-Item -LiteralPath $dir -Recurse -Force};Rename-Item -LiteralPath $prev -NewName (Split-Path -Leaf $dir)}}catch{}',
    'Start-Process -FilePath $app',
  ].join(';')
}

export function powerShellCommand(script: string, env?: Record<string, string | undefined>) {
  return { file: windowsPowerShell(env), args: powerShellArgs(script) }
}

export function updateFailedCode(argv: readonly string[]) {
  const flag = argv.find((arg) => arg === UPDATE_FAILED_FLAG || arg.startsWith(`${UPDATE_FAILED_FLAG}=`))
  if (!flag) return null
  return flag.slice(UPDATE_FAILED_FLAG.length + 1) || '?'
}
