const NEEDS_QUOTES = /[\s"'`$&|;<>()[\]{}*?!#~^]/

export function quotePath(path: string) {
  if (!NEEDS_QUOTES.test(path)) return path
  if (!path.includes('"')) return `"${path}"`
  return `'${path.replaceAll("'", `'\\''`)}'`
}

export function pathsText(paths: readonly string[]) {
  return paths.map(quotePath).join(' ')
}

export interface TextInsert {
  text: string
  caret: number
}

export function insertText(current: string, start: number, end: number, addition: string): TextInsert {
  const before = current.slice(0, start)
  const after = current.slice(end)
  const lead = before && !/\s$/.test(before) ? ' ' : ''
  const trail = after && !/^\s/.test(after) ? ' ' : ''
  const text = `${before}${lead}${addition}${trail}${after}`
  return { text, caret: before.length + lead.length + addition.length + trail.length }
}
