import { CONTRACTS_COPY } from './copy.ts'
import { ambientLanguage, formatDateTime, type Language } from './i18n.ts'
export const DATA_DIR_LOCK_FILE = 'console.lock'

export const DESKTOP_ENV = 'DFS_CONSOLE_DESKTOP'

export const SERVICE_ENV = 'DFS_CONSOLE_SERVICE'

export const CONTROL_SOCKET_DIR = 'run'

export const CONTROL_SOCKET_FILE = 'console.sock'

export const LOCKED_EXIT_CODE = 3

const LOGIN_PATH_MARK = '__DFS_LOGIN_PATH__'

export function loginShellArgs() {
  return ['-ilc', `printf '%s%s%s' ${LOGIN_PATH_MARK} "$PATH" ${LOGIN_PATH_MARK}`]
}

export function parseLoginPath(output: string) {
  const start = output.indexOf(LOGIN_PATH_MARK)
  if (start < 0) return null
  const end = output.indexOf(LOGIN_PATH_MARK, start + LOGIN_PATH_MARK.length)
  if (end < 0) return null
  const path = output.slice(start + LOGIN_PATH_MARK.length, end).trim()
  return path || null
}

export const SESSION_COOKIE = 'dfs_session'

export const DATABASE_EXIT_CODE = 4

export interface DataDirLock {
  instanceId?: string
  pid: number
  port: number
  startedAt: number
  kind: 'desktop' | 'service'
  command: string
  cwd: string
}

export function parseDataDirLock(text: string): DataDirLock | null {
  try {
    const value = JSON.parse(text) as Partial<DataDirLock>
    if (typeof value.pid !== 'number' || !Number.isInteger(value.pid) || value.pid <= 0) return null
    return {
      ...(typeof value.instanceId === 'string' ? { instanceId: value.instanceId } : {}),
      pid: value.pid,
      port: typeof value.port === 'number' ? value.port : 0,
      startedAt: typeof value.startedAt === 'number' ? value.startedAt : 0,
      kind: value.kind === 'desktop' ? 'desktop' : 'service',
      command: typeof value.command === 'string' ? value.command : '',
      cwd: typeof value.cwd === 'string' ? value.cwd : '',
    }
  } catch {
    return null
  }
}

export function describeDataDirLock(lock: DataDirLock, dataDir: string, language: Language = ambientLanguage()) {
  const copy = CONTRACTS_COPY[language].dataDirLock
  const lines = [copy.inUse(dataDir, lock.kind === 'desktop' ? copy.desktop : copy.service, lock.pid, lock.port)]
  if (lock.command) lines.push(copy.command(lock.command))
  if (lock.cwd) lines.push(copy.cwd(lock.cwd))
  if (lock.startedAt)
    lines.push(copy.startedAt(formatDateTime(lock.startedAt, language, { dateStyle: 'short', timeStyle: 'medium' })))
  lines.push(copy.fix)
  return lines.join('\n')
}

export type UpdateStatus = 'idle' | 'checking' | 'none' | 'available' | 'downloading' | 'ready' | 'error'

export interface UpdateRelease {
  version: string
  notes: string
  url: string
  publishedAt: string | null
  migration: string | null
}

export const UPDATE_FAILURE_KINDS = [
  'denied',
  'rate-limited',
  'not-found',
  'unreachable',
  'bad-status',
  'bad-content',
  'bad-signature',
  'expired',
  'rollback',
] as const

export type UpdateFailureKind = (typeof UPDATE_FAILURE_KINDS)[number]

export interface UpdateFailure {
  kind: UpdateFailureKind
  at: number
  status: number | null
  host: string
  reason: string | null
}

export type UpdateAttention = 'failing' | 'permission' | 'migration'

export interface UpdateCheckState {
  lastSuccessAt: number | null
  lastAttemptAt: number | null
  failures: number
  failure: UpdateFailure | null
  nextCheckAt: number | null
  blockedUntil: number | null
  attention: UpdateAttention | null
  releasesPage: string
}

export type UpdateMode = 'auto' | 'download' | 'check'

export const UPDATE_MODES: readonly UpdateMode[] = ['auto', 'download', 'check']

export type UpdateConfirmReason = 'irreversible' | 'manual' | 'permission' | 'folder'

export interface UpdateConfirm {
  reasons: UpdateConfirmReason[]
  notes: string[]
  backups: string
  recovery: string
}

export interface UpdateOutcome {
  kind: 'installed' | 'rolled-back' | 'not-installed' | 'kept-new'
  from: string
  to: string
  at: number
  reason: string | null
  backups: string | null
  log: string | null
}

