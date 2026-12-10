import type {
  ClimbDimension,
  ClimbResult,
  ClimbRoundStatus,
  ClimbScopeItem,
  ClimbSeverity,
  ClimbStatus,
} from '@dfs/contracts'
import { bothOf, type LocalizedText } from '@dfs/contracts'
import type { ProviderId, ToolImage } from './api.ts'
import { climbsCopy } from './copy/climbs.ts'

export {
  CLIMB_ROUND_STATUS_NAMES,
  CLIMB_ROUND_STATUSES,
  CLIMB_STATUS_NAMES,
  CLIMB_STATUSES,
  type ClimbRoundStatus,
  type ClimbStatus,
} from '@dfs/contracts'

export const CLIMB_WINDOW = 'console.climb'
export const CLIMB_PART_PARAM = 'part'
export const CLIMB_SUMMARY_PART = 'summary'
export const CLIMB_REQUEST_LIMIT = 2000
export const CLIMB_CRITERION_LIMIT = 600
export const CLIMB_CRITERIA_LIMIT = 40
export const CLIMB_NOTE_LIMIT = 2000

export const CLIMB_STOP_REASONS = ['clean', 'stalled', 'rounds', 'owner', 'failed'] as const
export type ClimbStopReason = (typeof CLIMB_STOP_REASONS)[number]

export const CLIMB_CRITERION_SOURCES = ['style', 'rule', 'owner'] as const
export type ClimbCriterionSource = (typeof CLIMB_CRITERION_SOURCES)[number]

export interface ClimbCriterion {
  text: string
  dimension: string | null
  source: ClimbCriterionSource
}

export interface ClimbAgent {
  provider: ProviderId
  model: string
  effort: string | null
}

export interface ClimbSettings {
  dimensions: string[]
  scope: string[]
  maxRounds: number
  request: string
  criteria: ClimbCriterion[]
  improver: ClimbAgent
  reviewer: ClimbAgent
}

export interface ClimbIssue {
  severity: ClimbSeverity
  scope: string | null
  at: number | null
  text: string
}

export interface ClimbFrameView extends ToolImage {
  label: string
  at: number
  scope: string | null
}

export interface ClimbCounts {
  critical: number
  major: number
  minor: number
}

export interface ClimbRoundView {
  n: number
  status: ClimbRoundStatus
  commit: string | null
  changes: string | null
  files: string[]
  frames: ClimbFrameView[]
  report: string | null
  content: string | null
  failed: number | null
  issues: ClimbIssue[] | null
  counts: ClimbCounts | null
  review: string | null
  reviewerThreadId: string | null
  note: string | null
  error: string | null
  startedAt: number
  finishedAt: number | null
}

export interface ClimbTargetView {
  id: string
  name: LocalizedText
  plugin: string
  pluginName: LocalizedText
  window: string | null
  result: ClimbResult
  dimensions: ClimbDimension[]
  available: boolean
}

export interface ClimbView {
  id: string
  projectId: string
  threadId: string
  title: string
  target: ClimbTargetView
  status: ClimbStatus
  stopReason: ClimbStopReason | null
  error: string | null
  settings: ClimbSettings
  scopeLabels: Record<string, string>
  improverThreadId: string | null
  worktree: { branch: string; dir: string } | null
  rounds: ClimbRoundView[]
  recommended: { n: number; reason: string } | null
  picked: number | null
  merged: number | null
  createdAt: number
  startedAt: number | null
  stoppedAt: number | null
}

export interface ClimbScopeView {
  items: ClimbScopeItem[]
  problem: string | null
}

export type ClimbResponse = { ok: true; climb: ClimbView } | { ok: false; error: string }

export interface UpdateClimbBody {
  dimensions?: string[]
  scope?: string[]
  maxRounds?: number
  request?: string
  criteria?: ClimbCriterion[]
  improver?: ClimbAgent
  reviewer?: ClimbAgent
}

export interface ClimbNoteBody {
  text: string
}

export interface ClimbPickBody {
  round: number
}

export const CLIMB_STOP_REASON_NAMES: Record<ClimbStopReason, LocalizedText> = {
  clean: bothOf(climbsCopy, 'noCritical'),
  stalled: bothOf(climbsCopy, 'stalled'),
  rounds: bothOf(climbsCopy, 'outOfRounds'),
  owner: bothOf(climbsCopy, 'ownerStopped'),
  failed: bothOf(climbsCopy, 'failed'),
}

export const CLIMB_SOURCE_NAMES: Record<ClimbCriterionSource, LocalizedText> = {
  style: bothOf(climbsCopy, 'mainStyle'),
  rule: bothOf(climbsCopy, 'commonRules'),
  owner: bothOf(climbsCopy, 'owner'),
}

export function emptyCounts(): ClimbCounts {
  return { critical: 0, major: 0, minor: 0 }
}

export function countIssues(issues: readonly Pick<ClimbIssue, 'severity'>[]): ClimbCounts {
  const counts = emptyCounts()
  for (const issue of issues) counts[issue.severity] += 1
  return counts
}

export function fixable(counts: ClimbCounts) {
  return counts.critical + counts.major
}
