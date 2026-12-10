import { copyOf, localized } from '@dfs/contracts'
import type { PluginTurnChange } from '../../../shared/api'
import { turnSummaryCopy } from '../copy/lib/turn-summary'

type Report = Pick<PluginTurnChange, 'name' | 'summary'> & { items?: readonly string[] }

const KINDS = ['added', 'changed', 'removed', 'built'] as const
type Kind = (typeof KINDS)[number]

interface Counts {
  added: number
  changed: number
  removed: number
  built: number
  order: boolean
  board: boolean
}

function countsText(name: string, counts: Counts) {
  return [
    counts.added ? copyOf(turnSummaryCopy).added(counts.added, name) : '',
    counts.changed ? copyOf(turnSummaryCopy).changed(counts.changed, name) : '',
    counts.removed ? copyOf(turnSummaryCopy).removed(counts.removed, name) : '',
    counts.built ? copyOf(turnSummaryCopy).built(counts.built, name) : '',
    counts.order ? copyOf(turnSummaryCopy).reordered(name) : '',
    counts.board ? copyOf(turnSummaryCopy).board(name) : '',
  ]
    .filter(Boolean)
    .join(copyOf(turnSummaryCopy).sep)
}

function emptyCounts(): Counts {
  return { added: 0, changed: 0, removed: 0, built: 0, order: false, board: false }
}

const COUNTED: Record<string, Kind> = { 加: 'added', 改: 'changed', 删: 'removed' }

function fromCountedText(name: string, rest: string) {
  const counts = emptyCounts()
  for (const part of rest.split(/[\uff0c\u3001]/)) {
    const counted = /^([\u52a0\u6539\u5220])\u4e86 (\d+) \u6761$/.exec(part)
    const built = /^\u6807\u4e86 (\d+) \u6761\u5df2\u505a$/.exec(part)
    if (counted) counts[COUNTED[counted[1] as string] as Kind] += Number(counted[2])
    else if (built) counts.built += Number(built[1])
    else if (part === '\u8c03\u4e86\u987a\u5e8f') counts.order = true
    else if (part === '\u6539\u4e86\u6574\u4efd\u7684\u98ce\u683c\u548c\u753b\u5e45') counts.board = true
    else return null
  }
  return countsText(name, counts) || null
}

function fromItems(name: string, items: readonly string[]) {
  const counts = emptyCounts()
  for (const item of items) {
    if (item.endsWith('…') || /^\u8fd8\u6709 \d+ \u9879$/.test(item)) return null
    if (item.includes('\u7684\u6807\u8bb0')) counts.built++
    else if (item === `${name}\u7684\u987a\u5e8f`) counts.order = true
    else if (item === '\u6574\u4efd\u7684\u98ce\u683c\u548c\u753b\u5e45') counts.board = true
    else if (item.endsWith('\uff08\u8fd9\u4e00\u8f6e\u52a0\u7684\uff09')) counts.added++
    else if (item.endsWith('\uff08\u8fd9\u4e00\u8f6e\u5220\u7684\uff09')) counts.removed++
    else counts.changed++
  }
  return countsText(name, counts) || null
}

export function shortSummary(report: Report) {
  const { name, summary } = report
  const fallback = copyOf(turnSummaryCopy).changedName(localized(name))
  if (!summary) return fallback
  const legacy = `${name}\u91cc`
  if (!summary.startsWith(legacy)) return summary
  const rest = summary.slice(legacy.length)
  if (rest.startsWith('\u7684')) return fromItems(localized(name), report.items ?? []) ?? fallback
  return fromCountedText(localized(name), rest) ?? fallback
}

export function filesText(files: number) {
  return files ? copyOf(turnSummaryCopy).files(files) : ''
}

export function turnHeadline(files: number, plugins: readonly Report[]) {
  return [...plugins.map(shortSummary), filesText(files)].filter(Boolean).join(copyOf(turnSummaryCopy).sep)
}
