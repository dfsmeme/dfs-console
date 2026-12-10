import type { Language } from '@dfs/contracts'
import { type ConsoleToDesktop, DESKTOP_ENV, isDesktopMessage, type UpdateState } from '@dfs/contracts/desktop'

type Env = Record<string, string | undefined>

export interface DesktopPort {
  send(message: ConsoleToDesktop): void
  onMessage(listener: (message: unknown) => void): void
  onDisconnect(listener: () => void): void
}

type IpcProcess = Pick<NodeJS.Process, 'send' | 'connected' | 'on' | 'once'>

export interface BusyCounts {
  running: number
  waiting: number
}

export function takeDesktopFlag(env: Env) {
  const desktop = env[DESKTOP_ENV] === '1'
  delete env[DESKTOP_ENV]
  return desktop
}

export function processPort(proc: IpcProcess = process): DesktopPort | null {
  const send = proc.send?.bind(proc)
  if (!send) return null
  return {
    send: (message) => {
      if (proc.connected) send(message)
    },
    onMessage: (listener) => {
      proc.on('message', listener)
    },
    onDisconnect: (listener) => {
      if (!proc.connected) {
        queueMicrotask(listener)
        return
      }
      proc.once('disconnect', listener)
    },
  }
}

export class DesktopChannel {
  readonly #port: DesktopPort
  #lastBusy = ''
  #update: UpdateState | null = null

  constructor(port: DesktopPort, options: { issueCode: () => string }) {
    this.#port = port
    port.onMessage((message) => {
      if (!isDesktopMessage(message)) return
      if (message.type === 'pair') port.send({ type: 'pair', code: options.issueCode() })
      if (message.type === 'update') this.#update = message.state
    })
  }

  get update() {
    return this.#update
  }

  checkUpdate() {
    this.#port.send({ type: 'update-check' })
  }

  installUpdate() {
    this.#port.send({ type: 'update-install' })
  }

  language(language: Language) {
    this.#port.send({ type: 'language', language })
  }

  ready(origin: string) {
    this.#port.send({ type: 'ready', origin })
  }

  locked(message: string) {
    this.#port.send({ type: 'locked', message })
  }

  busy(counts: BusyCounts) {
    const key = `${counts.running}/${counts.waiting}`
    if (key === this.#lastBusy) return
    this.#lastBusy = key
    this.#port.send({ type: 'busy', ...counts })
  }
}
