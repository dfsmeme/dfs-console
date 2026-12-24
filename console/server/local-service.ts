import { copyOf } from '@dfs/contracts'
import type { IdleReason } from '@dfs/contracts/desktop'
import { releaseOf } from '@dfs/updater/server-manifest'
import type { Hono } from 'hono'
import {
  LOCAL_SERVICE_PATH,
  type LocalServiceStopMode,
  type LocalServiceStopResponse,
  type LocalServiceView,
  type MaintenanceView,
} from '../shared/api.ts'
import type { AppEnv } from './app.ts'
import { localServiceCopy } from './copy/local-service.ts'
import { readPackageVersion } from './service/install.ts'
import { blocking } from './service/instance.ts'
import type { LoginItem } from './service/login-item.ts'

export const STOP_POLL_MS = 5000
export const STOP_LEASE_MS = 60_000

interface StopAttempt {
  command?: string
  unattended?: boolean
  reasons: IdleReason[]
  lock: MaintenanceView
}

function stopReasons(reasons: IdleReason[]) {
  const work = blocking(reasons)
  if (!work.length && reasons.includes('write')) work.push('write')
  return work
}
const STOP_MODES: readonly LocalServiceStopMode[] = ['check', 'wait', 'now']

export interface StopLock {
  readonly view: MaintenanceView | null
  begin(reason: 'stop', to: null): MaintenanceView
  end(): void
}

export interface LocalServiceOptions {
  version: string
  platform: LocalServiceView['platform']
  loginItem: LoginItem
  idle: () => Promise<IdleReason[]>
  lock: StopLock
  shutdown: () => void
  stoppedByUser?: () => void
  log: (line: string) => void
  pollMs?: number
}

export function packageRelease(packageRoot: string) {
  try {
    const version = readPackageVersion(packageRoot)
    return releaseOf(version.version, version.build)
  } catch {
    return ''
  }
}

export class StopRefused extends Error {}

export class LocalService {
  readonly #options: LocalServiceOptions
  #timer: ReturnType<typeof setTimeout> | null = null
  #pending: StopAttempt | null = null
  #stopped = false

  constructor(options: LocalServiceOptions) {
    this.#options = options
  }

  async view(): Promise<LocalServiceView> {
    let autostart: boolean | null = null
    let problem: string | null = null
    try {
      autostart = await this.#options.loginItem.enabled()
    } catch (error) {
      problem = (error as Error).message
    }
    return {
      version: this.#options.version,
      platform: this.#options.platform,
      autostart,
      problem,
      busy: stopReasons(await this.#options.idle()),
      waiting: this.#pending?.reasons ?? null,
    }
  }

  async setAutostart(on: boolean) {
    await this.#options.loginItem.set(on)
    this.#options.log(copyOf(localServiceCopy).autostartLog(on))
  }

  #begin(command?: string): StopAttempt {
    if (this.#options.lock.view || this.#stopped || this.#pending)
      throw new StopRefused(copyOf(localServiceCopy).unavailable)
    const lock = this.#options.lock.begin('stop', null)
    this.#pending = { command, lock, reasons: [] }
    return this.#pending
  }

  #current(attempt: StopAttempt) {
    return this.#pending === attempt && this.#options.lock.view === attempt.lock
  }

