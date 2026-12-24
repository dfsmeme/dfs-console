import type { Duplex } from 'node:stream'
import type { Language } from '@dfs/contracts'
import {
  type ConsoleToDesktop,
  DESKTOP_ENV,
  type IdleReason,
  isDesktopMessage,
  type UpdateMode,
  type UpdateState,
} from '@dfs/contracts/desktop'
import { windowStream } from '@dfs/contracts/local-control'

type Env = Record<string, string | undefined>

export interface BusyCounts {
  running: number
  waiting: number
}

export function takeDesktopFlag(env: Env) {
  const desktop = env[DESKTOP_ENV] === '1'
  delete env[DESKTOP_ENV]
  return desktop
}

export interface DesktopPort {
  send(message: ConsoleToDesktop): void
  onMessage(listener: (message: unknown) => void): void
  onDisconnect(listener: () => void): void
}

export class WindowPort implements DesktopPort {
  #stream: ReturnType<typeof windowStream> | null = null
  #receive: (message: unknown) => void = () => {}
  #disconnect: () => void = () => {}

  attach(stream: Duplex) {
    this.#stream?.close()
    const port = windowStream(stream, this.#receive, () => {
      if (this.#stream !== port) return
      this.#stream = null
      this.#disconnect()
    })
    this.#stream = port
  }

  get attached() {
    return this.#stream !== null
  }

  send(message: ConsoleToDesktop) {
    this.#stream?.send(message)
  }
  onMessage(listener: (message: unknown) => void) {
    this.#receive = listener
  }
  onDisconnect(listener: () => void) {
    this.#disconnect = listener
  }
  close() {
    this.#stream?.close()
  }
}

export class DesktopChannel {
  readonly #port: DesktopPort
  #lastBusy = ''
  #update: UpdateState | null = null
  #idle: (() => Promise<IdleReason[]>) | null = null

  constructor(port: DesktopPort) {
    this.#port = port
    port.onDisconnect(() => {
      this.#update = null
    })
    port.onMessage((message) => {
      if (!isDesktopMessage(message)) return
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
    this.#lastBusy = ''
    this.#port.send({ type: 'ready', origin })
  }

  busy(counts: BusyCounts) {
    const key = `${counts.running}/${counts.waiting}`
    if (key === this.#lastBusy) return
    this.#lastBusy = key
    this.#port.send({ type: 'busy', ...counts })
  }
}
