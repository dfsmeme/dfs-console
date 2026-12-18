interface QuitEvent {
  preventDefault(): void
}

interface QuitOptions {
  confirm: () => boolean
  accept: () => void
  running: () => boolean
  stop: () => Promise<void>
  exit: () => void
}

export class QuitFlow {
  readonly #options: QuitOptions
  #accepted = false
  #leaving = false

  constructor(options: QuitOptions) {
    this.#options = options
  }

  get accepted() {
    return this.#accepted
  }

  beforeQuit(event: QuitEvent) {
    if (this.#accepted) return
    if (!this.#options.confirm()) return event.preventDefault()
    this.#accepted = true
    this.#options.accept()
  }

  willQuit(event: QuitEvent) {
    if (this.#leaving) return event.preventDefault()
    if (!this.#options.running()) return
    this.#leaving = true
    event.preventDefault()
    void this.#options.stop().finally(this.#options.exit)
  }
}
