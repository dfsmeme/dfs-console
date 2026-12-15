import { type Closable, type EventSocketEnv, type EventSocketOptions, openEventSocket } from '@dfs/ui/lib/event-socket'
import { THREAD_GONE_CLOSE_CODE } from '../../../shared/event-stream'

export const SESSION_PATH = '/api/session'

export function openConsoleSocket<T>(
  options: Omit<EventSocketOptions<T>, 'healthPath' | 'goneCode'>,
  env?: EventSocketEnv,
): Closable {
  return openEventSocket<T>(
    { requests: false, ...options, healthPath: SESSION_PATH, goneCode: THREAD_GONE_CLOSE_CODE },
    env,
  )
}
