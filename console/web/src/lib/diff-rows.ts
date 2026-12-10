export type DiffRowKind = 'add' | 'del' | 'context' | 'hunk' | 'meta'

export interface DiffRow {
  key: number
  kind: DiffRowKind
  text: string
  number: number | null
}

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/

function rowKind(line: string, inHunk: boolean): DiffRowKind {
  if (line.startsWith('@@')) return 'hunk'
  if (line.startsWith('+++') || line.startsWith('---')) return inHunk ? (line[0] === '+' ? 'add' : 'del') : 'meta'
  if (line.startsWith('+')) return 'add'
  if (line.startsWith('-')) return 'del'
  if (line.startsWith('\\')) return 'meta'
  return inHunk ? 'context' : 'meta'
}

export function diffRows(diff: string): DiffRow[] {
  const rows: DiffRow[] = []
  let oldLine: number | null = null
  let newLine: number | null = null
  let offset = 0
  for (const line of diff.split('\n')) {
    const key = offset
    offset += line.length + 1
    const hunk = HUNK.exec(line)
    if (hunk) {
      oldLine = Number(hunk[1])
      newLine = Number(hunk[2])
      rows.push({ key, kind: 'hunk', text: line, number: null })
      continue
    }
    const kind = rowKind(line, newLine !== null)
    let number: number | null = null
    if (kind === 'add' && newLine !== null) number = newLine++
    else if (kind === 'del' && oldLine !== null) number = oldLine++
    else if (kind === 'context' && newLine !== null && oldLine !== null) {
      number = newLine++
      oldLine++
    }
    rows.push({ key, kind, text: line, number })
  }
  return rows
}

export function longestNumber(rows: DiffRow[]) {
  return rows.reduce((max, row) => Math.max(max, row.number ?? 0), 0)
}

export interface ChangedSpan {
  start: number
  end: number
}

function commonPrefix(a: string, b: string) {
  let length = 0
  while (length < a.length && length < b.length && a[length] === b[length]) length++
  return length
}

function commonSuffix(a: string, b: string, prefix: number) {
  let length = 0
  while (
    length < a.length - prefix &&
    length < b.length - prefix &&
    a[a.length - 1 - length] === b[b.length - 1 - length]
  )
    length++
  return length
}

function takeRun(rows: DiffRow[], from: number, kind: DiffRowKind) {
  let end = from
  while (rows[end]?.kind === kind) end++
  return rows.slice(from, end)
}

export function changedSpans(rows: DiffRow[]) {
  const spans = new Map<number, ChangedSpan>()
  let index = 0
  while (index < rows.length) {
    if (rows[index]?.kind !== 'del') {
      index++
      continue
    }
    const removed = takeRun(rows, index, 'del')
    const added = takeRun(rows, index + removed.length, 'add')
    index += removed.length + added.length
    for (let pair = 0; pair < Math.min(removed.length, added.length); pair++) {
      const before = removed[pair] as DiffRow
      const after = added[pair] as DiffRow
      const oldText = before.text.slice(1)
      const newText = after.text.slice(1)
      const prefix = commonPrefix(oldText, newText)
      const suffix = commonSuffix(oldText, newText, prefix)
      if (prefix + suffix === 0) continue
      if (oldText.length - suffix > prefix)
        spans.set(before.key, { start: 1 + prefix, end: 1 + oldText.length - suffix })
      if (newText.length - suffix > prefix)
        spans.set(after.key, { start: 1 + prefix, end: 1 + newText.length - suffix })
    }
  }
  return spans
}

function isChange(row: DiffRow | undefined) {
  return row?.kind === 'add' || row?.kind === 'del'
}

export function firstChange(rows: DiffRow[], spans: Map<number, ChangedSpan>) {
  const start = rows.findIndex(isChange)
  if (start < 0) return null
  for (let index = start; isChange(rows[index]); index++) {
    const row = rows[index] as DiffRow
    const span = spans.get(row.key)
    if (span) return { key: row.key, span }
  }
  return { key: (rows[start] as DiffRow).key, span: null }
}
