import { copyOf, listSeparator } from '@dfs/contracts'
import type { HyperframesIssue } from '../../../shared/api'
import { problemsCopy } from '../copy/hyperframes/problems'
import type { FrameFault } from './frame-player'

export interface FrameProblem {
  key: string
  where: string | null
  message: string
}

export function frameFileOf(url: string | null, page: string | null): string | null {
  if (!url || !page) return null
  const base = page.slice(0, page.lastIndexOf('/') + 1)
  const path = url.split(/[?#]/, 1)[0] ?? ''
  const at = path.indexOf(base)
  if (at < 0) return null
  try {
    return decodeURIComponent(path.slice(at + base.length)) || null
  } catch {
    return null
  }
}

export function whereOf({ file, line, column }: { file: string | null; line: number | null; column: number | null }) {
  if (!file) return null
  return [file, line, line === null ? null : column].filter((part) => part !== null).join(':')
}

export function issueProblems(issues: readonly HyperframesIssue[]): FrameProblem[] {
  return issues.map((issue) => ({
    key: `issue:${issue.file}:${issue.line}:${issue.message}`,
    where: whereOf(issue),
    message: issue.message,
  }))
}

export function faultProblem(
  fault: FrameFault,
  page: string | null,
  located: { file: string; line: number } | null = null,
): FrameProblem {
  const file = frameFileOf(fault.url, page)
  if (fault.kind === 'resource')
    return { key: `resource:${fault.url}`, where: null, message: copyOf(problemsCopy).loadFailed(file ?? fault.url) }
  const where = located
    ? whereOf({ ...located, column: null })
    : fault.lines.length
      ? null
      : whereOf({ file, line: fault.line, column: fault.column })
  return { key: `error:${fault.url}:${fault.line}:${fault.message}`, where, message: fault.message }
}

export function blockedUrls(faults: readonly FrameFault[]) {
  return [...new Set(faults.flatMap(({ kind, url }) => (kind === 'blocked' && url ? [url] : [])))]
}

const SYNTAX = /SyntaxError|Failed to execute 'appendChild'/

export function visibleFaults(
  faults: readonly FrameFault[],
  issues: readonly HyperframesIssue[] = [],
  page: string | null = null,
) {
  const blocked = new Set(blockedUrls(faults))
  const known = issues
    .map(({ message }) => /^(\u5408\u6210|\u811a\u672c|Composition|Script) \S+/.exec(message)?.[0])
    .filter(Boolean)
  const located = issues.some(({ line }) => line !== null)
  return faults.filter(({ kind, url, message }) => {
    if (kind === 'blocked' || (kind === 'resource' && url && blocked.has(url))) return false
    if (kind === 'resource' && page) {
      const file = frameFileOf(url, page)
      if (file && issues.some((issue) => issue.missingScript === file)) return false
    }
    if (located && SYNTAX.test(message)) return false
    return !known.some((start) => start && message.startsWith(`${start} `))
  })
}

export function versionNote(versions: { project: string[]; editor: string } | null) {
  if (!versions) return null
  const { project, editor } = versions
  const others = project.filter((version) => version !== editor)
  return others.length ? copyOf(problemsCopy).versions(others.join(listSeparator()), editor) : null
}
