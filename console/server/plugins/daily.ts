import { PluginDailyReply } from '@dfs/contracts'
import { askRunningPlugin } from './ask.ts'
import type { PluginHost } from './host.ts'

export const DAILY_FIRST_MS = 20_000
export const DAILY_CHECK_MS = 60_000
export const DAILY_RETRY_MS = 10 * 60_000
export const DAILY_LONGEST_MS = 24 * 60 * 60_000
const DAILY_ASK_TIMEOUT_MS = 15_000

export interface DailyPluginsOptions {
  host: Pick<PluginHost, 'plugins' | 'globalPlugins' | 'ensureStarted' | 'acquire'>
  paused?: () => boolean
  now?: () => number
}

export class DailyPlugins {
  readonly #options: DailyPluginsOptions
  readonly #next = new Map<string, number>()
  #timer: NodeJS.Timeout | null = null
  #ticking: Promise<void> | null = null

  constructor(options: DailyPluginsOptions) {
    this.#options = options
  }

  start() {
    if (this.#timer) return
    const again = () => {
      this.#timer = setTimeout(() => void this.tick().finally(() => this.#timer && again()), DAILY_CHECK_MS)
      this.#timer.unref()
    }
    this.#timer = setTimeout(() => void this.tick().finally(() => this.#timer && again()), DAILY_FIRST_MS)
    this.#timer.unref()
  }

  stop() {
    if (this.#timer) clearTimeout(this.#timer)
    this.#timer = null
  }

  tick() {
    this.#ticking ??= this.#tick().finally(() => {
      this.#ticking = null
    })
    return this.#ticking
  }

  async #tick() {
    if (this.#options.paused?.()) return
    const now = this.#options.now ?? Date.now
    for (const plugin of this.#options.host.globalPlugins) {
      const { id, daily } = plugin.manifest
      const next = this.#next.get(id)
      if (!daily || (next !== undefined && now() < next && next - now() <= DAILY_LONGEST_MS)) continue
      const status = await this.#options.host.ensureStarted(null, id).catch(() => undefined)
      const reply =
        status?.state === 'running'
          ? await askRunningPlugin(this.#options.host, plugin, '', {
              path: daily,
              body: {},
              answer: PluginDailyReply,
              timeoutMs: DAILY_ASK_TIMEOUT_MS,
            })
          : null
      const soonest = now() + DAILY_CHECK_MS
      this.#next.set(
        id,
        reply ? Math.min(now() + DAILY_LONGEST_MS, Math.max(soonest, reply.nextAt)) : now() + DAILY_RETRY_MS,
      )
    }
  }
}
