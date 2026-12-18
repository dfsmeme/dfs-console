import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { SERVICE_ENV } from '@dfs/contracts/desktop'
import { RELEASE_BUILD } from '../../shared/edition.ts'

export const DEFAULT_UNIT = 'dfs-console-server'

export const DEFAULT_PORT = 9010

export const RESTART_BURST = 5

export const RESTART_INTERVAL_SEC = 300

export const INSTALL_FILE = 'install.json'
export const SERVICE_PREFIX_ENV = 'DFS_CONSOLE_SERVICE_PREFIX'
export const SERVICE_STATE_ENV = 'DFS_CONSOLE_SERVICE_STATE'

export const SERVER_ENTRY = `app/console/${RELEASE_BUILD ? 'dist-release' : 'dist-personal'}/server.js`

const WINDOWS_SERVICE_ENTRY = 'app/console/dist-release/service.js'

export const NODE_ENTRY = 'node/bin/node'

export const WINDOWS_NODE_ENTRY = 'node/node.exe'

export const COMMAND_ENTRY = 'bin/dfs-console'

export function commandIn(versionDir: string, platform: string = process.platform) {
  return platform === 'win32'
    ? [join(versionDir, WINDOWS_NODE_ENTRY), join(versionDir, WINDOWS_SERVICE_ENTRY)]
    : [join(versionDir, COMMAND_ENTRY)]
}

type Env = Record<string, string | undefined>

export interface InstallPlan {
  prefix: string
  stateDir: string
  unit: string
  unitDir: string
  linkDir: string | null
  dataDir: string
  port: number
  channel: string
}

export interface InstallOptions {
  prefix?: string
  state?: string
  unit?: string
  unitDir?: string
  link?: string
  noLink?: boolean
  data?: string
  port?: string
  channel?: string
}

const UNIT_NAME = /^[A-Za-z0-9][A-Za-z0-9_.@-]*$/

export interface RecordedInstall {
  unit: string
  unitDir: string
  stateDir: string
  dataDir: string
  port: number
  linkDir: string | null
  channel?: string
}

export function withRecorded(options: InstallOptions, record: RecordedInstall | null): InstallOptions {
  if (!record) return options
  const link =
    options.link !== undefined || options.noLink
      ? { ...(options.link !== undefined ? { link: options.link } : {}), noLink: options.noLink === true }
      : record.linkDir
        ? { link: record.linkDir, noLink: false }
        : { noLink: true }
  return {
    ...options,
    state: options.state ?? record.stateDir,
    unit: options.unit ?? (record.unit || DEFAULT_UNIT),
    unitDir: options.unitDir ?? record.unitDir,
    data: options.data ?? record.dataDir,
    port: options.port ?? String(record.port),
    ...((options.channel ?? record.channel) ? { channel: options.channel ?? record.channel } : {}),
    ...link,
  }
}

export function missingForNewPrefix(options: InstallOptions, env: Env = process.env, home = homedir()) {
  if (!options.prefix) return []
  const fallback = installPlan({}, env, home).prefix
  if (resolve(options.prefix) === fallback) return []
  const missing: string[] = []
  if (!options.unit) missing.push('--unit')
  if (!options.data) missing.push('--data')
  if (!options.state) missing.push('--state')
  if (!options.port) missing.push('--port')
  if (!options.link && !options.noLink) missing.push('--link | --no-link')
  if (!options.channel) missing.push('--channel')
  return missing
}

export function installPlan(options: InstallOptions, env: Env = process.env, home = homedir()): InstallPlan {
  const dataHome = env.XDG_DATA_HOME || join(home, '.local', 'share')
  const stateHome = env.XDG_STATE_HOME || join(home, '.local', 'state')
  const configHome = env.XDG_CONFIG_HOME || join(home, '.config')
  const unit = (options.unit ?? DEFAULT_UNIT).replace(/\.service$/, '')
  if (!UNIT_NAME.test(unit)) throw new Error(unit)
  const port = Number(options.port ?? env.PORT ?? DEFAULT_PORT)
  if (!Number.isInteger(port) || port <= 0 || port > 65535) throw new Error(String(options.port))
  return {
    prefix: resolve(options.prefix ?? join(dataHome, 'dfs-console-server')),
    stateDir: resolve(options.state ?? join(stateHome, 'dfs-console-server')),
    unit,
    unitDir: resolve(options.unitDir ?? join(configHome, 'systemd', 'user')),
    linkDir: options.noLink ? null : resolve(options.link ?? join(home, '.local', 'bin')),
    dataDir: resolve(options.data ?? (env.DFS_CONSOLE_HOME || join(home, '.dfs-console'))),
    port,
    channel: resolve(options.channel ?? join(dataHome, 'dfs-console-channel')),
  }
}

function quoted(value: string, exec = false) {
  if (/[\n\r]/.test(value)) throw new Error(value)
  const escaped = value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/%/g, '%%')
  return `"${exec ? escaped.replace(/\$/g, '$$$$') : escaped}"`
}

export function unitFile(
  plan: Pick<InstallPlan, 'prefix' | 'dataDir' | 'port'> & { stateDir?: string },
  path: string,
  entry = SERVER_ENTRY,
) {
  const current = join(plan.prefix, 'current')
  return [
    '[Unit]',
    'Description=DFS Console',
    'Wants=network-online.target',
    'After=network-online.target',
    `StartLimitIntervalSec=${RESTART_INTERVAL_SEC}`,
    `StartLimitBurst=${RESTART_BURST}`,
    '',
    '[Service]',
    'Type=simple',
    `WorkingDirectory=${join(current, 'app').replace(/%/g, '%%')}`,
    `Environment=${quoted(`DFS_CONSOLE_HOME=${plan.dataDir}`)}`,
    `Environment=${quoted(`PORT=${plan.port}`)}`,
    `Environment=${quoted(`${SERVICE_ENV}=1`)}`,
    ...(plan.stateDir !== undefined
      ? [
          `Environment=${quoted(`${SERVICE_PREFIX_ENV}=${plan.prefix}`)}`,
          `Environment=${quoted(`${SERVICE_STATE_ENV}=${plan.stateDir}`)}`,
        ]
      : []),
    `Environment=${quoted(`PATH=${path}`)}`,
    `ExecStartPre=-${quoted(join(current, COMMAND_ENTRY), true)} update --boot --prefix ${quoted(plan.prefix, true)}`,
    `ExecStart=${quoted(join(current, NODE_ENTRY), true)} ${quoted(join(current, entry), true)}`,
    'Restart=on-failure',
    'RestartSec=5',
    'RestartPreventExitStatus=3 4',
    'KillMode=mixed',
    'TimeoutStopSec=60',
    '',
    '[Install]',
    'WantedBy=default.target',
    '',
  ].join('\n')
}

export function mergePaths(...paths: (string | null | undefined)[]) {
  const seen = new Set<string>()
  for (const path of paths) for (const part of (path ?? '').split(':')) if (part && !part.includes('\n')) seen.add(part)
  return [...seen].join(':')
}
