import { existsSync } from 'node:fs'
import { win32 } from 'node:path'
import { copyOf } from '@dfs/contracts'
import { envValue, findExecutable, isWindows, spawnCommand } from '@dfs/contracts/process'
import { tailscaleCopy } from './copy/tailscale.ts'

export const STATUS_TIMEOUT_MS = 3500
export const SERVE_TIMEOUT_MS = 10_000
export const SERVE_PORT = 443

export interface CommandResult {
  code: number | null
  stdout: string
  stderr: string
}

export class TailscaleCommandError extends Error {
  readonly kind: 'missing' | 'timeout' | 'spawn'

  constructor(kind: 'missing' | 'timeout' | 'spawn', message: string) {
    super(message)
    this.kind = kind
  }
}

export type TailscaleRunner = (args: string[], timeoutMs: number) => Promise<CommandResult>

export function tailscaleExecutable(
  env: Record<string, string | undefined> = process.env,
  platform: NodeJS.Platform = process.platform,
  exists: (file: string) => boolean = existsSync,
) {
  if (findExecutable('tailscale', { env, platform, isExecutable: exists })) return 'tailscale'
  if (platform === 'darwin') {
    const app = '/Applications/Tailscale.app/Contents/MacOS/Tailscale'
    return exists(app) ? app : 'tailscale'
  }
  if (!isWindows(platform)) return 'tailscale'
  const installed = win32.join(
    envValue(env, 'ProgramFiles', platform) || 'C:\\Program Files',
    'Tailscale',
    'tailscale.exe',
  )
  return exists(installed) ? installed : 'tailscale'
}

export function tailscaleFound() {
  return findExecutable(tailscaleExecutable()) !== null
}

export function spawnTailscale(executable?: string): TailscaleRunner {
  return (args, timeoutMs) =>
    new Promise((resolve, reject) => {
      const file = executable ?? tailscaleExecutable()
      if (!findExecutable(file)) {
        reject(new TailscaleCommandError('missing', `spawn ${file} ENOENT`))
        return
      }
      const child = spawnCommand(file, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, TAILSCALE_BE_CLI: '1' },
      })
      let stdout = ''
      let stderr = ''
      let timedOut = false
      const timer = setTimeout(() => {
        timedOut = true
        child.kill('SIGKILL')
      }, timeoutMs)
      child.stdout?.on('data', (chunk: Buffer) => {
        stdout += chunk.toString('utf8')
      })
      child.stderr?.on('data', (chunk: Buffer) => {
        stderr += chunk.toString('utf8')
      })
      child.once('error', (error: NodeJS.ErrnoException) => {
        clearTimeout(timer)
        reject(new TailscaleCommandError(error.code === 'ENOENT' ? 'missing' : 'spawn', error.message))
      })
      child.once('close', (code) => {
        clearTimeout(timer)
        if (timedOut) reject(new TailscaleCommandError('timeout', copyOf(tailscaleCopy).timeout(args[0])))
        else resolve({ code, stdout, stderr })
      })
    })
}

export interface TailscaleStatus {
  running: boolean | null
  dnsName: string | null
  httpsEnabled: boolean | null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function parseTailscaleStatus(text: string): TailscaleStatus | undefined {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return undefined
  }
  if (!isRecord(parsed)) return undefined
  const self = isRecord(parsed.Self) ? parsed.Self : undefined
  const dnsName = typeof self?.DNSName === 'string' ? self.DNSName.trim().replace(/\.$/, '') : ''
  return {
    running: parsed.BackendState === undefined ? null : parsed.BackendState === 'Running',
    dnsName: dnsName || null,
    httpsEnabled: isRecord(self?.CapMap) ? Object.hasOwn(self.CapMap, 'https') : null,
  }
}

export function serveCommand(localPort: number) {
  return ['serve', '--bg', `--https=${SERVE_PORT}`, `http://127.0.0.1:${localPort}`]
}

export function unserveCommand() {
  return ['serve', `--https=${SERVE_PORT}`, 'off']
}

export function tailnetUrl(dnsName: string) {
  return `https://${dnsName}/`
}

export type ServeRoot = { kind: 'none' } | { kind: 'ours' } | { kind: 'other'; target: string }

function proxyTarget(proxy: string) {
  if (/^\d+$/.test(proxy)) return { protocol: 'http:', host: '127.0.0.1', port: Number(proxy) }
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(proxy) ? proxy : `http://${proxy}`
  try {
    const url = new URL(withScheme)
    const port = url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80
    return { protocol: url.protocol, host: url.hostname, port }
  } catch {
    return undefined
  }
}

