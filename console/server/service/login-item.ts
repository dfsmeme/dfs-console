import { execFile } from 'node:child_process'
import { lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, win32 } from 'node:path'
import { copyOf } from '@dfs/contracts'
import { envValue, windowsPowerShell } from '@dfs/contracts/process'
import { serviceCopy } from '../copy/service.ts'
import { modeOf } from './instance.ts'
import { type Systemctl, type SystemctlResult, systemctl } from './systemd.ts'

export interface LoginItem {
  enabled(): Promise<boolean>
  set(on: boolean): Promise<void>
}

export class LoginItemError extends Error {}

export function systemdLoginItem(unit: string, run: Systemctl = systemctl): LoginItem {
  const name = `${unit}.service`
  return {
    async enabled() {
      return modeOf((await run(['is-enabled', name])).out) === 'resident'
    },
    async set(on) {
      const result = await run([on ? 'enable' : 'disable', name])
      if (!result.ok) throw new LoginItemError(result.out)
    },
  }
}

const RUN_PARENT = 'Software\\Microsoft\\Windows\\CurrentVersion'
export const RUN_KEY = `HKCU\\${RUN_PARENT}\\Run`

export const RUN_VALUE = 'DFS Console Server'

export type RegRun = (args: string[]) => Promise<SystemctlResult & { missing?: boolean }>

type Env = Record<string, string | undefined>

export function regPath(env: Env = process.env) {
  return win32.join(envValue(env, 'SystemRoot', 'win32') || 'C:\\Windows', 'System32', 'reg.exe')
}

type RegistryCommand = (file: string, args: string[], env: NodeJS.ProcessEnv) => Promise<SystemctlResult>

const registryCommand: RegistryCommand = (file, args, env) =>
  new Promise((done) => {
    execFile(file, args, { env, timeout: 30_000, windowsHide: true }, (error, stdout, stderr) =>
      done({ ok: !error && !stderr.trim(), out: `${stdout}${stderr}`.trim() }),
    )
  })

export async function reg(args: string[], run: RegistryCommand = registryCommand): ReturnType<RegRun> {
  const result = await run(regPath(), args, process.env)
  if (result.ok || args[0] !== 'query' || args[1] !== RUN_KEY || args[2] !== '/v' || !args[3]) return result
  const script = [
    "$ErrorActionPreference='Stop'",
    `$parent=[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('${RUN_PARENT}')`,
    "if ($parent.GetSubKeyNames() -notcontains 'Run' -or $parent.OpenSubKey('Run').GetValueNames() -notcontains $env:DFS_RUN_VALUE) { 'absent' }",
  ].join('\n')
  const env = { ...process.env, DFS_RUN_VALUE: args[3] }
  const probe = await run(windowsPowerShell(env), ['-NoProfile', '-NonInteractive', '-Command', script], env)
  return { ...result, missing: probe.ok && probe.out === 'absent' }
}

export async function queryRunValue(run: RegRun, value: string) {
  const result = await run(['query', RUN_KEY, '/v', value])
  if (!result.ok && result.missing === true) return null
  const rows = result.out
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  if (rows[0]?.toLowerCase() === RUN_KEY.replace('HKCU', 'HKEY_CURRENT_USER').toLowerCase()) rows.shift()
  const match = rows[0]?.match(/^(.+?)\s+REG_SZ\s+(.+)$/i)
  if (!result.ok || rows.length !== 1 || match?.[1]?.toLowerCase() !== value.toLowerCase() || !match[2])
    throw new LoginItemError(copyOf(serviceCopy).loginUnknown)
  return match[2]
}

export function launcherPaths(prefix: string) {
  return {
    exe: win32.join(prefix, 'launcher', 'dfs-console.exe'),
    script: win32.join(prefix, 'launcher', 'launch.cjs'),
  }
}

export function runItemCommand(prefix: string) {
  const { exe, script } = launcherPaths(prefix)
  return `"${exe}" "${script}" --login`
}

export function windowsLoginItem(prefix: string, run: RegRun = reg): LoginItem {
  const enabled = async () => {
    const command = await queryRunValue(run, RUN_VALUE)
    if (command === null) return false
    if (command !== runItemCommand(prefix)) throw new LoginItemError(copyOf(serviceCopy).mismatched)
    return true
  }
  return {
    enabled,
    async set(on) {
      const present = await enabled()
      if (!on && !present) return
      const result = on
        ? await run(['add', RUN_KEY, '/v', RUN_VALUE, '/t', 'REG_SZ', '/d', runItemCommand(prefix), '/f'])
        : await run(['delete', RUN_KEY, '/v', RUN_VALUE, '/f'])
      if (result.ok) return
      if (!on && !(await enabled())) return
      throw new LoginItemError(result.out)
    },
  }
}

export const LAUNCH_AGENT_LABEL = 'com.dfs.console.server'

export const LAUNCH_AGENT_PATH = '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin'

export function launchAgentFile(home: string) {
  return join(home, 'Library', 'LaunchAgents', `${LAUNCH_AGENT_LABEL}.plist`)
}

function xml(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export function launchAgentPlist(prefix: string) {
  const string = (value: string) => `<string>${xml(value)}</string>`
  const args = [join(prefix, 'current', 'bin', 'dfs-console'), 'supervise', '--prefix', prefix]
  const log = join(prefix, 'state', 'launchd.log')
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    `  <key>Label</key>${string(LAUNCH_AGENT_LABEL)}`,
    `  <key>ProgramArguments</key><array>${args.map(string).join('')}</array>`,
    '  <key>RunAtLoad</key><true/>',
    '  <key>KeepAlive</key><false/>',
    `  <key>ProcessType</key>${string('Interactive')}`,
    `  <key>LimitLoadToSessionType</key>${string('Aqua')}`,
    `  <key>StandardOutPath</key>${string(log)}`,
    `  <key>StandardErrorPath</key>${string(log)}`,
    `  <key>EnvironmentVariables</key><dict><key>PATH</key>${string(LAUNCH_AGENT_PATH)}</dict>`,
    '</dict>',
    '</plist>',
    '',
  ].join('\n')
}

export function launchAgentLoginItem(prefix: string, home = homedir()): LoginItem {
  const file = launchAgentFile(home)
  const owned = () => {
    const stat = lstatSync(file, { throwIfNoEntry: false })
    if (!stat) return false
    if (!stat.isFile() || stat.nlink !== 1 || readFileSync(file, 'utf8') !== launchAgentPlist(prefix))
      throw new LoginItemError(copyOf(serviceCopy).mismatched)
    return true
  }
  return {
    async enabled() {
      return owned()
    },
    async set(on) {
      try {
        owned()
        if (!on) {
          rmSync(file, { force: true })
          return
        }
        mkdirSync(dirname(file), { recursive: true })
        writeFileSync(`${file}.tmp`, launchAgentPlist(prefix), { mode: 0o644, flag: 'wx' })
        renameSync(`${file}.tmp`, file)
      } catch (error) {
        throw new LoginItemError((error as Error).message)
      }
    },
  }
}
