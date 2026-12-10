import {
  CLIMB_SEVERITY_NAMES,
  type ClimbResult,
  type ClimbSeverity,
  climbRoundName,
  copyOf,
  type Language,
} from '@dfs/contracts'
import {
  type ClimbCounts,
  type ClimbCriterion,
  type ClimbIssue,
  type ClimbStopReason,
  countIssues,
  fixable,
} from '../../shared/climbs.ts'
import { judgeAgentText } from '../agent-text/climbs/judge.ts'
import { judgeCopy } from '../copy/climbs/judge.ts'

export interface JudgedRound {
  n: number
  done: boolean
  issues: readonly ClimbIssue[] | null
  failed: number | null
}

function doneCounts(rounds: readonly JudgedRound[]) {
  return rounds.flatMap((round) =>
    round.done && round.issues ? [{ n: round.n, counts: countIssues(round.issues), failed: round.failed }] : [],
  )
}

export function stopReason(rounds: readonly JudgedRound[], maxRounds: number): ClimbStopReason | null {
  const judged = doneCounts(rounds).sort((a, b) => a.n - b.n)
  const latest = judged.at(-1)
  if (!latest || latest.n < 1) return null
  if (latest.counts.critical === 0) return 'clean'
  const byRound = new Map(judged.map((round) => [round.n, fixable(round.counts)]))
  const now = byRound.get(latest.n)
  const before = byRound.get(latest.n - 1)
  const earlier = byRound.get(latest.n - 2)
  if (now !== undefined && before !== undefined && earlier !== undefined && now >= before && before >= earlier)
    return 'stalled'
  if (latest.n >= maxRounds) return 'rounds'
  return null
}

export function countsText(counts: ClimbCounts, language?: Language) {
  return copyOf(judgeCopy, language).counts(counts.critical, counts.major, counts.minor)
}

function rank(round: { n: number; counts: ClimbCounts; failed: number | null }) {
  return [round.counts.critical, round.counts.major, round.counts.minor, round.failed ?? 0]
}

function better(a: ReturnType<typeof rank>, b: ReturnType<typeof rank>) {
  for (let index = 0; index < a.length; index += 1) {
    const left = a[index] ?? 0
    const right = b[index] ?? 0
    if (left !== right) return left < right
  }
  return false
}

export function recommend(
  rounds: readonly JudgedRound[],
  checks = copyOf(judgeCopy).measuredChecks,
): { n: number; reason: string } | null {
  const judged = doneCounts(rounds)
  let best: (typeof judged)[number] | null = null
  for (const round of judged) {
    if (!best || better(rank(round), rank(best)) || (!better(rank(best), rank(round)) && round.n > best.n)) best = round
  }
  if (!best) return null
  const parts = [copyOf(judgeCopy).fewest(countsText(best.counts))]
  if (best.failed !== null) parts.push(copyOf(judgeCopy).failedChecks(checks, best.failed))
  const baseline = judged.find((round) => round.n === 0)
  if (best.n === 0) {
    if (judged.length > 1) parts.push(copyOf(judgeCopy).noneBetter)
  } else if (baseline) {
    const fewer = fixable(baseline.counts) - fixable(best.counts)
    if (fewer > 0) parts.push(copyOf(judgeCopy).fewerIssues(fewer))
  }
  return { n: best.n, reason: parts.join(copyOf(judgeCopy).separator) }
}

export interface TaskContext {
  climbId: string
  result: ClimbResult
  title: string
  targetName: string
  pluginName: string
  scope: readonly string[]
  dimensions: readonly string[]
  request: string
  criteria: readonly ClimbCriterion[]
  language: Language
}

function list(lines: readonly string[]) {
  return lines.map((line, index) => `${index + 1}. ${line}`).join('\n')
}

function scopeText(context: TaskContext) {
  const t = judgeAgentText[context.language]
  return context.scope.length ? context.scope.join(t.listSeparator) : t.whole(context.targetName)
}

function head(context: TaskContext) {
  const t = judgeAgentText[context.language]
  const lines = [t.scope(scopeText(context)), t.improve(context.dimensions.join(t.dimensionSeparator) || t.all)]
  if (context.request.trim()) lines.push(t.request(context.request.trim()))
  return lines.join('\n')
}

