import type { ModelInfo } from '@anthropic-ai/claude-agent-sdk'
import { copyOf } from '@dfs/contracts'
import type { ModelOption } from '../../shared/api.ts'
import { sortEfforts } from '../../shared/model-traits.ts'
import { claudeModelsCopy } from '../copy/agents/claude-models.ts'

interface ClaudeModelProfile {
  ids: string[]
  defaultEffort: string | null
}

export const CLAUDE_ULTRACODE_EFFORT = 'xhigh'

const PROFILES: ClaudeModelProfile[] = [
  { ids: ['claude-opus-5-5', 'opus', 'opus-5.5', 'claude-opus-5.5'], defaultEffort: 'medium' },
  { ids: ['claude-sonnet-5-5', 'sonnet', 'sonnet-5.5', 'claude-sonnet-5.5'], defaultEffort: 'high' },
  { ids: ['claude-fable-5-2', 'fable', 'fable-5.2', 'claude-fable-5.2'], defaultEffort: 'medium' },
  { ids: ['claude-fable-5-1', 'fable-5.1', 'claude-fable-5.1'], defaultEffort: 'medium' },
  { ids: ['claude-fable-5'], defaultEffort: 'medium' },
  { ids: ['claude-opus-5', 'opus-5', 'claude-opus-5.0', 'claude-opus-5-0'], defaultEffort: 'high' },
  { ids: ['claude-opus-4-8', 'opus-4.8', 'claude-opus-4.8'], defaultEffort: 'high' },
  { ids: ['claude-opus-4-7', 'opus-4.7', 'claude-opus-4.7'], defaultEffort: 'xhigh' },
  { ids: ['claude-opus-4-6', 'opus-4.6', 'claude-opus-4.6'], defaultEffort: 'high' },
  { ids: ['claude-opus-4-5'], defaultEffort: 'high' },
  { ids: ['claude-sonnet-5', 'sonnet-5', 'claude-sonnet-5.0', 'claude-sonnet-5-0'], defaultEffort: 'high' },
  { ids: ['claude-sonnet-4-6', 'sonnet-4.6', 'claude-sonnet-4.6'], defaultEffort: 'high' },
  { ids: ['claude-haiku-5-5', 'haiku', 'haiku-5.5', 'claude-haiku-5.5'], defaultEffort: 'medium' },
  { ids: ['claude-haiku-4-5', 'haiku-4.5', 'claude-haiku-4.5'], defaultEffort: null },
]

export function canonicalClaudeModel(id: string) {
  return id
    .trim()
    .toLowerCase()
    .replace(/\[[^\]]*\]$/, '')
    .replace(/^(?:[a-z-]+\.)?anthropic\./, '')
    .replace(/-v\d+(?::\d+)?$/, '')
    .replace(/@[^@]*$/, '')
    .replace(/-\d{8}$/, '')
}

export function claudeModelProfile(...ids: (string | undefined)[]) {
  for (const id of ids) {
    if (!id) continue
    const canonical = canonicalClaudeModel(id)
    const profile = PROFILES.find((candidate) => candidate.ids.includes(canonical))
    if (profile) return profile
  }
  return null
}

export const CLAUDE_DEFAULT_MODEL_NAME = (): string => copyOf(claudeModelsCopy).defaultModel

export function claudeDefaultModelName(description: string | undefined) {
  const [underlying, ...rest] = (description ?? '').split(' · ')
  return rest.length && underlying?.trim()
    ? `${CLAUDE_DEFAULT_MODEL_NAME()} · ${underlying.trim()}`
    : CLAUDE_DEFAULT_MODEL_NAME()
}

export function claudeModelOption(
  model: Pick<
    ModelInfo,
    | 'value'
    | 'displayName'
    | 'description'
    | 'resolvedModel'
    | 'supportsEffort'
    | 'supportedEffortLevels'
    | 'supportsFastMode'
  >,
): ModelOption {
  const profile = claudeModelProfile(model.resolvedModel, model.value)
  const efforts = model.supportsEffort ? sortEfforts(model.supportedEffortLevels ?? []) : []
  return {
    id: model.value,
    name: model.value === 'default' ? claudeDefaultModelName(model.description) : model.displayName,
    description: model.description || null,
    efforts,
    defaultEffort: profile?.defaultEffort && efforts.includes(profile.defaultEffort) ? profile.defaultEffort : null,
    fast: model.supportsFastMode === true,
    ultracode: efforts.includes(CLAUDE_ULTRACODE_EFFORT),
  }
}
