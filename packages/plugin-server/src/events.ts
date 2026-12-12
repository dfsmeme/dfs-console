type Listener<E> = (event: E) => void

export class EventHub<E> {
  private listeners = new Set<Listener<E>>()

  subscribe(listener: Listener<E>) {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  publish(event: E) {
    for (const listener of this.listeners) listener(event)
  }
}
