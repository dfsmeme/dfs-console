import { backgroundAllowed, stoppedByUser } from '@dfs/contracts/codex-plugin'

export type StoppedReason = 'by-user' | 'background-off' | 'starting' | 'failed'

export interface Asleep {
  reason: StoppedReason
  message?: string
}

const WAKE_WAIT_MS = 45_000

export function wakeOnDemand(options: {
  dataDir: string
  start: () => Promise<void>
  held?: () => Promise<boolean>
  waitMs?: number
}) {
  const { dataDir, start, held = async () => false, waitMs = WAKE_WAIT_MS } = options
  let starting: Promise<Asleep | null> | null = null
  return async (): Promise<Asleep | null> => {
    if (stoppedByUser(dataDir)) return { reason: 'by-user' }
    if (!backgroundAllowed(dataDir)) return { reason: 'background-off' }
    if (await held()) return { reason: 'by-user' }
    starting ??= start()
      .then(
        () => null,
        (error: Error): Asleep => ({ reason: 'failed', message: error.message }),
      )
      .finally(() => {
        starting = null
      })
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<Asleep>((done) => {
      timer = setTimeout(() => done({ reason: 'starting' }), waitMs)
    })
    return Promise.race([starting, late]).finally(() => clearTimeout(timer))
  }
}
