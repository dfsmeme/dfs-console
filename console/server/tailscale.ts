import { existsSync } from 'node:fs'
import { win32 } from 'node:path'
import { copyOf } from '@dfs/contracts'
import { envValue, findExecutable, isWindows, spawnCommand } from '@dfs/contracts/process'
import { tailscaleCopy } from './copy/tailscale.ts'
import { httpsPort, type localPorts } from './serve-ports.ts'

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
    dnsName: /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(dnsName) ? dnsName : null,
    httpsEnabled: isRecord(self?.CapMap) ? Object.hasOwn(self.CapMap, 'https') : null,
  }
}

export function serveCommand(localPort: number, port = SERVE_PORT) {
  return ['serve', '--bg', `--https=${port}`, `http://127.0.0.1:${localPort}`]
}

export function unserveCommand(port = SERVE_PORT) {
  return ['serve', `--https=${port}`, '--set-path=/', 'off']
}

export function tailnetUrl(dnsName: string, port = SERVE_PORT) {
  return new URL(`https://${dnsName}:${port}/`).href
}

export type ServeRoot = { kind: 'none' } | { kind: 'ours' } | { kind: 'other'; target: string }

function reachesConsole(proxy: string, localPort: number) {
  if (proxy === String(localPort)) return true
  return ['127.0.0.1', 'localhost'].some((host) => {
    const address = `${host}:${localPort}`
    return proxy === address || proxy === `http://${address}` || proxy === `http://${address}/`
  })
}

function describeHandler(handler: Record<string, unknown>) {
  if (typeof handler.Proxy === 'string') {
    const url = URL.parse(handler.Proxy)
    return url?.protocol === 'http:' || url?.protocol === 'https:' ? url.origin : copyOf(tailscaleCopy).unknownHandler
  }
  if (typeof handler.Path === 'string') return copyOf(tailscaleCopy).dir(handler.Path)
  if (typeof handler.Text === 'string') return copyOf(tailscaleCopy).text
  return copyOf(tailscaleCopy).unknownHandler
}

function rootOf(config: unknown, port: number, localPort: number, dnsName?: string): ServeRoot | undefined {
  if (config === null) return { kind: 'none' }
  if (!isRecord(config)) return
  const other: ServeRoot = { kind: 'other', target: 'Tailscale Serve' }
  for (const [key, map] of Object.entries(config)) {
    if (!['TCP', 'Web', 'AllowFunnel', 'Foreground', 'Services'].includes(key) || !isRecord(map)) return
    if (key === 'Foreground' || key === 'Services') {
      for (const child of Object.values(map)) {
        if (!isRecord(child)) return
        const root = rootOf(child, port, localPort)
        if (!root) return
        if (root.kind !== 'none') return other
      }
    }
    if (key === 'TCP' && Object.keys(map).some((k) => !/^[1-9]\d{0,4}$/.test(k) || Number(k) > 65535)) return
    if ((key === 'Web' || key === 'AllowFunnel') && Object.keys(map).some((k) => !/^.+:[1-9]\d{0,4}$/.test(k))) return
    if (
      key === 'AllowFunnel' &&
      Object.entries(map).some(([hp, allowed]) => hp.endsWith(`:${port}`) && allowed !== false)
    )
      return other
  }
  const tcp = isRecord(config.TCP) ? config.TCP[String(port)] : undefined
  if (tcp !== undefined) {
    if (!isRecord(tcp)) return
    if (typeof tcp.TCPForward === 'string') return { kind: 'other', target: copyOf(tailscaleCopy).tcp(tcp.TCPForward) }
    if (tcp.HTTPS !== true || Object.keys(tcp).length !== 1) return other
  }
  const sites = Object.entries(isRecord(config.Web) ? config.Web : {}).filter(([hp]) => hp.endsWith(`:${port}`))
  if (!sites.length) return tcp ? other : { kind: 'none' }
  const [hp, site] = sites[0]
  if (sites.length !== 1 || (dnsName && hp !== `${dnsName}:${port}`)) return other
  if (!isRecord(site) || !isRecord(site.Handlers)) return
  const root = site.Handlers['/']
  if (root === undefined) return other
  if (!isRecord(root)) return
  if (typeof root.Proxy === 'string' && reachesConsole(root.Proxy, localPort) && Object.keys(root).length === 1) {
    if (dnsName && !tcp) return
    return { kind: 'ours' }
  }
  return { kind: 'other', target: describeHandler(root) }
}

