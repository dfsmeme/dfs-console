import type { SourceMode, SourcePlan } from './api.ts'
import type { sourceCopy } from './copy/sources.ts'

type Words = Pick<(typeof sourceCopy)['zh'], 'blocked' | 'unreadable' | 'space'>

export function planProblem(mode: SourceMode, plan: SourcePlan, words: Words) {
  if (mode === 'remove') {
    const unreadable = plan.unreadable ?? 0
    const reasons = [
      plan.unknown || plan.protected > unreadable ? words.blocked : null,
      unreadable ? words.unreadable(unreadable) : null,
    ].filter(Boolean)
    return reasons.length ? reasons.join(' ') : null
  }
  if (mode === 'used' && plan.unknown) return words.blocked
  return plan.free !== null && plan.bytes > plan.free ? words.space : null
}
