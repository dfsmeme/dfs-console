import { bothOf, comma, copyOf, type LocalizedText, localized } from '@dfs/contracts'
import type { ThreadItem } from '../../../shared/api'
import { workLogCopy } from '../copy/lib/work-log'
import type { ApprovalEntry } from './thread-state'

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

export function unapprovedWork(item: ThreadItem, approval: ApprovalEntry | undefined) {
  if (!('status' in item)) return false
  if (item.status === 'declined') return true
  if (!approval?.resolution || approval.resolution.decision === 'accept') return false
  if (item.status === 'running') return true
  return item.type === 'command' && item.status === 'completed' && item.exitCode === null && !item.output
}

export function unapprovedLabel(count: number) {
  return copyOf(workLogCopy).unapproved(count)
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
  if (/["$`]/.test(inner.replace(/\\[\s\S]/g, ''))) return trimmed
  return inner.replace(/\\(["\\$`])/g, '$1')
}

const SYSTEM_SHELL = /^\s*(?:\/(?:usr\/)?bin\/)?(?:ba|z)?sh\s/

export function approvalCommand(command: string) {
  return SYSTEM_SHELL.test(command) ? unwrapShell(command) : command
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

const TOOL_KEY = 'tool:'

function summaryKey(item: WorkItem) {
  const category = workCategory(item)
  if (category === 'thinking') return null
  return item.type === 'tool' ? `${TOOL_KEY}${toolLabel(item)}` : category
}

function clause(key: string, count: number) {
  if (key.startsWith(TOOL_KEY)) return copyOf(workLogCopy).toolTimes(key.slice(TOOL_KEY.length), count)
  switch (key) {
    case 'command':
      return copyOf(workLogCopy).commands(count)
    case 'read':
      return copyOf(workLogCopy).reads(count)
    default:
      return copyOf(workLogCopy).edits(count)
  }
}

function units(item: WorkItem): string[] {
  if (item.type === 'file_read') return [item.target]
  if (item.type === 'file_change') return item.changes.map((change) => change.path)
  return []
}

export function summarizeWork(items: readonly WorkItem[]) {
  const order: string[] = []
  const steps = new Map<string, number>()
  const files = new Map<string, Set<string>>()
  for (const item of items) {
    const key = summaryKey(item)
    if (key === null) continue
    if (!steps.has(key)) order.push(key)
    steps.set(key, (steps.get(key) ?? 0) + 1)
    const paths = units(item)
    if (paths.length) {
      const set = files.get(key) ?? new Set<string>()
      for (const path of paths) set.add(path)
      files.set(key, set)
    }
  }
  if (!order.length) return copyOf(workLogCopy).thinking
  const count = (key: string) => files.get(key)?.size || (steps.get(key) ?? 0)
  const shown = order.slice(0, SUMMARY_CLAUSES).map((key) => clause(key, count(key)))
  const rest = order.slice(SUMMARY_CLAUSES).reduce((sum, key) => sum + (steps.get(key) ?? 0), 0)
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
      return { label, detail: [toolLabel(item), item.subject].filter(Boolean).join(' '), code: false }
    case 'reasoning':
      return { label, detail: '', code: false }
  }
}

type ToolItem = Extract<WorkItem, { type: 'tool' }>

export type WorkSegment<T> = { kind: 'step'; member: T } | { kind: 'run'; members: T[]; tools: ToolItem[] }

function runName(item: WorkItem | null) {
  return item?.type === 'tool' ? item.name : null
}

export function mergeToolRuns<T>(members: readonly T[], itemOf: (member: T) => WorkItem | null): WorkSegment<T>[] {
  const segments: WorkSegment<T>[] = []
  const state: { run: { name: string; members: T[]; tools: ToolItem[] } | null; held: T[] } = { run: null, held: [] }
  const close = () => {
    const { run, held } = state
    if (run && run.tools.length > 1) segments.push({ kind: 'run', members: run.members, tools: run.tools })
    else if (run) for (const member of run.members) segments.push({ kind: 'step', member })
    for (const member of held) segments.push({ kind: 'step', member })
    state.run = null
    state.held = []
  }
  for (const member of members) {
    const item = itemOf(member)
    const name = runName(item)
    const { run } = state
    if (item?.type === 'reasoning' && run) {
      state.held.push(member)
      continue
    }
    if (name !== null && run?.name === name) {
      run.members.push(...state.held, member)
      run.tools.push(item as ToolItem)
      state.held = []
      continue
    }
    close()
    if (name !== null) state.run = { name, members: [member], tools: [item as ToolItem] }
    else segments.push({ kind: 'step', member })
  }
  close()
  return segments
}

const SHOWN_SUBJECTS = 2

export function runSubjects(tools: readonly ToolItem[]) {
  const subjects = [...new Set(tools.flatMap((tool) => (tool.subject ? [tool.subject] : [])))]
  if (!subjects.length) return ''
  const shown = subjects.slice(0, SHOWN_SUBJECTS).join(copyOf(workLogCopy).listSep)
  return tools.length > SHOWN_SUBJECTS ? copyOf(workLogCopy).subjectsAndMore(shown, tools.length) : shown
}

const MARKUP = /\*\*|__|`|^\s*(?:#+|>|[-*]|\d+\.)\s+/g
const SENTENCE_END = /^(.+?(?:[\u3002\uff01\uff1f]|[.!?](?=\s|$)))/u

export function firstSentence(text: string) {
  const line =
    text
      .split('\n')
      .map((part) => part.replace(MARKUP, '').trim())
      .find(Boolean) ?? ''
  return SENTENCE_END.exec(line)?.[1] ?? line
}
