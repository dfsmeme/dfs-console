export const JIANYING_STEPS = ['prepare', 'files', 'motion', 'page', 'save'] as const
export type JianyingStep = (typeof JIANYING_STEPS)[number]

export type JianyingTarget = 'folder' | 'zip'

export interface JianyingJob {
  id: string
  name: string
  target: JianyingTarget
  step: JianyingStep
  done: number
  total: number
  startedAt: number
}

export interface JianyingResult {
  id: string
  name: string
  target: JianyingTarget
  at: number
  state: 'done' | 'failed' | 'canceled'
  error: string | null
  root: string
  size: number
  notes: string[]
}

export interface JianyingState {
  folder: string | null
  active: JianyingJob | null
  last: JianyingResult | null
}

export type JianyingRequest = { target: 'folder' } | { target: 'zip'; root: string }

export type JianyingReply = { ok: true; state: JianyingState } | { ok: false; error: string }

const WINDOWS_ROOT = /^[A-Za-z]:[\\/]/

export function draftRootOf(text: string): string | null {
  const root = text
    .trim()
    .replace(/^"(.*)"$/, '$1')
    .replace(/[\\/]+$/, '')
  if (/[\p{Cc}%*?<>|"]/u.test(root) || root.length > 500) return null
  if (WINDOWS_ROOT.test(root)) return root.replaceAll('\\', '/')
  return root.startsWith('/') && !root.startsWith('//') ? root : null
}

const SHARE: Record<JianyingStep, [from: number, to: number]> = {
  prepare: [0, 5],
  files: [5, 15],
  motion: [15, 60],
  page: [60, 95],
  save: [95, 100],
}

export function jianyingPercent({ step, done, total }: Pick<JianyingJob, 'step' | 'done' | 'total'>) {
  const [from, to] = SHARE[step]
  return Math.round(from + (to - from) * (total > 0 ? Math.min(1, done / total) : 0))
}
