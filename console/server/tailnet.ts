import { copyOf } from '@dfs/contracts'
import { withDetail } from '../shared/error-detail.ts'
import { tailnetCopy } from './copy/tailnet.ts'
import {
  inspectTailscale,
  SERVE_TIMEOUT_MS,
  setupTailscaleServe,
  spawnTailscale,
  TailscaleCommandError,
  type TailscaleResult,
  type TailscaleRunner,
  unserveCommand,
} from './tailscale.ts'

const UNSERVE_FAILED = (): string => copyOf(tailnetCopy).unserveFailed(unserveCommand().join(' '))

export type TailnetState =
  | { kind: 'off' }
  | { kind: 'busy'; enabling: boolean }
  | { kind: 'on'; url: string }
  | { kind: 'problem'; message: string }

export function refuseTailscale(): TailscaleRunner {
  return async () => {
    throw new TailscaleCommandError('spawn', copyOf(tailnetCopy).envOff)
  }
}

export interface TailnetOptions {
  run: TailscaleRunner
  localPort: number
  platform?: NodeJS.Platform
}

export class Tailnet {
  readonly #options: TailnetOptions
  readonly #listeners = new Set<(state: TailnetState) => void>()
  #state: TailnetState = { kind: 'off' }
  #desired = false
  #applied: boolean | null = false
  #draining: Promise<void> | null = null

  constructor(options: TailnetOptions) {
    this.#options = options
  }

  get state() {
    return this.#state
  }

  onChange(listener: (state: TailnetState) => void) {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  apply(enabled: boolean) {
    this.#desired = enabled
    this.#draining ??= this.#drainLater()
    return this.#draining
  }

  async #drainLater() {
    await null
    try {
      await this.#drain()
    } finally {
      this.#draining = null
    }
  }

  #set(state: TailnetState) {
    this.#state = state
    for (const listener of this.#listeners) listener(state)
  }

  async #drain() {
    while (this.#applied !== this.#desired) {
      const target = this.#desired
      this.#set({ kind: 'busy', enabling: target })
      let next: TailnetState
      try {
        next = target ? await this.#publish() : await this.#unpublish()
      } catch (error) {
        next = {
          kind: 'problem',
          message: withDetail(copyOf(tailnetCopy).failed, (error as Error).message),
        }
      }
      this.#applied = next.kind === 'problem' ? null : target
      this.#set(next)
      if (this.#applied === null && this.#desired === target) return
    }
  }

  async #publish(): Promise<TailnetState> {
    const result = await setupTailscaleServe({
      run: this.#options.run,
      localPort: this.#options.localPort,
      platform: this.#options.platform,
    })
    return result.ok ? { kind: 'on', url: result.url } : { kind: 'problem', message: result.message }
  }

  async #unpublish(): Promise<TailnetState> {
    const inspected = await inspectTailscale({
      run: this.#options.run,
      localPort: this.#options.localPort,
      platform: this.#options.platform,
    })
    if (!inspected.ok || !inspected.published) return { kind: 'off' }
    try {
      const result = await this.#options.run(unserveCommand(), SERVE_TIMEOUT_MS)
      return result.code === 0 ? { kind: 'off' } : { kind: 'problem', message: UNSERVE_FAILED() }
    } catch (error) {
      if (error instanceof TailscaleCommandError) return { kind: 'problem', message: UNSERVE_FAILED() }
      throw error
    }
  }
}

export function tailnetStateOf(result: TailscaleResult | undefined): TailnetState {
  if (!result) return { kind: 'off' }
  if (!result.ok) return { kind: 'problem', message: result.message }
  if (!result.published) return { kind: 'problem', message: copyOf(tailnetCopy).notPublished }
  return { kind: 'on', url: result.url }
}

export async function readTailnet(enabled: boolean, localPort: number): Promise<TailnetState> {
  if (!enabled) return { kind: 'off' }
  return tailnetStateOf(await inspectTailscale({ run: spawnTailscale(), localPort }))
}
