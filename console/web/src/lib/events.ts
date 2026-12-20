import { keepUnsaved } from '@dfs/ui/lib/page-version'
import { useEffect, useRef } from 'react'
import type { ConsoleEvent } from '../../../shared/api'
import { CONSOLE_EVENTS_PATH } from '../../../shared/event-stream'
import { openConsoleSocket } from './console-socket'
import { openWhileShown } from './while-shown'

export interface ConsoleEventSubscriber {
  onEvent: (event: ConsoleEvent) => void
  onReconnect?: () => void
  onDrop?: () => void
}

const subscribers = new Set<ConsoleEventSubscriber>()
let stop: (() => void) | null = null

function connect(reopened: boolean) {
  return openConsoleSocket<ConsoleEvent>({
    path: () => CONSOLE_EVENTS_PATH,
    reopened,
    requests: true,
    onMessage: (event, reply) => {
      if (event.type === 'unsaved-query') {
        void keepUnsaved().then((unsaved) => reply({ type: 'unsaved', id: event.id, unsaved }))
        return
      }
      for (const subscriber of subscribers) subscriber.onEvent(event)
    },
    onDrop: () => {
      for (const subscriber of subscribers) subscriber.onDrop?.()
    },
    onOpen: (reconnected) => {
      if (reconnected) for (const subscriber of subscribers) subscriber.onReconnect?.()
    },
  })
}

export function subscribeConsoleEvents(subscriber: ConsoleEventSubscriber) {
  subscribers.add(subscriber)
  stop ??= openWhileShown(connect)
  return () => {
    subscribers.delete(subscriber)
    if (subscribers.size || !stop) return
    stop()
    stop = null
  }
}

export function useConsoleEvents(onEvent: (event: ConsoleEvent) => void, onReconnect?: () => void) {
  const handlers = useRef({ onEvent, onReconnect })
  handlers.current = { onEvent, onReconnect }

  useEffect(
    () =>
      subscribeConsoleEvents({
        onEvent: (event) => handlers.current.onEvent(event),
        onReconnect: () => handlers.current.onReconnect?.(),
      }),
    [],
  )
}