export function criteriaText(criteria: readonly ClimbCriterion[]) {
  return list(criteria.map((criterion) => criterion.text))
}

function where(issue: Pick<ClimbIssue, 'scope' | 'at'>, language: Language) {
  const t = judgeAgentText[language]
  const parts = [issue.scope, issue.at === null ? null : t.seconds(issue.at.toFixed(2))].filter(Boolean)
  return parts.length ? t.issueHead(parts.join(' · ')) : ''
}

export function issueLine(issue: ClimbIssue, language: Language = 'zh') {
  return `[${copyOf(CLIMB_SEVERITY_NAMES, language)[issue.severity]}] ${where(issue, language)}${issue.text}`
}

function notesText(notes: readonly { n: number; text: string }[], language: Language) {
  const t = judgeAgentText[language]
  return t.notes(notes.map((note) => t.noteLine(climbRoundName(note.n, language), note.text)).join('\n'))
}

export function resumeTask(n: number, notes: readonly { n: number; text: string }[], language: Language = 'zh') {
  const text = judgeAgentText[language].resume(climbRoundName(n, language))
  return notes.length ? `${text}\n\n${notesText(notes, language)}` : text
}

export function improveTask(
  context: TaskContext,
  n: number,
  previous: { n: number; issues: readonly ClimbIssue[] } | null,
  notes: readonly { n: number; text: string }[],
) {
  const { language } = context
  const t = judgeAgentText[language]
  const parts = [
    t.improveHead(context.title, climbRoundName(n, language)),
    head(context),
    t.criteria(criteriaText(context.criteria)),
  ]
  if (previous) {
    const fix = previous.issues.filter((issue) => issue.severity !== 'minor')
    parts.push(
      fix.length
        ? t.fix(climbRoundName(previous.n, language), fix.map((issue) => issueLine(issue, language)).join('\n'))
        : t.noFix(climbRoundName(previous.n, language)),
    )
  }
  if (notes.length) parts.push(notesText(notes, language))
  parts.push([t.howTo, ...improveSteps(context, n)].join('\n'))
  return parts.join('\n\n')
}

function improveSteps(context: TaskContext, n: number) {
  const t = judgeAgentText[context.language]
  if (context.result === 'proposal')
    return [
      t.step1,
      t.step2(
        context.targetName,
        context.pluginName,
        context.climbId,
        climbRoundName(n, context.language),
        n,
        context.pluginName,
      ),
      t.step3,
      t.step4,
    ]
  return [t.step1, t.step5, t.step6, t.step4]
}

export interface ReviewFrame {
  label: string
}

export interface ReviewMaterial {
  frames: readonly ReviewFrame[]
  content: string | null
  report: string | null
  problem: string | null
}

function reviewSteps(context: TaskContext) {
  const t = judgeAgentText[context.language]
  if (context.result === 'proposal') return [t.review1, t.review2, t.review3, t.review4]
  return [t.frames1, t.frames2, t.frames3, t.review4]
}

export function reviewTask(context: TaskContext, n: number, material: ReviewMaterial) {
  const t = judgeAgentText[context.language]
  const { frames, content, report, problem } = material
  const proposal = context.result === 'proposal'
  const parts = [
    t.reviewHead(context.title, climbRoundName(n, context.language)),
    head(context),
    t.reviewCriteria(criteriaText(context.criteria)),
  ]
  if (content?.trim()) parts.push(t.look(content.trim()))
  if (frames.length) parts.push(t.frameList(list(frames.map((frame) => frame.label))))
  else if (!proposal) parts.push(t.noFrames)
  else if (!content?.trim()) parts.push(t.noContent)
  if (problem) parts.push(t.reminder(proposal ? t.checksShort : t.framesAndChecks, problem))
  const checks = proposal ? t.checks : t.measuredChecks
  parts.push(report?.trim() ? t.report(checks, report.trim()) : t.noReport(checks))
  parts.push([t.howTo, ...reviewSteps(context)].join('\n'))
  return parts.join('\n\n')
}

export function severityOf(value: unknown): ClimbSeverity | null {
  if (value === 'critical' || value === judgeAgentText.zh.critical) return 'critical'
  if (value === 'major' || value === judgeAgentText.zh.major) return 'major'
  if (value === 'minor' || value === judgeAgentText.zh.minor) return 'minor'
  return null
}
