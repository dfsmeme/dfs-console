import {
  type ChildProcess,
  type ExecFileException,
  type ExecFileOptions,
  execFile,
  type SpawnOptions,
  spawn,
  spawnSync,
} from 'node:child_process'
import { accessSync, constants, statSync } from 'node:fs'
import { posix, win32 } from 'node:path'

type Env = Record<string, string | undefined>

export interface PlatformOptions {
  platform?: NodeJS.Platform
}

export function isWindows(platform: NodeJS.Platform = process.platform) {
  return platform === 'win32'
}

export function toolBin(prefix: string, platform = process.platform) {
  return isWindows(platform) ? prefix : posix.join(prefix, 'bin')
}

function pathModule(platform: NodeJS.Platform) {
  return isWindows(platform) ? win32 : posix
}

export function envKey(env: Env, name: string, platform: NodeJS.Platform = process.platform) {
  if (!isWindows(platform)) return name
  const upper = name.toUpperCase()
  return Object.keys(env).findLast((key) => key.toUpperCase() === upper) ?? name
}

export function envValue(env: Env, name: string, platform: NodeJS.Platform = process.platform) {
  return env[envKey(env, name, platform)]
}

export function pathOf(env: Env, platform: NodeJS.Platform = process.platform) {
  return envValue(env, 'PATH', platform) ?? ''
}

export function withPath(env: Env, value: string, platform: NodeJS.Platform = process.platform): Env {
  const key = envKey(env, 'PATH', platform)
  const next: Env = {}
  for (const [name, item] of Object.entries(env)) {
    if (isWindows(platform) && name !== key && name.toUpperCase() === 'PATH') continue
    next[name] = item
  }
  next[key] = value
  return next
}

export function splitPath(value: string, platform: NodeJS.Platform = process.platform) {
  return value
    .split(pathModule(platform).delimiter)
    .map((entry) => (isWindows(platform) ? entry.trim().replace(/^"(.*)"$/, '$1') : entry))
    .filter(Boolean)
}

const DEFAULT_PATHEXT = '.COM;.EXE;.BAT;.CMD'

export function executableExtensions(env: Env, platform: NodeJS.Platform = process.platform) {
  if (!isWindows(platform)) return ['']
  return (envValue(env, 'PATHEXT', platform) || DEFAULT_PATHEXT)
    .split(';')
    .map((ext) => ext.trim().toLowerCase())
    .filter((ext) => ext.startsWith('.'))
}

export type IsExecutable = (file: string) => boolean

export function isExecutableFile(platform: NodeJS.Platform = process.platform): IsExecutable {
  return (file) => {
    try {
      if (!statSync(file).isFile()) return false
      if (!isWindows(platform)) accessSync(file, constants.X_OK)
      return true
    } catch {
      return false
    }
  }
}

export interface FindOptions extends PlatformOptions {
  env?: Env
  isExecutable?: IsExecutable
}

function candidatesOf(file: string, extensions: string[], platform: NodeJS.Platform) {
  if (!isWindows(platform)) return [file]
  const ext = win32.extname(file).toLowerCase()
  if (ext && extensions.includes(ext)) return [file]
  return extensions.map((item) => `${file}${item}`)
}

export function findExecutable(name: string, options: FindOptions = {}) {
  const platform = options.platform ?? process.platform
  const env = options.env ?? process.env
  const check = options.isExecutable ?? isExecutableFile(platform)
  const mod = pathModule(platform)
  const extensions = executableExtensions(env, platform)
  const hasDir = isWindows(platform) ? /[\\/]/.test(name) : name.includes('/')
  const dirs = hasDir ? [''] : splitPath(pathOf(env, platform), platform)
  for (const dir of dirs) {
    const base = dir ? mod.join(dir, name) : name
    for (const candidate of candidatesOf(base, extensions, platform)) if (check(candidate)) return candidate
  }
  return null
}

