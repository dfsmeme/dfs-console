import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { SERVICE_ENV } from '@dfs/contracts/desktop'

export const DEFAULT_UNIT = 'dfs-console-server'

export const DEFAULT_PORT = 9010

export const RESTART_BURST = 5

export const RESTART_INTERVAL_SEC = 300

export const INSTALL_FILE = 'install.json'

export const SERVER_ENTRY = 'app/console/dist-personal/server.js'

export const NODE_ENTRY = 'node/bin/node'

export const COMMAND_ENTRY = 'bin/dfs-console'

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

export function unitFile(plan: InstallPlan, path: string) {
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
    `Environment=${quoted(`PATH=${path}`)}`,
    `ExecStartPre=-${quoted(join(current, COMMAND_ENTRY), true)} update --boot --prefix ${quoted(plan.prefix, true)}`,
    `ExecStart=${quoted(join(current, NODE_ENTRY), true)} ${quoted(join(current, SERVER_ENTRY), true)}`,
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
