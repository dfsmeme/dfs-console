import { agentCopy } from '@dfs/plugin-server/agent-language'
import { checksText } from '../agent-text/checks.ts'
import { type Item, rangeText } from './analyze.ts'
import type { ShotGroup } from './shots.ts'
import { THRESHOLDS_OF, type Thresholds, thresholdText } from './thresholds.ts'
import { CHECK_KINDS, type CheckKind, checkKindLabels, type Discovery } from './types.ts'

const say = () => agentCopy(checksText)

export interface GroupReport {
  group: ShotGroup
  items: Item[]
  checkedTo: number | null
}

export interface CheckReport {
  label: string
  discovery: Discovery
  whole: boolean
  groups: GroupReport[]
  film: Item[]
  filmLines: string[]
  kinds: CheckKind[]
  thresholds: Thresholds
  timedOut: number | null
  stopped: string | null
  checkedTo: number | null
  seconds: number
}

function limitText(ms: number) {
  return ms >= 60_000 ? say().k154(Math.round(ms / 60_000)) : say().k153(Math.round(ms / 1000))
}

const verdictMark = () => ({ pass: say().k152, fail: say().k151, skip: say().k150 }) as const

function itemLine(item: Item) {
  return say().k149(checkKindLabels()[item.kind], verdictMark()[item.verdict], item.text)
}

function groupHeading(report: GroupReport) {
  const { group } = report
  return `${group.title}  ${rangeText(group.from, group.to)}`
}

function scopeLine(report: CheckReport) {
  const shots = report.groups.filter((entry) => entry.group.kind !== 'gap')
  if (report.whole) {
    const counted = shots.filter((entry) => entry.group.kind !== 'film')
    return counted.length ? say().k148(counted.length) : say().k147
  }
  return say().k159(shots.map((entry) => entry.group.short).join(say().k146))
}

function failedSummary(report: CheckReport) {
  const parts: string[] = []
  const filmFailed = report.film.filter((item) => item.verdict === 'fail')
  if (filmFailed.length) parts.push(say().k158(filmFailed.map((item) => checkKindLabels()[item.kind]).join(say().k145)))
  for (const entry of report.groups) {
    const failed = entry.items.filter((item) => item.verdict === 'fail')
    if (failed.length)
      parts.push(`${entry.group.short} ${failed.map((item) => checkKindLabels()[item.kind]).join(say().k144)}`)
  }
  return parts
}

function thresholdLines(report: CheckReport) {
  const names = CHECK_KINDS.filter((kind) => report.kinds.includes(kind)).flatMap((kind) => THRESHOLDS_OF[kind])
  const given = names.filter((name) => report.thresholds[name].source === 'given')
  const lines = names.map((name) => thresholdText(name, report.thresholds[name]))
  return [say().k157(given.length ? say().k143(given.length) : say().k142, lines.join(say().k141))]
}

export function renderReport(report: CheckReport): { text: string; failed: number } {
  const { discovery } = report
  const lines: string[] = []
  lines.push(
    say().k140(
      report.label,
      discovery.width,
      discovery.height,
      Math.round(discovery.fps * 100) / 100,
      discovery.duration.toFixed(2),
      Math.round(report.seconds),
    ),
  )
  lines.push(scopeLine(report))
  const failed = failedSummary(report)
  const failedCount =
    report.film.filter((item) => item.verdict === 'fail').length +
    report.groups.reduce((sum, entry) => sum + entry.items.filter((item) => item.verdict === 'fail').length, 0)
  const missing = report.groups.filter((entry) => entry.checkedTo === null || entry.checkedTo < entry.group.to - 1e-3)
  if (report.timedOut !== null)
    lines.push(
      say().k156(
        limitText(report.timedOut),
        report.checkedTo === null ? '0' : report.checkedTo.toFixed(2),
        missing.map((entry) => entry.group.short).join(say().k139),
      ),
    )
  if (report.stopped) lines.push(say().k138(report.stopped, report.checkedTo?.toFixed(2) ?? '0'))
  lines.push(failedCount ? say().k155(failedCount, failed.join(say().k137)) : say().k136)
  if (report.film.length || report.filmLines.length) {
    lines.push('', report.whole ? say().k135 : say().k134)
    for (const item of report.film) lines.push(itemLine(item))
    for (const line of report.filmLines) lines.push(`- ${line}`)
  }
  for (const entry of report.groups) {
    lines.push('', groupHeading(entry))
    if (entry.checkedTo === null) {
      lines.push(say().k133)
      continue
    }
    if (entry.checkedTo < entry.group.to - 1e-3) lines.push(say().k132(entry.checkedTo.toFixed(2)))
    for (const item of entry.items) lines.push(itemLine(item))
  }
  lines.push('', ...thresholdLines(report))
  return { text: lines.join('\n'), failed: failedCount }
}
