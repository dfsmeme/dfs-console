import { appUrl } from './app-url'
import { openEventSocket, shareWhileShown } from './event-socket'

export function pluginEvents<E>() {
  const listeners = new Set<(event: E) => void>()
  const shared = shareWhileShown(() =>
    openEventSocket<E>({
      path: appUrl('api/events'),
      healthPath: appUrl('api/health'),
      onMessage: (event) => {
        for (const listener of listeners) listener(event)
      },
    }),
  )
  return (listener: (event: E) => void) => {
    listeners.add(listener)
    const release = shared.acquire()
    return () => {
      listeners.delete(listener)
      release()
    }
  }
}
