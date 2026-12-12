import { createTwoFilesPatch, diffChars, diffLines } from 'diff'

export const DIFF_TIMEOUT_MS = 1500
export const DIFF_CONTEXT = 3
const INLINE_LINE_LIMIT = 2000
const INLINE_CHANGED_SHARE = 0.6

export interface DiffPart {
  text: string
  changed: boolean
}

export type DiffKind = 'same' | 'removed' | 'added'

export interface DiffLine {
  kind: DiffKind
  text: string
  before: number | null
  after: number | null
  parts: DiffPart[] | null
}

export type DiffBlock = { kind: 'lines'; lines: DiffLine[] } | { kind: 'fold'; lines: DiffLine[] }

function splitLines(value: string) {
  const lines = value.split('\n')
  if (value.endsWith('\n')) lines.pop()
  return lines
}

function inline(before: string, after: string): [DiffPart[], DiffPart[]] | null {
  if (before.length > INLINE_LINE_LIMIT || after.length > INLINE_LINE_LIMIT) return null
  const changes = diffChars(before, after)
  const changed = changes.reduce((sum, change) => sum + (change.added || change.removed ? change.value.length : 0), 0)
  if (changed > (before.length + after.length) * INLINE_CHANGED_SHARE) return null
  const old: DiffPart[] = []
  const next: DiffPart[] = []
  for (const change of changes) {
    if (!change.added) old.push({ text: change.value, changed: change.removed })
    if (!change.removed) next.push({ text: change.value, changed: change.added })
  }
  return [old, next]
}

function pairRuns(lines: DiffLine[]) {
  let at = 0
  while (at < lines.length) {
    if (lines[at]?.kind !== 'removed') {
      at += 1
      continue
    }
    const start = at
    while (lines[at]?.kind === 'removed') at += 1
    const middle = at
    while (lines[at]?.kind === 'added') at += 1
    const pairs = Math.min(middle - start, at - middle)
    for (let index = 0; index < pairs; index += 1) {
      const old = lines[start + index]
      const next = lines[middle + index]
      if (!old || !next) continue
      const parts = inline(old.text, next.text)
      if (!parts) continue
      old.parts = parts[0]
      next.parts = parts[1]
    }
  }
}

function ended(text: string) {
  return text && !text.endsWith('\n') ? `${text}\n` : text
}

export function lineDiff(before: string, after: string): DiffLine[] | null {
  const changes = diffLines(ended(before), ended(after), { timeout: DIFF_TIMEOUT_MS })
  if (!changes) return null
  const lines: DiffLine[] = []
  let old = 1
  let next = 1
  for (const change of changes) {
    for (const text of splitLines(change.value)) {
      if (change.added) lines.push({ kind: 'added', text, before: null, after: next++, parts: null })
      else if (change.removed) lines.push({ kind: 'removed', text, before: old++, after: null, parts: null })
      else lines.push({ kind: 'same', text, before: old++, after: next++, parts: null })
    }
  }
  pairRuns(lines)
  return lines
}

export function foldContext(lines: readonly DiffLine[], context = DIFF_CONTEXT): DiffBlock[] {
  const near = lines.map((_, at) =>
    lines.slice(Math.max(0, at - context), at + context + 1).some((other) => other.kind !== 'same'),
  )
  const blocks: DiffBlock[] = []
  for (const [at, line] of lines.entries()) {
    const kind = near[at] ? 'lines' : 'fold'
    const last = blocks.at(-1)
    if (last?.kind === kind) last.lines.push(line)
    else blocks.push({ kind, lines: [line] })
  }
  return blocks
}

export function unifiedDiff(path: string, before: string, after: string, fromLabel: string, toLabel: string) {
  return (
    createTwoFilesPatch(path, path, before, after, fromLabel, toLabel, {
      context: DIFF_CONTEXT,
      timeout: DIFF_TIMEOUT_MS,
    }) ?? null
  )
}

export interface DiffSummary {
  removed: number
  added: number
  rows: number
}

export function diffSummary(lines: readonly DiffLine[]): DiffSummary {
  const removed = lines.filter((line) => line.kind === 'removed').length
  const added = lines.filter((line) => line.kind === 'added').length
  const rows = foldContext(lines).reduce((sum, block) => sum + (block.kind === 'fold' ? 1 : block.lines.length), 0)
  return { removed, added, rows }
}
