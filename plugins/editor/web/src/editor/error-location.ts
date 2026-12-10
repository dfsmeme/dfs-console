import { copyOf } from '@dfs/contracts'
import { errorLocationCopy } from '../copy/editor/error-location'
export interface StackFrame {
  url: string
  line: number
  column: number
}

export interface SourceMapLike {
  sources: string[]
  sourcesContent?: (string | null)[]
  mappings: string
}

export interface SourcePosition {
  source: number
  line: number
  column: number
}

export interface ErrorLocation {
  file: string
  line: number
  column: number
  frame: string | null
}

const FRAME_URL = /((?:https?|file):\/\/[^\s()]+?):(\d+):(\d+)\)?\s*$/
const INLINE_MAP = /\/\/# sourceMappingURL=data:application\/json(?:;charset=[^;,]+)?;base64,([A-Za-z0-9+/=]+)\s*$/
const VLQ = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const LIBRARY = /^remotion\/src\/(?:dfs\/|kit\/|timeline\.ts$|register\.ts$)/
const CONTEXT_BEFORE = 2
const CONTEXT_AFTER = 1

export function parseStack(stack: string): StackFrame[] {
  const frames: StackFrame[] = []
  for (const row of stack.split('\n')) {
    const match = FRAME_URL.exec(row.trim())
    if (match) frames.push({ url: match[1] as string, line: Number(match[2]), column: Number(match[3]) })
  }
  return frames
}

export function filePathOf(url: string) {
  let pathname: string
  try {
    pathname = new URL(url).pathname
  } catch {
    return null
  }
  const at = pathname.indexOf('/@fs/')
  if (at < 0) return null
  try {
    return decodeURIComponent(pathname.slice(at + '/@fs'.length))
  } catch {
    return null
  }
}

function relativeTo(file: string, repoDir: string) {
  const prefix = repoDir.endsWith('/') ? repoDir : `${repoDir}/`
  if (!file.startsWith(prefix)) return null
  const rel = file.slice(prefix.length)
  return rel.split('/').includes('node_modules') ? null : rel
}

export function projectFrame(frames: readonly StackFrame[], repoDir: string) {
  const ours = frames.flatMap((frame) => {
    const path = filePathOf(frame.url)
    const rel = path ? relativeTo(path, repoDir) : null
    return rel ? [{ frame, rel }] : []
  })
  return ours.find((entry) => !LIBRARY.test(entry.rel)) ?? ours[0] ?? null
}

function decodeSegment(segment: string) {
  const values: number[] = []
  let value = 0
  let shift = 0
  for (const char of segment) {
    const digit = VLQ.indexOf(char)
    if (digit < 0) return null
    value += (digit & 31) << shift
    if (digit & 32) {
      shift += 5
      continue
    }
    values.push(value & 1 ? -(value >>> 1) : value >>> 1)
    value = 0
    shift = 0
  }
  return values
}

export function originalPosition(map: SourceMapLike, line: number, column: number): SourcePosition | null {
  const rows = map.mappings.split(';')
  let source = 0
  let sourceLine = 0
  let sourceColumn = 0
  let best: SourcePosition | null = null
  for (let index = 0; index < rows.length && index < line; index++) {
    let generated = 0
    for (const segment of (rows[index] as string).split(',')) {
      if (!segment) continue
      const values = decodeSegment(segment)
      if (!values) return null
      generated += values[0] ?? 0
      if (values.length < 4) continue
      source += values[1] as number
      sourceLine += values[2] as number
      sourceColumn += values[3] as number
      if (index === line - 1 && generated <= column - 1) {
        best = { source, line: sourceLine + 1, column: sourceColumn + 1 }
      }
    }
  }
  return best
}

export function inlineSourceMap(code: string): SourceMapLike | null {
  const match = INLINE_MAP.exec(code)
  if (!match) return null
  try {
    const json = new TextDecoder().decode(Uint8Array.from(atob(match[1] as string), (char) => char.charCodeAt(0)))
    const map = JSON.parse(json) as Partial<SourceMapLike>
    return typeof map.mappings === 'string' && Array.isArray(map.sources) ? (map as SourceMapLike) : null
  } catch {
    return null
  }
}

export function codeFrame(source: string, line: number, column: number) {
  const rows = source.split('\n')
  const from = Math.max(1, line - CONTEXT_BEFORE)
  const to = Math.min(rows.length, line + CONTEXT_AFTER)
  const width = String(to).length
  const out: string[] = []
  for (let at = from; at <= to; at++) {
    out.push(`${at === line ? '>' : ' '} ${String(at).padStart(width)} | ${rows[at - 1] ?? ''}`)
    if (at === line) out.push(`  ${' '.repeat(width)} | ${' '.repeat(Math.max(0, column - 1))}^`)
  }
  return out.join('\n')
}

const sources = new Map<string, Promise<string | null>>()

function moduleText(url: string) {
  let text = sources.get(url)
  if (!text) {
    text = fetch(url, { cache: 'force-cache' })
      .then((res) => (res.ok ? res.text() : null))
      .catch(() => null)
    sources.set(url, text)
  }
  return text
}

export async function locateError(
  error: unknown,
  repoDir: string,
  read: (url: string) => Promise<string | null> = moduleText,
): Promise<ErrorLocation | null> {
  const stack = error instanceof Error ? (error.stack ?? '') : ''
  const found = projectFrame(parseStack(stack), repoDir)
  if (!found) return null
  const { frame, rel } = found
  const code = await read(frame.url)
  const map = code ? inlineSourceMap(code) : null
  const position = map ? originalPosition(map, frame.line, frame.column) : null
  if (!map || !position) return { file: rel, line: frame.line, column: frame.column, frame: null }
  const content = map.sourcesContent?.[position.source]
  return {
    file: rel,
    line: position.line,
    column: position.column,
    frame: content ? codeFrame(content, position.line, position.column) : null,
  }
}

export function locationText(location: ErrorLocation) {
  return copyOf(errorLocationCopy).line(location.file, location.line)
}
