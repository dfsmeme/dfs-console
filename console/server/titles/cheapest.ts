import type { ModelOption } from '../../shared/api.ts'

export type TitleVendor = 'codex' | 'antigravity'

export const TIER_WORDS: Record<TitleVendor, readonly string[]> = {
  codex: ['luna', 'mini'],
  antigravity: ['hydrogen', 'flash-lite'],
}

const EFFORT_ORDER = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']
const SKIPPED = /orchestrator/i

export interface TitleModel {
  model: string
  effort: string | null
}

function hasWord(id: string, word: string) {
  return new RegExp(`(^|[-_.\\s/])${word.replace(/[-.]/g, '\\$&')}($|[-_.\\s/])`, 'i').test(id)
}

function version(id: string) {
  return (id.match(/\d+(?:\.\d+)*/g) ?? []).flatMap((part) => part.split('.').map(Number))
}

function newerFirst(a: ModelOption, b: ModelOption) {
  const left = version(a.id)
  const right = version(b.id)
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    const diff = (right[index] ?? -1) - (left[index] ?? -1)
    if (diff) return diff
  }
  return a.id.localeCompare(b.id)
}

export function lowestEffort(efforts: readonly string[]) {
  const known = efforts.filter((effort) => EFFORT_ORDER.includes(effort))
  if (!known.length) return efforts[0] ?? null
  return known.sort((a, b) => EFFORT_ORDER.indexOf(a) - EFFORT_ORDER.indexOf(b))[0] ?? null
}

export function cheapestModel(vendor: TitleVendor, models: readonly ModelOption[]): TitleModel | null {
  const usable = models.filter((model) => !SKIPPED.test(model.id))
  for (const word of TIER_WORDS[vendor]) {
    const tier = usable.filter((model) => hasWord(model.id, word)).sort(newerFirst)
    const best = tier[0]
    if (best) return { model: best.id, effort: lowestEffort(best.efforts) }
  }
  return null
}
