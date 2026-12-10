import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { copyOf, HYPERFRAMES_ENTRY } from '@dfs/contracts'
import { parseSync } from 'vite'
import type { HyperframesIssue, LocateResponse } from '../shared/api.ts'
import { hyperframesCheckCopy } from './copy/hyperframes-check.ts'
import { withoutComments } from './hyperframes-page.ts'
import { resolvePublicPath } from './static.ts'

const PARSE_LIMIT_BYTES = 512 * 1024
const SCRIPT = /<script\b([^>]*)>([\s\S]*?)<\/script/gi
const COMPOSITION = /\bdata-composition-src\s*=\s*(?:"([^"]+)"|'([^']+)')/gi
const ROOT_COMPOSITION = /\bdata-composition-id\s*=/i
const JS_TYPES = new Set(['', 'text/javascript', 'application/javascript', 'module'])

function attribute(attrs: string, name: string) {
  const match = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(attrs)
  return match ? (match[1] ?? match[2] ?? match[3] ?? '') : null
}

function positionAt(text: string, offset: number) {
  const before = text.slice(0, offset)
  const line = before.split('\n').length
  return { line, column: offset - before.lastIndexOf('\n') }
}

export function isLocal(url: string) {
  return url !== '' && !/^(?:[a-z][a-z0-9+.-]*:|\/\/|\/)/i.test(url)
}

export function relativeTo(from: string, url: string) {
  const clean = url.split(/[?#]/, 1)[0] ?? ''
  return path.posix.normalize(path.posix.join(path.posix.dirname(from), clean))
}

function syntaxIssues(file: string, text: string, code: string, offset: number, module: boolean): HyperframesIssue[] {
  const { errors } = parseSync(file, code, { lang: 'js', sourceType: module ? 'module' : 'script' })
  return errors.slice(0, 1).map((error) => {
    const at = error.labels[0]?.start
    return {
      file,
      ...(at === undefined ? { line: null, column: null } : positionAt(text, offset + at)),
      message: error.message,
    }
  })
}

interface SourceFile {
  file: string
  text: string
}

async function readSource(dir: string, file: string): Promise<string | null> {
  const found = await resolvePublicPath(dir, file.split('/').map(encodeURIComponent).join('/'))
  if (!found.ok) return null
  const info = await stat(found.file).catch(() => null)
  return info?.isFile() ? readFile(found.file, 'utf8').catch(() => null) : null
}

export async function readSources(dir: string): Promise<{ sources: SourceFile[]; issues: HyperframesIssue[] }> {
  const sources: SourceFile[] = []
  const issues: HyperframesIssue[] = []
  const seen = new Set<string>([HYPERFRAMES_ENTRY])
  const queue: string[] = [HYPERFRAMES_ENTRY]
  while (queue.length) {
    const file = queue.shift() as string
    const text = await readSource(dir, file)
    if (text === null) {
      if (file === HYPERFRAMES_ENTRY)
        issues.push({ file, line: null, column: null, message: copyOf(hyperframesCheckCopy).noFile })
      continue
    }
    sources.push({ file, text })
    if (!/\.html?$/i.test(file)) continue
    const html = withoutComments(text)
    const follow = async (target: string, offset: number, what: string) => {
      if (seen.has(target)) return
      seen.add(target)
      if (/\.min\.js$/i.test(target)) return
      if ((await readSource(dir, target)) === null) {
        issues.push({ file, ...positionAt(text, offset), message: copyOf(hyperframesCheckCopy).missing(what, target) })
        return
      }
      queue.push(target)
    }
    for (const match of html.matchAll(COMPOSITION)) {
      const url = match[1] ?? match[2] ?? ''
      if (isLocal(url))
        await follow(relativeTo(HYPERFRAMES_ENTRY, url), match.index, copyOf(hyperframesCheckCopy).composition)
    }
    for (const match of html.matchAll(SCRIPT)) {
      const src = attribute(match[1] ?? '', 'src')
      if (src && isLocal(src) && file === HYPERFRAMES_ENTRY)
        await follow(relativeTo(file, src), match.index, copyOf(hyperframesCheckCopy).script)
    }
  }
  return { sources, issues }
}

export async function checkHyperframes(dir: string): Promise<HyperframesIssue[]> {
  const { sources, issues } = await readSources(dir)
  for (const { file, text } of sources) {
    if (text.length > PARSE_LIMIT_BYTES) continue
    if (!/\.html?$/i.test(file)) {
      issues.push(...syntaxIssues(file, text, text, 0, /\.mjs$/i.test(file)))
      continue
    }
    const html = withoutComments(text)
    if (file === HYPERFRAMES_ENTRY && !ROOT_COMPOSITION.test(html))
      issues.push({ file, line: null, column: null, message: copyOf(hyperframesCheckCopy).noRoot })
    for (const match of html.matchAll(SCRIPT)) {
      const attrs = match[1] ?? ''
      const type = attribute(attrs, 'type')?.trim().toLowerCase() ?? ''
      if (attribute(attrs, 'src') !== null || !JS_TYPES.has(type)) continue
      const start = match.index + match[0].indexOf('>', attrs.length) + 1
      issues.push(...syntaxIssues(file, text, match[2] ?? '', start, type === 'module'))
    }
  }
  return issues
}

export async function locateLine(dir: string, lines: readonly string[]): Promise<LocateResponse> {
  const { sources } = await readSources(dir)
  for (const wanted of lines) {
    const hits = sources.flatMap(({ file, text }) =>
      text.split('\n').flatMap((line, index) => (line.trim() === wanted.trim() ? [{ file, line: index + 1 }] : [])),
    )
    if (hits.length === 1) return hits[0] as { file: string; line: number }
  }
  return null
}
