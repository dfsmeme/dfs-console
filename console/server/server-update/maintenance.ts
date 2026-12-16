import type { MaintenanceView } from '../../shared/api.ts'

export const DRAIN_TIMEOUT_MS = 60_000
const DRAIN_POLL_MS = 100

export interface MaintenanceOptions {
  writing: () => number
  publish: (view: MaintenanceView | null) => void
  now?: () => number
}

export class MaintenanceLock {
  readonly #options: MaintenanceOptions
  #view: MaintenanceView | null = null

  constructor(options: MaintenanceOptions) {
    this.#options = options
  }

  get view() {
    return this.#view
  }

  get locked() {
    return this.#view !== null
  }

  begin(reason: MaintenanceView['reason'], to: string | null) {
    this.#view = { reason, to, since: (this.#options.now ?? Date.now)() }
    this.#options.publish(this.#view)
    return this.#view
  }

  end() {
    if (!this.#view) return
    this.#view = null
    this.#options.publish(null)
  }

  async drain(timeoutMs = DRAIN_TIMEOUT_MS) {
    const deadline = Date.now() + timeoutMs
    while (this.#options.writing() > 0) {
      if (Date.now() >= deadline) return false
      await new Promise((done) => setTimeout(done, DRAIN_POLL_MS))
    }
    return true
  }
}