function reachesConsole(proxy: string, localPort: number) {
  const target = proxyTarget(proxy)
  return (
    target !== undefined &&
    target.protocol === 'http:' &&
    target.port === localPort &&
    ['127.0.0.1', 'localhost', '0.0.0.0'].includes(target.host)
  )
}

function describeHandler(handler: Record<string, unknown>) {
  if (typeof handler.Proxy === 'string') return handler.Proxy
  if (typeof handler.Path === 'string') return copyOf(tailscaleCopy).dir(handler.Path)
  if (typeof handler.Text === 'string') return copyOf(tailscaleCopy).text
  return copyOf(tailscaleCopy).unknownHandler
}

export function parseServeRoot(text: string, localPort: number): ServeRoot | undefined {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return undefined
  }
  if (parsed === null) return { kind: 'none' }
  if (!isRecord(parsed)) return undefined
  const tcp = isRecord(parsed.TCP) ? parsed.TCP[String(SERVE_PORT)] : undefined
  if (isRecord(tcp) && typeof tcp.TCPForward === 'string') {
    return { kind: 'other', target: copyOf(tailscaleCopy).tcp(tcp.TCPForward) }
  }
  const web = isRecord(parsed.Web) ? parsed.Web : {}
  for (const [hostPort, site] of Object.entries(web)) {
    if (hostPort.slice(hostPort.lastIndexOf(':') + 1) !== String(SERVE_PORT)) continue
    const handlers = isRecord(site) && isRecord(site.Handlers) ? site.Handlers : {}
    const root = handlers['/']
    if (!isRecord(root)) continue
    if (typeof root.Proxy === 'string' && reachesConsole(root.Proxy, localPort)) return { kind: 'ours' }
    return { kind: 'other', target: describeHandler(root) }
  }
  return { kind: 'none' }
}

export type StderrKind = 'not-running' | 'permission-denied' | 'https-disabled' | 'unknown'

const STDERR_PATTERNS: [RegExp, Exclude<StderrKind, 'unknown'>][] = [
  [/not logged in|logged out|needs? login|NeedsLogin/i, 'not-running'],
  [
    /doesn't appear to be running|tailscaled\.service not running|tailscale is stopped|failed to connect to local tailscale/i,
    'not-running',
  ],
  [/permission denied|access denied|must be root|operation not permitted|not the operator/i, 'permission-denied'],
  [/serve is not enabled|HTTPS (certificates? )?(is |are )?(not enabled|disabled)|enable HTTPS/i, 'https-disabled'],
]

export function classifyStderr(stderr: string): StderrKind {
  return STDERR_PATTERNS.find(([pattern]) => pattern.test(stderr))?.[1] ?? 'unknown'
}

export type TailscaleProblem =
  | 'missing'
  | 'not-running'
  | 'no-dns-name'
  | 'https-disabled'
  | 'permission-denied'
  | 'port-occupied'
  | 'timeout'
  | 'status-failed'
  | 'serve-status-failed'
  | 'serve-failed'

export type TailscaleResult =
  | { ok: true; url: string; published: boolean }
  | { ok: false; problem: TailscaleProblem; message: string }

interface MessageContext {
  localPort: number
  platform: NodeJS.Platform
  target?: string
  exitCode?: number | null
  command?: string
}

const ADMIN_DNS = 'https://login.tailscale.com/admin/dns'
const RETRY = (): string => copyOf(tailscaleCopy).retry

export function problemMessage(problem: TailscaleProblem, context: MessageContext) {
  const manual = `tailscale ${serveCommand(context.localPort).join(' ')}`
  switch (problem) {
    case 'missing':
      return copyOf(tailscaleCopy).notInstalled(RETRY())
    case 'not-running':
      return copyOf(tailscaleCopy).notRunning(RETRY())
    case 'no-dns-name':
      return copyOf(tailscaleCopy).noMagicDns(ADMIN_DNS, RETRY())
    case 'https-disabled':
      return copyOf(tailscaleCopy).noHttps(ADMIN_DNS, RETRY())
    case 'permission-denied':
      return context.platform === 'linux'
        ? copyOf(tailscaleCopy).noOperator(RETRY())
        : copyOf(tailscaleCopy).noPermission(manual)
    case 'port-occupied':
      return copyOf(tailscaleCopy).portTaken(SERVE_PORT, context.target, SERVE_PORT)
    case 'timeout':
      return copyOf(tailscaleCopy).timedOut(context.command ?? 'tailscale', RETRY())
    case 'status-failed':
      return copyOf(tailscaleCopy).statusFailed
    case 'serve-status-failed':
      return copyOf(tailscaleCopy).serveStatusFailed
    case 'serve-failed':
      return copyOf(tailscaleCopy).serveFailed(context.exitCode ?? copyOf(tailscaleCopy).unknown, manual)
  }
}