  async stop(mode: LocalServiceStopMode): Promise<LocalServiceStopResponse> {
    const reason = this.#options.lock.view?.reason
    if (reason === 'update' || reason === 'verify') throw new StopRefused(copyOf(localServiceCopy).updating)
    if (mode === 'now' && this.#pending) this.cancel()
    if (this.#pending) return { stopped: false, reasons: this.#pending.reasons }
    if (mode === 'check') {
      const busy = stopReasons(await this.#options.idle())
      if (busy.length) return { stopped: false, reasons: busy }
    }
    const attempt = this.#begin()
    try {
      if (mode === 'wait') {
        const busy = stopReasons(await this.#options.idle())
        if (!this.#current(attempt)) throw new StopRefused(copyOf(localServiceCopy).cancelLog)
        if (busy.length) this.#options.log(copyOf(localServiceCopy).waitLog(busy.join(', ')))
      }
      return await this.#poll(attempt, mode)
    } catch (error) {
      if (this.#pending === attempt) this.cancel()
      throw error
    }
  }

  async release() {
    if (this.#options.lock.view || this.#stopped || this.#pending) return false
    if ((await this.#options.idle()).length) return false
    const attempt = this.#begin()
    attempt.unattended = true
    return (await this.#poll(attempt, 'check')).stopped
  }

  beginCommand(command: string, force: boolean) {
    if (force && this.#pending) this.cancel()
    const attempt = this.#begin(command)
    this.#renew(attempt)
  }

  async pollCommand(command: string, force: boolean) {
    const attempt = this.#pending
    if (!attempt || attempt.command !== command || !this.#current(attempt))
      throw new StopRefused(copyOf(localServiceCopy).cancelLog)
    this.#renew(attempt)
    return this.#poll(attempt, force ? 'now' : 'wait')
  }

  #renew(attempt: StopAttempt) {
    if (this.#timer) clearTimeout(this.#timer)
    this.#timer = setTimeout(() => {
      if (this.#pending === attempt) this.cancel()
    }, STOP_LEASE_MS)
    this.#timer.unref?.()
  }

  cancel(command?: string) {
    const attempt = this.#pending
    if (!attempt || (command !== undefined && attempt.command !== command)) return false
    this.close()
    if (this.#options.lock.view === attempt.lock) this.#options.lock.end()
    this.#options.log(copyOf(localServiceCopy).cancelLog)
    return true
  }

  close() {
    if (this.#timer) clearTimeout(this.#timer)
    this.#timer = null
    this.#pending = null
  }

  async #poll(attempt: StopAttempt, mode: LocalServiceStopMode): Promise<LocalServiceStopResponse> {
    const busy = stopReasons(await this.#options.idle())
    if (!this.#current(attempt)) throw new StopRefused(copyOf(localServiceCopy).cancelLog)
    if (mode === 'now' || !busy.length) {
      if (busy.length) this.#options.log(copyOf(localServiceCopy).forcedLog(busy.join(', ')))
      this.#stopped = true
      this.close()
      this.#options.log(copyOf(localServiceCopy).stopLog)
      if (!attempt.command && !attempt.unattended) this.#options.stoppedByUser?.()
      this.#options.shutdown()
      return { stopped: true, reasons: busy }
    }
    attempt.reasons = busy
    if (mode === 'check') this.cancel()
    else if (!attempt.command) {
      this.#timer = setTimeout(() => {
        this.#timer = null
        if (this.#current(attempt))
          void this.#poll(attempt, 'wait').catch(() => {
            if (this.#pending === attempt) this.cancel()
          })
      }, this.#options.pollMs ?? STOP_POLL_MS)
      this.#timer.unref?.()
    }
    return { stopped: false, reasons: busy }
  }
}

export function controlStop(service: LocalService, instanceId: string, body: unknown, signal: AbortSignal) {
  const request = body as {
    pid?: unknown
    instanceId?: unknown
    command?: unknown
    phase?: unknown
    force?: unknown
  } | null
  if (
    !request ||
    request.pid !== process.pid ||
    request.instanceId !== instanceId ||
    typeof request.command !== 'string' ||
    !/^[0-9a-f]{32}$/.test(request.command)
  )
    throw new StopRefused(copyOf(localServiceCopy).unavailable)
  const { command, phase } = request
  if (phase === 'cancel') return { cancelled: service.cancel(command) }
  signal.throwIfAborted()
  signal.addEventListener('abort', () => service.cancel(command), { once: true })
  if (phase === 'begin') {
    service.beginCommand(command, request.force === true)
    return { ok: true }
  }
  if (phase === 'poll') return service.pollCommand(command, request.force === true)
  throw new StopRefused(copyOf(localServiceCopy).badMode)
}

export function mountLocalServiceRoutes(app: Hono<AppEnv>, service: LocalService | null) {
  const path = LOCAL_SERVICE_PATH.replace(/^\/api/, '')
  const guard = (onHost: boolean | undefined) => {
    if (onHost !== true) return { error: copyOf(localServiceCopy).hostOnly, status: 403 as const }
    if (!service) return { error: copyOf(localServiceCopy).notService, status: 404 as const }
    return null
  }

  app.get(path, async (c) => {
    const refused = guard(c.env?.onHost)
    if (refused || !service) return c.json({ error: refused?.error }, refused?.status ?? 404)
    return c.json(await service.view())
  })

  app.post(`${path}/stop`, async (c) => {
    const refused = guard(c.env?.onHost)
    if (refused || !service) return c.json({ error: refused?.error }, refused?.status ?? 404)
    const body = (await c.req.json().catch(() => null)) as { mode?: unknown } | null
    const mode = body?.mode as LocalServiceStopMode
    if (!STOP_MODES.includes(mode)) return c.json({ error: copyOf(localServiceCopy).badMode }, 400)
    try {
      return c.json(await service.stop(mode))
    } catch (error) {
      if (error instanceof StopRefused) return c.json({ error: error.message }, 409)
      throw error
    }
  })

  app.post(`${path}/cancel`, (c) => {
    const refused = guard(c.env?.onHost)
    if (refused || !service) return c.json({ error: refused?.error }, refused?.status ?? 404)
    return c.json({ ok: service.cancel() })
  })

  app.post(`${path}/autostart`, async (c) => {
    const refused = guard(c.env?.onHost)
    if (refused || !service) return c.json({ error: refused?.error }, refused?.status ?? 404)
    const body = (await c.req.json().catch(() => null)) as { enabled?: unknown } | null
    if (typeof body?.enabled !== 'boolean') return c.json({ error: copyOf(localServiceCopy).badAutostart }, 400)
    try {
      await service.setAutostart(body.enabled)
    } catch (error) {
      return c.json({ error: copyOf(localServiceCopy).autostartFailed((error as Error).message) }, 500)
    }
    return c.json(await service.view())
  })
}
