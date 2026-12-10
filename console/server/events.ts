import type { ConsoleEvent } from '../shared/api.ts'

type Listener = (event: ConsoleEvent) => void

export class EventHub {
  readonly #listeners = new Set<Listener>()

  subscribe(listener: Listener) {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  publish(event: ConsoleEvent) {
    for (const listener of this.#listeners) listener(event)
  }
}
