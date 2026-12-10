import type { ServerEvent } from '../../../shared/api'
import { EVENTS_PATH, HEALTH_PATH } from './api'
import { openEventSocket, shareWhileShown } from './event-socket'

type Listener = (event: ServerEvent) => void

const listeners = new Set<Listener>()

const shared = shareWhileShown(() =>
  openEventSocket<ServerEvent>({
    path: EVENTS_PATH(),
    healthPath: HEALTH_PATH(),
    onMessage: (event) => {
      for (const listener of listeners) listener(event)
    },
  }),
)

export function subscribeEvents(listener: Listener) {
  listeners.add(listener)
  const release = shared.acquire()
  return () => {
    listeners.delete(listener)
    release()
  }
}