const CMD_META = /([()\][%!^"`<>&|;, *?])/g
const CMD_SHIM = /node_modules[\\/]\.bin[\\/][^\\/]+\.cmd$/i

export function escapeCmdCommand(command: string) {
  return command.replace(CMD_META, '^$1')
}

export function escapeCmdArgument(arg: string, doubleEscape: boolean) {
  let quoted = arg.replace(/(?=(\\+?)?)\1"/g, '$1$1\\"')
  quoted = quoted.replace(/(?=(\\+?)?)\1$/, '$1$1')
  quoted = `"${quoted}"`.replace(CMD_META, '^$1')
  return doubleEscape ? quoted.replace(CMD_META, '^$1') : quoted
}

export interface PreparedCommand {
  file: string
  args: string[]
  verbatim: boolean
}

export function prepareCommand(file: string, args: readonly string[], options: FindOptions = {}): PreparedCommand {
  const platform = options.platform ?? process.platform
  if (!isWindows(platform)) return { file, args: [...args], verbatim: false }
  const env = options.env ?? process.env
  const resolved = findExecutable(file, { ...options, platform, env }) ?? file
  if (!/\.(cmd|bat)$/i.test(resolved)) return { file: resolved, args: [...args], verbatim: false }
  const doubleEscape = CMD_SHIM.test(resolved)
  const line = [
    escapeCmdCommand(win32.normalize(resolved)),
    ...args.map((arg) => escapeCmdArgument(arg, doubleEscape)),
  ].join(' ')
  return {
    file: envValue(env, 'ComSpec', platform) || 'cmd.exe',
    args: ['/d', '/s', '/c', `"${line}"`],
    verbatim: true,
  }
}

export interface CommandOptions extends SpawnOptions {
  group?: boolean
}

export function spawnOptions<T extends { detached?: boolean; windowsVerbatimArguments?: boolean }>(
  options: T & { group?: boolean },
  prepared: PreparedCommand,
  platform: NodeJS.Platform = process.platform,
) {
  const { group, ...rest } = options
  const result = { ...rest, windowsHide: true } as Omit<T, 'group'> & { windowsHide: boolean }
  if (prepared.verbatim) result.windowsVerbatimArguments = true
  if (group !== undefined) result.detached = group && !isWindows(platform)
  return result
}

export function spawnCommand(file: string, args: readonly string[], options: CommandOptions = {}): ChildProcess {
  const prepared = prepareCommand(file, args, { env: options.env ?? process.env })
  return spawn(prepared.file, prepared.args, spawnOptions(options, prepared))
}

export type ExecCallback = (error: ExecFileException | null, stdout: string, stderr: string) => void

export function execFileCommand(
  file: string,
  args: readonly string[],
  options: ExecFileOptions,
  callback: ExecCallback,
): ChildProcess {
  const prepared = prepareCommand(file, args, { env: options.env ?? process.env })
  return execFile(
    prepared.file,
    prepared.args,
    { ...spawnOptions(options, prepared), encoding: 'utf8' },
    (error, stdout, stderr) => callback(error, String(stdout), String(stderr)),
  )
}

export type RunSync = (file: string, args: string[]) => number | null

const runSync: RunSync = (file, args) => spawnSync(file, args, { stdio: 'ignore', windowsHide: true }).status

export interface KillOptions extends PlatformOptions {
  env?: Env
  run?: RunSync
  kill?: (pid: number, signal: NodeJS.Signals | 0) => void
  force?: boolean
}

export function taskkillPath(env: Env = process.env) {
  const root = envValue(env, 'SystemRoot', 'win32') || 'C:\\Windows'
  return win32.join(root, 'System32', 'taskkill.exe')
}

export function killProcessTree(pid: number | undefined, signal: NodeJS.Signals | 0, options: KillOptions = {}) {
  if (!pid) return false
  const platform = options.platform ?? process.platform
  const kill = options.kill ?? ((target: number, sig: NodeJS.Signals | 0) => process.kill(target, sig))
  if (!isWindows(platform)) {
    try {
      kill(-pid, signal)
      return true
    } catch {
      return false
    }
  }
  if (signal === 0) {
    try {
      kill(pid, 0)
      return true
    } catch {
      return false
    }
  }
  const args = ['/PID', String(pid), '/T', ...(options.force === false ? [] : ['/F'])]
  return (options.run ?? runSync)(taskkillPath(options.env), args) === 0
}

export function childGone(child: Pick<ChildProcess, 'exitCode' | 'signalCode'>) {
  return child.exitCode !== null || child.signalCode !== null
}

export function killChildTree(
  child: Pick<ChildProcess, 'pid' | 'exitCode' | 'signalCode'>,
  signal: NodeJS.Signals | 0,
  options: KillOptions = {},
) {
  if (isWindows(options.platform ?? process.platform) && childGone(child)) return false
  return killProcessTree(child.pid, signal, options)
}

export function windowsPowerShell(env: Env = process.env) {
  const root = envValue(env, 'SystemRoot', 'win32') || 'C:\\Windows'
  return win32.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
}

export function powerShellArgs(script: string) {
  const prelude = "$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.Encoding]::UTF8;"
  return [
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy',
    'Bypass',
    '-EncodedCommand',
    Buffer.from(`${prelude}${script}`, 'utf16le').toString('base64'),
  ]
}