export function parseServeRoot(text: string, localPort: number, port = SERVE_PORT, dnsName?: string) {
  try {
    return rootOf(JSON.parse(text), port, localPort, dnsName)
  } catch {
    return undefined
  }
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
  | { ok: false; problem: TailscaleProblem; message: string; suggestion?: number }

interface MessageContext {
  platform: NodeJS.Platform
  port?: number
  target?: string
  exitCode?: number | null
  command?: string
}

const ADMIN_DNS = 'https://login.tailscale.com/admin/dns'
const RETRY = (): string => copyOf(tailscaleCopy).retry

export function problemMessage(problem: TailscaleProblem, context: MessageContext) {
  const manual = 'tailscale serve status'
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
      return copyOf(tailscaleCopy).portTaken(context.port ?? SERVE_PORT, context.target)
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
  port?: number
  ports?: typeof localPorts
  beforeWrite?: () => void
  run: TailscaleRunner
  localPort: number
  platform?: NodeJS.Platform
}

function fail(problem: TailscaleProblem, context: MessageContext): Extract<TailscaleResult, { ok: false }> {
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

export async function inspectTailscale({
  run,
  localPort,
  port = SERVE_PORT,
  ports,
  platform = process.platform,
}: SetupOptions) {
  const context: MessageContext = { port, platform }
  if (!httpsPort.safeParse(port).success) return fail('serve-status-failed', context)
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
  if (parsed.running === null) return fail('status-failed', context)
  if (!parsed.dnsName) return fail('no-dns-name', context)
  if (parsed.httpsEnabled === false) return fail('https-disabled', context)
  const serveStatus = await runChecked(run, ['serve', 'status', '--json'], STATUS_TIMEOUT_MS)
  if (serveStatus.error) {
    return fail(serveStatus.error.kind === 'timeout' ? 'timeout' : 'serve-status-failed', {
      ...context,
      command: 'tailscale serve status',
    })
  }
  const text = serveStatus.result.stdout
  const root = serveStatus.result.code === 0 ? parseServeRoot(text, localPort, port, parsed.dnsName) : undefined
  if (!root) return fail(problemFromStderr(serveStatus.result.stderr, 'serve-status-failed'), context)
  const url = tailnetUrl(parsed.dnsName, port)
  if (root.kind === 'ours') return { ok: true as const, url, published: true }
  const inventory = ports ? await ports() : undefined
  if (root.kind === 'other' || inventory?.blocked.has(port) || port === localPort) {
    const candidates = inventory?.preferred.length
      ? inventory.preferred
      : Array.from({ length: 32 }, (_, i) => 8443 + i)
    const suggestion =
      inventory &&
      candidates.find(
        (candidate) =>
          candidate !== localPort &&
          candidate !== port &&
          !inventory.blocked.has(candidate) &&
          parseServeRoot(text, localPort, candidate, parsed.dnsName ?? undefined)?.kind === 'none',
      )
    return {
      ...fail('port-occupied', {
        ...context,
        target: root.kind === 'other' ? root.target : copyOf(tailscaleCopy).local,
      }),
      suggestion: suggestion ?? undefined,
    }
  }
  if (inventory === null) return { ...fail('serve-status-failed', context), message: copyOf(tailscaleCopy).unchecked }
  return { ok: true as const, url, published: false }
}

export async function setupTailscaleServe(
  options: SetupOptions,
  mayServe: () => boolean = () => true,
): Promise<TailscaleResult> {
  const inspected = await inspectTailscale(options)
  if (!inspected.ok || inspected.published || !mayServe()) return inspected
  const inventory = await options.ports?.()
  const checked = await inspectTailscale({
    ...options,
    ports: inventory === undefined ? undefined : async () => inventory,
  })
  if (!checked.ok || checked.published || checked.url !== inspected.url || !mayServe()) return checked
  const context: MessageContext = {
    port: options.port,
    platform: options.platform ?? process.platform,
  }
  options.beforeWrite?.()
  const serve = await runChecked(options.run, serveCommand(options.localPort, options.port), SERVE_TIMEOUT_MS)
  const confirmed = await inspectTailscale(options)
  if (confirmed.ok && confirmed.published && confirmed.url === checked.url) return confirmed
  if (!confirmed.ok && confirmed.problem === 'port-occupied') return confirmed
  if (serve.error) {
    return fail(serve.error.kind === 'timeout' ? 'timeout' : 'serve-failed', { ...context, command: 'tailscale serve' })
  }
  if (serve.result.code !== 0) {
    return fail(problemFromStderr(serve.result.stderr, 'serve-failed'), { ...context, exitCode: serve.result.code })
  }
  return confirmed.ok ? { ...fail('serve-failed', context), message: copyOf(tailscaleCopy).unconfirmed } : confirmed
}

export type UnserveOutcome = 'gone' | 'missing' | 'not-running' | 'unreadable' | 'failed'

export async function removeTailscaleServe({
  run,
  localPort,
  port = SERVE_PORT,
}: SetupOptions): Promise<UnserveOutcome> {
  const status = await runChecked(run, ['status', '--json'], STATUS_TIMEOUT_MS)
  if (status.error) return status.error.kind === 'missing' ? 'missing' : 'unreadable'
  const parsed = status.result.code === 0 ? parseTailscaleStatus(status.result.stdout) : undefined
  if (!parsed) return classifyStderr(status.result.stderr) === 'not-running' ? 'not-running' : 'unreadable'
  if (parsed.running === false) return 'not-running'
  if (parsed.running === null) return 'unreadable'
  const dnsName = parsed.dnsName
  if (!dnsName || !httpsPort.safeParse(port).success) return 'unreadable'
  const read = async () => {
    const response = await runChecked(run, ['serve', 'status', '--json'], STATUS_TIMEOUT_MS)
    if (response.result?.code !== 0) return
    try {
      const config = JSON.parse(response.result.stdout)
      const root = rootOf(config, port, localPort, dnsName)
      const proxy = config?.Web?.[`${dnsName}:${port}`]?.Handlers?.['/']?.Proxy
      if (root?.kind === 'other' && typeof proxy === 'string' && reachesConsole(proxy, localPort)) return
      return root
    } catch {
      return undefined
    }
  }
  const original = await read()
  if (!original) return 'unreadable'
  if (original.kind !== 'ours') return 'gone'
  const fresh = await read()
  if (!fresh) return 'unreadable'
  if (fresh.kind !== 'ours') return 'gone'
  await runChecked(run, unserveCommand(port), SERVE_TIMEOUT_MS)
  const after = await read()
  return !after ? 'unreadable' : after.kind === 'ours' ? 'failed' : 'gone'
}
