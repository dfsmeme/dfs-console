import { CONTRACTS_COPY } from './copy.ts'
import { ambientLanguage, formatDateTime, type Language } from './i18n.ts'
export const DATA_DIR_LOCK_FILE = 'console.lock'

export const DESKTOP_ENV = 'DFS_CONSOLE_DESKTOP'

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
}

export type UpdateFailureKind = 'denied' | 'rate-limited' | 'not-found' | 'unreachable' | 'bad-status' | 'bad-content'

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

export interface UpdateState {
  current: string
  platform: 'linux' | 'mac' | 'windows'
  install: 'restart' | 'download'
  status: UpdateStatus
  check: UpdateCheckState
  release: UpdateRelease | null
  progress: { received: number; total: number } | null
  error: string | null
}

export function macFirstOpenNote(language: Language = ambientLanguage()) {
  return CONTRACTS_COPY[language].macFirstOpen
}

export type DesktopToConsole = { type: 'pair' } | { type: 'update'; state: UpdateState }

export type ConsoleToDesktop =
  | { type: 'ready'; origin: string }
  | { type: 'pair'; code: string }
  | { type: 'busy'; running: number; waiting: number }
  | { type: 'locked'; message: string }
  | { type: 'database'; message: string }
  | { type: 'update-check' }
  | { type: 'update-install' }
  | { type: 'switch-to-client' }
  | { type: 'language'; language: Language }

const DESKTOP_MESSAGES = new Set(['pair', 'update'])

const CONSOLE_MESSAGES = new Set([
  'ready',
  'pair',
  'busy',
  'locked',
  'database',
  'update-check',
  'update-install',
  'switch-to-client',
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

export interface DesktopBridge {
  pathForFile(file: File): string
}
