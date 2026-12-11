import { bothOf, copyOf, type LocalizedText, localized } from '@dfs/contracts'
import type { ModelOption, ModelTraits } from './api.ts'
import { modelTraitsCopy } from './copy/model-traits.ts'

export type ModelCapabilities = Pick<ModelOption, 'efforts' | 'defaultEffort' | 'fast' | 'ultracode'>

export const NO_CAPABILITIES: ModelCapabilities = { efforts: [], defaultEffort: null, fast: false, ultracode: false }

export const EFFORT_ORDER = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'persistent'] as const

const EFFORT_LABELS: Record<string, LocalizedText> = {
  none: bothOf(modelTraitsCopy, 'none'),
  minimal: bothOf(modelTraitsCopy, 'minimal'),
  low: bothOf(modelTraitsCopy, 'low'),
  medium: bothOf(modelTraitsCopy, 'medium'),
  high: bothOf(modelTraitsCopy, 'high'),
  xhigh: bothOf(modelTraitsCopy, 'xhigh'),
  max: bothOf(modelTraitsCopy, 'max'),
  ultra: bothOf(modelTraitsCopy, 'ultra'),
  persistent: bothOf(modelTraitsCopy, 'persistent'),
}

export const DEFAULT_EFFORT_LABEL = (): string => copyOf(modelTraitsCopy).default

export const MODEL_DEFAULT_EFFORT = 'model'

export function effortLabel(effort: string) {
  return localized(EFFORT_LABELS[effort] ?? effort)
}

export function sortEfforts(efforts: readonly string[]) {
  const rank = (effort: string) => {
    const index = (EFFORT_ORDER as readonly string[]).indexOf(effort)
    return index < 0 ? EFFORT_ORDER.length : index
  }
  return [...new Set(efforts.filter(Boolean))].sort((a, b) => rank(a) - rank(b))
}

export function fitTraits(capabilities: ModelCapabilities | undefined, traits: ModelTraits): ModelTraits {
  const effort =
    traits.effort && (capabilities ? capabilities.efforts.includes(traits.effort) : true) ? traits.effort : null
  return {
    effort,
    fast: traits.fast && capabilities?.fast === true,
    ultracode: traits.ultracode && capabilities?.ultracode === true,
  }
}

export interface EffortChoice {
  value: string | null
  label: string
  isDefault: boolean
}

function knownDefault(capabilities: ModelCapabilities) {
  return capabilities.defaultEffort && capabilities.efforts.includes(capabilities.defaultEffort)
    ? capabilities.defaultEffort
    : null
}

export function effortChoices(capabilities: ModelCapabilities): EffortChoice[] {
  if (!capabilities.efforts.length) return []
  const fallback = knownDefault(capabilities)
  const levels = capabilities.efforts.map((effort) => ({
    value: effort,
    label: effortLabel(effort),
    isDefault: effort === fallback,
  }))
  return fallback ? levels : [{ value: null, label: DEFAULT_EFFORT_LABEL(), isDefault: true }, ...levels]
}

export function selectedEffort(capabilities: ModelCapabilities, effort: string | null) {
  return fitTraits(capabilities, { effort, fast: false, ultracode: false }).effort ?? knownDefault(capabilities)
}

export function initialEffort(remembered: string | null | undefined, fallback: string | null | undefined) {
  const value = (remembered ?? fallback ?? '').trim()
  return value && value !== MODEL_DEFAULT_EFFORT ? value : null
}
