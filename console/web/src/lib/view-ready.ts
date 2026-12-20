export const VIEW_LOADING_DELAY_MS = 1_000
export const VIEW_LOAD_TIMEOUT_MS = 15_000
export const VIEW_READY_CHECK_MS = 50
export const VIEW_STALLED_CHECK_MS = 1_000
export const VIEW_KEPT_CHECK_MS = 500
export const VIEW_SETTLED_MS = 1_000

export type ViewLoad = 'loading' | 'stalled' | 'ready'
export type ViewLook = 'pending' | 'blank' | 'refused' | 'content'

export interface ViewLoadReport {
  load: ViewLoad
  broken: boolean
}

export const VIEW_LOADING: ViewLoadReport = { load: 'loading', broken: false }

export interface ViewLoadEnv {
  look: () => ViewLook
  now: () => number
  schedule: (run: () => void, ms: number) => () => void
}

const CHECK_MS = { loading: VIEW_READY_CHECK_MS, stalled: VIEW_STALLED_CHECK_MS, ready: VIEW_KEPT_CHECK_MS }

export function watchViewLoad(env: ViewLoadEnv, onChange: (report: ViewLoadReport) => void) {
  let report = VIEW_LOADING
  let emptySince = env.now()
  let settledSince: number | null = null
  let cancel: (() => void) | null = null
  const next = (look: ViewLook): ViewLoadReport => {
    const now = env.now()
    if (look === 'content' || look === 'refused') {
      settledSince = null
      return { load: 'ready', broken: look === 'refused' }
    }
    if (report.load === 'ready') emptySince = now
    settledSince = look === 'blank' ? (settledSince ?? now) : null
    const stalled = now - emptySince >= VIEW_LOAD_TIMEOUT_MS
    const settled = settledSince !== null && now - settledSince >= VIEW_SETTLED_MS
    return { load: stalled ? 'stalled' : 'loading', broken: stalled || settled }
  }
  const check = () => {
    const now = next(env.look())
    const changed = now.load !== report.load || now.broken !== report.broken
    report = now
    cancel = env.schedule(check, CHECK_MS[report.load])
    if (changed) onChange(report)
  }
  cancel = env.schedule(check, VIEW_READY_CHECK_MS)
  return () => cancel?.()
}
