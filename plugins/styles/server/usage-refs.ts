import type { StaleSection } from '../shared/api.ts'
import type { Blobs } from './blobs.ts'
import { decodeText } from './files.ts'
import type { MaterialRecord } from './history.ts'

const HEADING_BYTES_LIMIT = 4_000_000
const CACHE_LIMIT = 2000
const NAME_CHAR = /[\p{L}\p{N}_\-.]/u
const ASCII_WORD = /^[\x20-\x7e]+$/
const QUOTES: readonly [string, string][] = [
  ['\u300c', '\u300d'],
  ['\u300e', '\u300f'],
  ['\u300a', '\u300b'],
  ['“', '”'],
  ['"', '"'],
  ['`', '`'],
]
const NUMBERING =
  /^(\u7b2c[\u4e00\u4e8c\u4e09\u56db\u4e94\u516d\u4e03\u516b\u4e5d\u5341\u767e\u96f6\u3007\d]+[\u7ae0\u8282\u90e8\u5206\u7bc7]|[\d\u4e00\u4e8c\u4e09\u56db\u4e94\u516d\u4e03\u516b\u4e5d\u5341]+(\.\d+)*[\u3001.\uff0e)\uff09:\uff1a]?|[A-Za-z][.)]|§\s*[\d.]+)\s*/u

const TRAILING_NOTE = /\s*(\uff08[^\uff08\uff09]*\uff09|\([^()]*\))$/

function headingLabel(raw: string) {
  const plain = raw
    .replace(/\s+#+\s*$/, '')
    .replace(/[`*_~]/g, '')
    .trim()
  const label = plain.replace(/[\uff1a:\u3002.]+$/, '').trim()
  return label.replace(TRAILING_NOTE, '').trim() || label
}

export function headingKey(raw: string) {
  return headingLabel(raw).replace(NUMBERING, '').trim()
}

export interface Heading {
  key: string
  label: string
}

export function headingEntries(markdown: string) {
  const headings: Heading[] = []
  let fenced = false
  for (const line of markdown.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced
    if (fenced) continue
    const match = /^ {0,3}#{1,6}\s+(.+)$/.exec(line)
    if (!match?.[1]) continue
    const key = headingKey(match[1])
    if (key) headings.push({ key, label: headingLabel(match[1]) })
  }
  return headings
}

export function headingsOf(markdown: string) {
  return headingEntries(markdown).map((heading) => heading.key)
}

function basename(path: string) {
  return path.slice(path.lastIndexOf('/') + 1)
}

function dirsOf(path: string) {
  const parts = path.split('/').slice(0, -1)
  return parts.map((_, index) => `${parts.slice(0, index + 1).join('/')}/`)
}

export function mentions(text: string, name: string) {
  let at = text.indexOf(name)
  while (at >= 0) {
    const before = text[at - 1] ?? ''
    const after = text[at + name.length] ?? ''
    const openEdge = !before || !NAME_CHAR.test(before) || !ASCII_WORD.test(before)
    const closeEdge = name.endsWith('/') || !after || !NAME_CHAR.test(after) || !ASCII_WORD.test(after) || after === '.'
    if (openEdge && closeEdge) return true
    at = text.indexOf(name, at + 1)
  }
  return false
}

function mentionsNumbered(text: string, label: string) {
  let at = text.indexOf(label)
  while (at >= 0) {
    if (!/[\d.\uff0e]/.test(text[at - 1] ?? '')) return true
    at = text.indexOf(label, at + 1)
  }
  return false
}

export function mentionsChapter(text: string, key: string, labels: readonly string[] = []) {
  if (ASCII_WORD.test(key) ? key.length < 4 : key.length < 2) return false
  if (key.length >= 4 && text.includes(key)) return true
  if (labels.some((label) => label !== key && mentionsNumbered(text, label))) return true
  return QUOTES.some(([open, close]) => text.includes(`${open}${key}${close}`))
}

export interface GoneMaterials {
  files: { path: string; names: string[] }[]
  chapters: { key: string; labels: string[] }[]
}

export class UsageRefs {
  readonly #blobs: Blobs
  readonly #headings = new Map<string, Heading[]>()

  constructor(blobs: Blobs) {
    this.#blobs = blobs
  }

  #headingsOf(file: MaterialRecord) {
    const cached = this.#headings.get(file.blob)
    if (cached) return cached
    const bytes = file.size <= HEADING_BYTES_LIMIT ? this.#blobs.read(file.blob) : null
    const headings = bytes ? headingEntries(decodeText(bytes).text) : []
    if (this.#headings.size >= CACHE_LIMIT) this.#headings.clear()
    this.#headings.set(file.blob, headings)
    return headings
  }

  #chapters(files: readonly MaterialRecord[]) {
    const chapters = new Map<string, Set<string>>()
    for (const file of files)
      if (file.kind === 'markdown')
        for (const heading of this.#headingsOf(file)) {
          const labels = chapters.get(heading.key) ?? new Set<string>()
          labels.add(heading.label)
          chapters.set(heading.key, labels)
        }
    return chapters
  }

  gone(before: readonly MaterialRecord[], after: readonly MaterialRecord[]): GoneMaterials {
    const kept = new Set(after.map((file) => file.path))
    const keptNames = new Set(after.map((file) => basename(file.path)))
    const keptDirs = new Set(after.flatMap((file) => dirsOf(file.path)))
    const files = before
      .filter((file) => !kept.has(file.path))
      .map((file) => {
        const name = basename(file.path)
        return { path: file.path, names: keptNames.has(name) ? [file.path] : [file.path, name] }
      })
    const dirs = [...new Set(before.flatMap((file) => dirsOf(file.path)))]
      .filter((dir) => !keptDirs.has(dir))
      .map((dir) => ({ path: dir, names: [dir] }))
    const now = this.#chapters(after)
    const chapters = [...this.#chapters(before)]
      .filter(([key]) => !now.has(key))
      .map(([key, labels]) => ({ key, labels: [...labels] }))
    return { files: [...dirs, ...files], chapters }
  }

  stale(
    sections: Readonly<Record<string, string>>,
    before: readonly MaterialRecord[],
    after: readonly MaterialRecord[],
  ): StaleSection[] {
    const gone = this.gone(before, after)
    if (!gone.files.length && !gone.chapters.length) return []
    const names = [...new Set([...before, ...after].flatMap((file) => [file.path, basename(file.path)]))].sort(
      (a, b) => b.length - a.length,
    )
    return Object.entries(sections).flatMap(([section, text]) => {
      const files = gone.files
        .filter((file) => file.names.some((name) => mentions(text, name)))
        .map((file) => file.path)
      const prose = names.reduce((rest, name) => rest.replaceAll(name, ' '), text)
      const chapters = gone.chapters
        .filter((chapter) => mentionsChapter(prose, chapter.key, chapter.labels))
        .map((chapter) => chapter.key)
      const inner = files.filter((path) => !files.some((other) => other !== path && path.startsWith(other)))
      return inner.length || chapters.length ? [{ section, files: inner, chapters }] : []
    })
  }
}
