export const ON_DEMAND_MIN_BYTES = 16 * 1024 * 1024
export const ON_DEMAND_MAX_SHARE = 0.25

export type UsedShare = number | null | undefined

export type Admission = 'store' | 'on-demand' | 'measure' | 'wait'

export function usedShare(usedSeconds: number | undefined, length: number | null | undefined): UsedShare {
  if (length === undefined) return undefined
  if (length === null || !(length > 0) || usedSeconds === undefined) return null
  return usedSeconds / length
}

export function admission(share: UsedShare, size: number | null | undefined): Admission {
  if (share === null || (share !== undefined && share >= ON_DEMAND_MAX_SHARE)) return 'store'
  if (size === undefined) return 'measure'
  if (size === null || size <= ON_DEMAND_MIN_BYTES) return 'store'
  return share === undefined ? 'wait' : 'on-demand'
}

export function spanSeconds(spans: readonly { from: number; to: number }[], fps: number) {
  if (!(fps > 0)) return undefined
  return spans.reduce((sum, span) => sum + Math.max(0, span.to - span.from), 0) / fps
}
