import { bothOf, comma, copyOf, type LocalizedText, localized } from '@dfs/contracts'
import type { ThreadItem } from '../../../shared/api'
import { workLogCopy } from '../copy/lib/work-log'

export type WorkItem = Extract<ThreadItem, { type: 'command' | 'file_change' | 'file_read' | 'tool' | 'reasoning' }>
export type WorkCategory = 'command' | 'read' | 'edit' | 'tool' | 'thinking'

const WORK_TYPES: ReadonlySet<ThreadItem['type']> = new Set([
  'command',
  'file_change',
  'file_read',
  'tool',
  'reasoning',
])
const SUMMARY_CLAUSES = 2

export function isWorkItem(item: ThreadItem): item is WorkItem {
  return WORK_TYPES.has(item.type)
}

const SHELL_WRAPPER = /^(?:\S*\/)?(?:ba|z)?sh\s+-l?c\s+(?:'([\s\S]*)'|"([\s\S]*)"|([^\s'"\\]+))\s*$/

export function unwrapShell(command: string) {
  const trimmed = command.trim()
  const match = SHELL_WRAPPER.exec(trimmed)
  if (!match) return trimmed
  if (match[3] !== undefined) return match[3]
  if (match[1] !== undefined) {
    const inner = match[1]
    return inner.replaceAll(`'\\''`, '').includes(`'`) ? trimmed : inner.replaceAll(`'\\''`, `'`)
  }
  const inner = match[2] ?? ''
  if (/(?<!\\)"/.test(inner.replace(/\\\\/g, ''))) return trimmed
  return inner.replace(/\\(["\\$`])/g, '$1')
}

export function toolLabel(item: Extract<ThreadItem, { type: 'tool' }>) {
  if (item.title) return item.title
  const slash = item.name.indexOf('/')
  const humanize = (part: string) => part.replace(/_+/g, ' ').trim()
  if (slash < 0) return humanize(item.name) || item.name
  return `${humanize(item.name.slice(0, slash))} / ${humanize(item.name.slice(slash + 1))}`
}

export function workCategory(item: WorkItem): WorkCategory {
  switch (item.type) {
    case 'command':
      return 'command'
    case 'file_read':
      return 'read'
    case 'file_change':
      return 'edit'
    case 'tool':
      return 'tool'
    case 'reasoning':
      return 'thinking'
  }
}

function baseName(path: string) {
  return path.split('/').filter(Boolean).at(-1) ?? path
}

function clause(category: WorkCategory, count: number) {
  switch (category) {
    case 'command':
      return copyOf(workLogCopy).commands(count)
    case 'read':
      return copyOf(workLogCopy).reads(count)
    case 'edit':
      return copyOf(workLogCopy).edits(count)
    case 'tool':
      return copyOf(workLogCopy).tools(count)
    case 'thinking':
      return copyOf(workLogCopy).thinking
  }
}

function units(item: WorkItem): string[] {
  if (item.type === 'file_read') return [item.target]
  if (item.type === 'file_change') return item.changes.map((change) => change.path)
  return []
}

export function summarizeWork(items: readonly WorkItem[]) {
  const order: WorkCategory[] = []
  const steps = new Map<WorkCategory, number>()
  const files = new Map<WorkCategory, Set<string>>()
  for (const item of items) {
    const category = workCategory(item)
    if (category === 'thinking') continue
    if (!steps.has(category)) order.push(category)
    steps.set(category, (steps.get(category) ?? 0) + 1)
    const paths = units(item)
    if (paths.length) {
      const set = files.get(category) ?? new Set<string>()
      for (const path of paths) set.add(path)
      files.set(category, set)
    }
  }
  if (!order.length) return copyOf(workLogCopy).thinking
  const count = (category: WorkCategory) => files.get(category)?.size || (steps.get(category) ?? 0)
  const shown = order.slice(0, SUMMARY_CLAUSES).map((category) => clause(category, count(category)))
  const rest = order.slice(SUMMARY_CLAUSES).reduce((sum, category) => sum + (steps.get(category) ?? 0), 0)
  return rest ? copyOf(workLogCopy).withRest(shown.join(comma()), rest) : shown.join(copyOf(workLogCopy).sep)
}

export function workIssues(items: readonly WorkItem[]) {
  const failed = items.filter((item) => 'status' in item && item.status === 'failed').length
  const stopped = items.filter((item) => 'status' in item && item.status === 'interrupted').length
  const parts = [
    failed ? copyOf(workLogCopy).failed(failed) : '',
    stopped ? copyOf(workLogCopy).stopped(stopped) : '',
  ].filter(Boolean)
  return parts.join(copyOf(workLogCopy).sep)
}

const LIVE_LABELS: Record<WorkCategory, LocalizedText> = {
  command: bothOf(workLogCopy, 'runningCommand'),
  read: bothOf(workLogCopy, 'readingFiles'),
  edit: bothOf(workLogCopy, 'editingFiles'),
  tool: bothOf(workLogCopy, 'callingTool'),
  thinking: bothOf(workLogCopy, 'thinkingNow'),
}

export function liveWork(item: WorkItem) {
  const label = localized(LIVE_LABELS[workCategory(item)])
  switch (item.type) {
    case 'command':
      return { label, detail: unwrapShell(item.command).split('\n')[0] ?? '', code: true }
    case 'file_read':
      return { label, detail: baseName(item.target), code: true }
    case 'file_change':
      return {
        label,
        detail: item.changes.map((change) => baseName(change.path)).join(copyOf(workLogCopy).listSep),
        code: true,
      }
    case 'tool':
      return { label, detail: toolLabel(item), code: false }
    case 'reasoning':
      return { label, detail: '', code: false }
  }
}
