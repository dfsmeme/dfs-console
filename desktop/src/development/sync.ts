import { setTimeout as delay } from 'node:timers/promises'
import { type DevelopmentBuild, openDevelopment } from '../../scripts/dev-sync.ts'
import type { DevelopmentState } from '../client/ui-state.ts'

export interface Preview {
  commit: () => void
  discard: () => void
}

export class Editing extends Error {}

export interface Enrollment {
  source: string
  publicKey: string
}

interface Options {
  root: string
  preview: (build: DevelopmentBuild) => Promise<Preview>
  changed: () => void
}

export class ClientSync {
  readonly #options: Options
  #controller: AbortController | null = null
  #task: Promise<void> | null = null
  #state: DevelopmentState = { version: null, status: 'idle' }

  constructor(options: Options) {
    this.#options = options
  }

  get running() {
    return this.#controller !== null
  }

  state() {
    return this.#state
  }

  #set(status: DevelopmentState['status'], version = this.#state.version) {
    if (status === this.#state.status && version === this.#state.version) return
    this.#state = { status, version }
    this.#options.changed()
  }

  start(follow: boolean, enrollment?: Enrollment) {
    if (this.running) return
    const controller = new AbortController()
    this.#controller = controller
    this.#task = this.#run(controller.signal, follow, enrollment).finally(() => {
      this.#controller = null
      this.#task = null
      if (controller.signal.aborted) this.#state = { ...this.#state, status: 'idle' }
      this.#options.changed()
    })
  }

  async stop() {
    if (!this.#controller) return
    this.#set('stopping')
    this.#controller.abort()
    await this.#task
  }

  async #run(signal: AbortSignal, follow: boolean, enrollment?: Enrollment) {
    let sync: ReturnType<typeof openDevelopment> | undefined
    try {
      sync = openDevelopment({ root: this.#options.root, target: 'client', ...enrollment })
      signal.addEventListener('abort', sync.stop, { once: true })
      const current = sync.current()
      if (!follow) {
        if (current) await this.#restore(current, signal)
        return
      }
      this.#set('running')
      while (!signal.aborted) {
        let pending: Preview | undefined
        try {
          const build = await sync.sync(async (next) => {
            const page = await this.#options.preview(next)
            pending = page
            return async () => {
              pending = undefined
              page.discard()
            }
          })
          if (pending) pending.commit()
          else if (build.version !== this.#state.version) await this.#restore(build, signal)
          if (signal.aborted && !pending) return
          this.#set(signal.aborted ? 'stopping' : 'running', build.version)
        } catch (error) {
          pending?.discard()
          if (!signal.aborted) this.#set(error instanceof Editing ? 'waiting' : 'failed')
        }
        await delay(3000, undefined, { signal })
      }
    } catch {
      if (!signal.aborted) this.#set('failed')
    } finally {
      sync?.stop()
    }
  }

  async #restore(current: DevelopmentBuild, signal: AbortSignal) {
    const page = await this.#options.preview(current)
    if (signal.aborted) return page.discard()
    try {
      page.commit()
      this.#set('idle', current.version)
    } catch (error) {
      page.discard()
      throw error
    }
  }
}
