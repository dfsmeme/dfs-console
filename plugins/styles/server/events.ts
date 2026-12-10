import type { ServerEvent } from '../shared/api.ts'

type Listener = (event: ServerEvent) => void

export class EventHub {
  private listeners = new Set<Listener>()

  subscribe(listener: Listener) {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  publish(event: ServerEvent) {
    for (const listener of this.listeners) listener(event)
  }
}
