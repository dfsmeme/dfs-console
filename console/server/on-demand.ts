import type { IdleReason } from '@dfs/contracts/desktop'
import type { ControlAction } from './control-socket.ts'
import type { IdleCheck } from './idle.ts'

const CHECK_MS = 60_000

export interface OnDemandOptions {
  on: boolean
  idle: () => Promise<IdleReason[]>
  watched: () => boolean
  resident: () => Promise<boolean>
  release: () => Promise<boolean>
  checkMs?: number
}

export class OnDemand {
  readonly #options: OnDemandOptions
  #timer: ReturnType<typeof setInterval> | null = null
  #checking = false
  on = false

  constructor(options: OnDemandOptions) {
    this.#options = options
    this.set(options.on)
  }

  set(on: boolean) {
    this.on = on
    this.stop()
    if (!on) return
    this.#timer = setInterval(() => void this.check(), this.#options.checkMs ?? CHECK_MS)
    this.#timer.unref()
  }

  async check() {
    if (!this.on || this.#checking) return false
    this.#checking = true
    const { idle, watched, resident, release } = this.#options
    try {
      if (watched() || (await idle()).length || (await resident()) || watched() || !this.on) return false
      return await release()
    } catch {
      return false
    } finally {
      this.#checking = false
    }
  }

  stop() {
    if (this.#timer) clearInterval(this.#timer)
    this.#timer = null
  }
}

export function countActivity(
  actions: Record<string, ControlAction>,
  idle: Pick<IdleCheck, 'beginWrite'> | null,
): Record<string, ControlAction> {
  if (!idle) return actions
  return Object.fromEntries(
    Object.entries(actions).map(([name, action]) => [
      name,
      async (body: unknown, signal: AbortSignal) => {
        const done = idle.beginWrite()
        try {
          return await action(body, signal)
        } finally {
          done()
        }
      },
    ]),
  )
}