export interface UpdateState {
  current: string
  mode: UpdateMode | null
  confirm: UpdateConfirm | null
  outcome: UpdateOutcome | null
  platform: 'linux' | 'mac' | 'windows'
  install: 'restart' | 'download'
  status: UpdateStatus
  check: UpdateCheckState
  release: UpdateRelease | null
  progress: { received: number; total: number } | null
  error: string | null
  retry: boolean
  onQuit: boolean
  maintenance: MaintenanceState | null
  channel?: string
  confirmOnHost?: boolean
  failedBefore?: boolean
}

export const MAINTENANCE_HOURS = 2
export const MAINTENANCE_DEFAULT_HOUR = 3
export const MAINTENANCE_TICK_MS = 10 * 60 * 1000
export const MAINTENANCE_QUIET_MS = 30 * 60 * 1000
export const MAINTENANCE_UPLOAD_MS = 10 * 60 * 1000
export const MAINTENANCE_NOTICE_NIGHTS = 3

export const IDLE_REASONS = [
  'turn',
  'climb',
  'upload',
  'render',
  'trial',
  'transcribe',
  'engine',
  'model',
  'storage',
  'write',
  'unsaved',
  'activity',
  'plugin',
  'no-answer',
] as const

export type IdleReason = (typeof IDLE_REASONS)[number]

export type MaintenanceBlock = IdleReason | 'package' | 'rolled-back'

export interface MaintenanceRun {
  at: number
  from: string
  to: string
}

export interface MaintenanceState {
  enabled: boolean
  startHour: number
  hours: number
  timeZone: string
  available: boolean
  deferredNights: number
  lastBlock: MaintenanceBlock | null
  lastBlockAt: number | null
  last: MaintenanceRun | null
}

export function maintenanceBlockText(block: MaintenanceBlock, language: Language = ambientLanguage()) {
  return CONTRACTS_COPY[language].maintenanceBlocks[block]
}

const MAINTENANCE_BLOCKS = new Set<string>([...IDLE_REASONS, 'package', 'rolled-back'])

export function isMaintenanceBlock(value: unknown): value is MaintenanceBlock {
  return typeof value === 'string' && MAINTENANCE_BLOCKS.has(value)
}

export function isMaintenanceHour(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 23
}

export function macFirstOpenNote(language: Language = ambientLanguage()) {
  return CONTRACTS_COPY[language].macFirstOpen
}

export type DesktopToConsole = { type: 'update'; state: UpdateState } | { type: 'idle-query'; id: number }

export type ConsoleToDesktop =
  | { type: 'ready'; origin: string }
  | { type: 'busy'; running: number; waiting: number }
  | { type: 'update-check' }
  | { type: 'update-install' }
  | { type: 'update-mode'; mode: UpdateMode }
  | { type: 'update-maintenance'; enabled?: boolean; startHour?: number }
  | { type: 'idle'; id: number; reasons: IdleReason[] }
  | { type: 'language'; language: Language }

const DESKTOP_MESSAGES = new Set(['update', 'idle-query'])

const CONSOLE_MESSAGES = new Set([
  'ready',
  'busy',
  'update-check',
  'update-install',
  'update-mode',
  'update-maintenance',
  'idle',
  'language',
])

export function isDesktopMessage(value: unknown): value is DesktopToConsole {
  const type = (value as { type?: unknown } | null)?.type
  return typeof type === 'string' && DESKTOP_MESSAGES.has(type)
}

export function isConsoleMessage(value: unknown): value is ConsoleToDesktop {
  const type = (value as { type?: unknown } | null)?.type
  return typeof type === 'string' && CONSOLE_MESSAGES.has(type)
}

export const CLIENT_USER_AGENT_MARK = 'DFSConsoleClient'

export function isClientUserAgent(userAgent: string | undefined) {
  return (userAgent ?? '').includes(`${CLIENT_USER_AGENT_MARK}/`)
}

export type DirectAddressKind = 'loopback' | 'lan' | 'tailnet'

function ipv4Parts(address: string) {
  const parts = address.split('.')
  if (parts.length !== 4) return null
  const numbers = parts.map((part) => (/^\d{1,3}$/.test(part) ? Number(part) : Number.NaN))
  return numbers.every((n) => n >= 0 && n <= 255) ? numbers : null
}

function ipv4Kind(address: string): DirectAddressKind | null {
  const parts = ipv4Parts(address)
  if (!parts) return null
  const [a = 0, b = 0] = parts
  if (a === 127) return 'loopback'
  if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254)) {
    return 'lan'
  }
  if (a === 100 && b >= 64 && b <= 127) return 'tailnet'
  return null
}

function ipv6Groups(address: string) {
  if (!/^[0-9a-f:]+$/.test(address)) return null
  const halves = address.split('::')
  if (halves.length > 2) return null
  const head = halves[0] ? halves[0].split(':') : []
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  const missing = 8 - head.length - tail.length
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null
  const groups = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill('0'), ...tail]
  if (groups.some((group) => !/^[0-9a-f]{1,4}$/.test(group))) return null
  return groups.map((group) => Number.parseInt(group, 16))
}