interface SetupOptions {
  run: TailscaleRunner
  localPort: number
  platform?: NodeJS.Platform
}

function fail(problem: TailscaleProblem, context: MessageContext): TailscaleResult {
  return { ok: false, problem, message: problemMessage(problem, context) }
}

async function runChecked(run: TailscaleRunner, args: string[], timeoutMs: number) {
  try {
    return { result: await run(args, timeoutMs) }
  } catch (error) {
    if (error instanceof TailscaleCommandError) return { error }
    throw error
  }
}

function problemFromStderr(stderr: string, fallback: TailscaleProblem): TailscaleProblem {
  const kind = classifyStderr(stderr)
  return kind === 'unknown' ? fallback : kind
}

export async function inspectTailscale({ run, localPort, platform = process.platform }: SetupOptions) {
  const context: MessageContext = { localPort, platform }
  const status = await runChecked(run, ['status', '--json'], STATUS_TIMEOUT_MS)
  if (status.error) {
    return fail(
      status.error.kind === 'missing' ? 'missing' : status.error.kind === 'timeout' ? 'timeout' : 'status-failed',
      {
        ...context,
        command: 'tailscale status',
      },
    )
  }
  const parsed = status.result.code === 0 ? parseTailscaleStatus(status.result.stdout) : undefined
  if (!parsed) return fail(problemFromStderr(status.result.stderr, 'status-failed'), context)
  if (parsed.running === false) return fail('not-running', context)
  if (!parsed.dnsName) return fail('no-dns-name', context)
  if (parsed.httpsEnabled === false) return fail('https-disabled', context)
  const serveStatus = await runChecked(run, ['serve', 'status', '--json'], STATUS_TIMEOUT_MS)
  if (serveStatus.error) {
    return fail(serveStatus.error.kind === 'timeout' ? 'timeout' : 'serve-status-failed', {
      ...context,
      command: 'tailscale serve status',
    })
  }
  const root =
    serveStatus.result.code === 0 ? parseServeRoot(serveStatus.result.stdout || 'null', localPort) : undefined
  if (!root) return fail(problemFromStderr(serveStatus.result.stderr, 'serve-status-failed'), context)
  if (root.kind === 'other') return fail('port-occupied', { ...context, target: root.target })
  return { ok: true as const, url: tailnetUrl(parsed.dnsName), published: root.kind === 'ours' }
}

export async function setupTailscaleServe(
  options: SetupOptions,
  mayServe: () => boolean = () => true,
): Promise<TailscaleResult> {
  const inspected = await inspectTailscale(options)
  if (!inspected.ok || inspected.published || !mayServe()) return inspected
  const context: MessageContext = { localPort: options.localPort, platform: options.platform ?? process.platform }
  const serve = await runChecked(options.run, serveCommand(options.localPort), SERVE_TIMEOUT_MS)
  if (serve.error) {
    return fail(serve.error.kind === 'timeout' ? 'timeout' : 'serve-failed', { ...context, command: 'tailscale serve' })
  }
  if (serve.result.code !== 0) {
    return fail(problemFromStderr(serve.result.stderr, 'serve-failed'), { ...context, exitCode: serve.result.code })
  }
  return { ok: true, url: inspected.url, published: true }
}

export type UnserveOutcome = 'gone' | 'missing' | 'not-running' | 'unreadable' | 'failed'

export async function removeTailscaleServe({ run, localPort }: SetupOptions): Promise<UnserveOutcome> {
  const status = await runChecked(run, ['status', '--json'], STATUS_TIMEOUT_MS)
  if (status.error) return status.error.kind === 'missing' ? 'missing' : 'unreadable'
  const parsed = status.result.code === 0 ? parseTailscaleStatus(status.result.stdout) : undefined
  if (!parsed) return classifyStderr(status.result.stderr) === 'not-running' ? 'not-running' : 'unreadable'
  if (parsed.running === false) return 'not-running'
  const serveStatus = await runChecked(run, ['serve', 'status', '--json'], STATUS_TIMEOUT_MS)
  if (serveStatus.error || serveStatus.result.code !== 0) return 'unreadable'
  const root = parseServeRoot(serveStatus.result.stdout || 'null', localPort)
  if (!root) return 'unreadable'
  if (root.kind !== 'ours') return 'gone'
  const unserve = await runChecked(run, unserveCommand(), SERVE_TIMEOUT_MS)
  return unserve.result?.code === 0 ? 'gone' : 'failed'
}
