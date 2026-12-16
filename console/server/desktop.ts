import type { Language } from '@dfs/contracts'
import {
  type ConsoleToDesktop,
  DESKTOP_ENV,
  type IdleReason,
  isDesktopMessage,
  type UpdateMode,
  type UpdateState,
} from '@dfs/contracts/desktop'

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
  #idle: (() => Promise<IdleReason[]>) | null = null

  constructor(port: DesktopPort, options: { issueCode: () => string }) {
    this.#port = port
    port.onMessage((message) => {
      if (!isDesktopMessage(message)) return
      if (message.type === 'pair') port.send({ type: 'pair', code: options.issueCode() })
      if (message.type === 'update') this.#update = message.state
      if (message.type === 'idle-query') void this.#answerIdle(message.id)
    })
  }

  answerIdleWith(idle: () => Promise<IdleReason[]>) {
    this.#idle = idle
  }

  async #answerIdle(id: number) {
    let reasons: IdleReason[]
    try {
      reasons = this.#idle ? await this.#idle() : ['no-answer']
    } catch {
      reasons = ['no-answer']
    }
    this.#port.send({ type: 'idle', id, reasons })
  }

  setMaintenance(patch: { enabled?: boolean; startHour?: number }) {
    this.#port.send({ type: 'update-maintenance', ...patch })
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

  setUpdateMode(mode: UpdateMode) {
    this.#port.send({ type: 'update-mode', mode })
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