export function directAddressKind(address: string | undefined): DirectAddressKind | null {
  if (!address) return null
  const ip =
    address
      .toLowerCase()
      .replace(/^\[|\]$/g, '')
      .split('%', 1)[0] ?? ''
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(ip)
  if (mapped?.[1]) return ipv4Kind(mapped[1])
  if (ip.includes('.')) return ipv4Kind(ip)
  const groups = ipv6Groups(ip)
  if (!groups) return null
  const [g0 = 0, g1 = 0, g2 = 0] = groups
  if (groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1) return 'loopback'
  if ((g0 & 0xffc0) === 0xfe80) return 'lan'
  if (g0 === 0xfd7a && g1 === 0x115c && g2 === 0xa1e0) return 'tailnet'
  return null
}

export const DESKTOP_BRIDGE = 'dfsDesktop'

export const REVEAL_FILE = 'desktop:reveal-file'

export interface FileReveal {
  platform: 'darwin' | 'win32' | 'linux'
  show(projectId: string, path: string): Promise<boolean>
}

export const OPEN_CONNECTIONS = 'desktop:open-connections'

export const DESKTOP_WINDOW_KEY = 'dfsWindow'

export const SHOW_WINDOW = 'desktop:show-window'

export const ASK_NOTIFY = 'desktop:ask-notify'

export const OPEN_NOTIFY_SETTINGS = 'desktop:open-notify-settings'

export interface DesktopWindowApi {
  show(): Promise<void>
  askNotify?(byHand: boolean): Promise<void>
  openNotifySettings?(): Promise<void>
}

export function desktopWindow(): DesktopWindowApi | null {
  const api = (globalThis as Record<string, unknown>)[DESKTOP_WINDOW_KEY]
  return api && typeof api === 'object' ? (api as DesktopWindowApi) : null
}

export const NPM_PACKAGES = {
  codex: '@openai/codex',
  claude: '@anthropic-ai/claude-code',
  pi: '@earendil-works/pi-coding-agent',
}
export const INSTALL_TOOL = 'desktop:install-tool'
export const AGENT_TOOLS = ['claude', 'codex', 'antigravity', 'pi'] as const
export const SETUP_TOOLS = ['node', 'git', 'ffmpeg', 'tailscale', ...AGENT_TOOLS] as const
export type SetupTool = (typeof SETUP_TOOLS)[number]
export type ToolState = 'ready' | 'missing' | 'old' | 'permission' | 'broken' | 'custom'
export type ToolChecks = Partial<Record<SetupTool | 'npm' | 'npx', ToolState>>
export type InstallResult =
  | 'installed'
  | 'cancelled'
  | 'occupied'
  | 'manual'
  | 'failed'
  | 'permission'
  | 'unavailable'
  | 'busy'

export function neededTool(checks: ToolChecks, tool: SetupTool): SetupTool | null {
  if (tool === 'node') {
    if (checks.node === 'old' || checks.node === 'missing') return 'node'
    return checks.node === 'ready' && (checks.npm === 'missing' || checks.npx === 'missing') ? 'node' : null
  }
  if (checks[tool] !== 'missing') return null
  if (Object.hasOwn(NPM_PACKAGES, tool)) {
    if (checks.node !== 'ready' || checks.npm !== 'ready' || checks.npx !== 'ready') return neededTool(checks, 'node')
  }
  return tool
}

export const CODEX_PLUGIN = 'desktop:codex-plugin'
export const CODEX_PLUGIN_CHANGES = ['install', 'replace', 'remove', 'background-on', 'background-off'] as const
export type CodexPluginChange = (typeof CODEX_PLUGIN_CHANGES)[number]
export type CodexPluginState =
  | 'no-codex'
  | 'unavailable'
  | 'not-installed'
  | 'elsewhere'
  | 'disabled'
  | 'outdated'
  | 'newer'
  | 'reopen'
  | 'idle'
  | 'connected'

export interface CodexPluginStatus {
  state: CodexPluginState
  codex: { from: 'app' | 'command'; version: string | null } | null
  version: string | null
  latest: string
  edited: string[]
  backup: string | null
  background: boolean
  autostart: boolean | null
  service: 'running' | 'stopped' | 'stopped-by-user'
  problem: string | null
}

export interface DesktopBridge {
  codexPlugin?: {
    status(): Promise<CodexPluginStatus>
    change(change: CodexPluginChange): Promise<CodexPluginStatus>
  }
  revealFile?: FileReveal
  installTool?(tool: SetupTool): Promise<InstallResult>
  openConnections?(): Promise<void>
  asksBeforeLeaving?: true
  pathForFile(file: File): string
}
