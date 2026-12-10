import type { ThreadEvent, ThreadStreamMessage } from '../../shared/api.ts'

type Listener = (event: ThreadEvent) => void

interface Subscriber {
  event: Listener
  gone: () => void
}

export function parseSeq(value: string | null | undefined) {
  if (!value) return 0
  const seq = Number(value)
  return Number.isSafeInteger(seq) && seq > 0 ? seq : 0
}

export class ThreadEventBus {
  readonly #subscribers = new Map<string, Set<Subscriber>>()

  subscribe(threadId: string, listener: Listener, gone: () => void = () => {}) {
    let subscribers = this.#subscribers.get(threadId)
    if (!subscribers) {
      subscribers = new Set()
      this.#subscribers.set(threadId, subscribers)
    }
    const subscriber: Subscriber = { event: listener, gone }
    subscribers.add(subscriber)
    return () => {
      subscribers.delete(subscriber)
      if (!subscribers.size && this.#subscribers.get(threadId) === subscribers) this.#subscribers.delete(threadId)
    }
  }

  publish(event: ThreadEvent) {
    for (const subscriber of this.#subscribers.get(event.threadId) ?? []) subscriber.event(event)
  }

  end(threadId: string) {
    const subscribers = this.#subscribers.get(threadId)
    this.#subscribers.delete(threadId)
    for (const subscriber of subscribers ?? []) subscriber.gone()
  }

  follow(options: {
    threadId: string
    afterSeq: number
    backlog: (afterSeq: number) => ThreadEvent[]
    send: (message: ThreadStreamMessage) => void
    gone?: () => void
  }) {
    let lastSent = options.afterSeq
    const deliver = (event: ThreadEvent) => {
      if (event.seq <= lastSent) return
      lastSent = event.seq
      options.send(event)
    }
    let replaying = true
    const live: ThreadEvent[] = []
    const unsubscribe = this.subscribe(
      options.threadId,
      (event) => {
        if (replaying) live.push(event)
        else deliver(event)
      },
      options.gone,
    )
    let events: ThreadEvent[]
    try {
      events = options.backlog(options.afterSeq)
    } catch (error) {
      unsubscribe()
      throw error
    }
    for (const event of events) lastSent = Math.max(lastSent, event.seq)
    options.send({ kind: 'backlog', seq: lastSent, events })
    replaying = false
    for (const event of live.splice(0)) deliver(event)
    return unsubscribe
  }
}
