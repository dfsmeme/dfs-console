export const SHORT_TITLE_MAX = 30

const CLAUSE_BREAK = /[\uff0c\uff1a,:]/g
const SHORTEST_CLAUSE = 8
const DIRS = /(?<![\w.~@+/-])\/?(?:[\w.~@+-]+\/)+(?=[^\s/])/g
const COLLAPSED_DIRS = '…/'
const WORD_CHAR = /[\w.~@+/…-]/

function collapseDirs(title: string) {
  return title.replace(DIRS, (dirs) => (dirs.length > COLLAPSED_DIRS.length ? COLLAPSED_DIRS : dirs))
}

function clauseCut(chars: string[]) {
  const head = chars.slice(0, SHORT_TITLE_MAX + 1).join('')
  let cut = -1
  for (const match of head.matchAll(CLAUSE_BREAK)) cut = match.index
  return cut >= 0 && Array.from(head.slice(0, cut)).length >= SHORTEST_CLAUSE ? head.slice(0, cut) : null
}

function wordCut(chars: string[]) {
  let end = SHORT_TITLE_MAX
  while (end > 0 && WORD_CHAR.test(chars[end - 1] ?? '') && WORD_CHAR.test(chars[end] ?? '')) end--
  const kept = chars.slice(0, end).join('').trimEnd()
  return Array.from(kept).length >= SHORTEST_CLAUSE ? kept : chars.slice(0, SHORT_TITLE_MAX).join('').trimEnd()
}

export function shortTitle(title: string) {
  const full = title.trim()
  if (Array.from(full).length <= SHORT_TITLE_MAX) return full
  const text = collapseDirs(full)
  const chars = Array.from(text)
  if (chars.length <= SHORT_TITLE_MAX) return text
  return clauseCut(chars) ?? `${wordCut(chars)}…`
}

export interface TitleInput {
  value: string
  scrollLeft: number
  focus: (options?: FocusOptions) => void
  setSelectionRange: (start: number, end: number, direction?: 'forward' | 'backward' | 'none') => void
}

export function beginRename(input: TitleInput) {
  input.focus({ preventScroll: true })
  input.setSelectionRange(0, input.value.length, 'backward')
  input.scrollLeft = 0
}
