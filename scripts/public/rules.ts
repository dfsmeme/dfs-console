import { readFileSync } from 'node:fs'

export type PublicRules = ReturnType<typeof parseRules>

const SECTIONS = ['exclude', 'media', 'placeholders'] as const

type Section = (typeof SECTIONS)[number]

function meaningfulLines(text: string) {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
}

export function parseRules(text: string) {
  const rules: Record<Section, string[]> = { exclude: [], media: [], placeholders: [] }
  let section: Section | null = null
  for (const line of meaningfulLines(text)) {
    const header = /^\[(.+)\]$/.exec(line)
    if (header) {
      const name = header[1] as Section
      if (!SECTIONS.includes(name)) throw new Error(`rules.txt 里没有这一段：[${header[1]}]`)
      section = name
      continue
    }
    if (!section) throw new Error(`rules.txt 的"${line}"不在任何一段里`)
    rules[section].push(line)
  }
  return {
    exclude: matcher(rules.exclude),
    media: matcher(rules.media),
    placeholders: new Set(rules.placeholders.map((name) => name.toLowerCase())),
  }
}

export function readRules(file: string) {
  return parseRules(readFileSync(file, 'utf8'))
}

export function readWords(file: string) {
  return meaningfulLines(readFileSync(file, 'utf8'))
}

function globToRegExp(glob: string) {
  const dir = glob.endsWith('/')
  const body = (dir ? glob.slice(0, -1) : glob)
    .split('/')
    .map((part) =>
      part === '**'
        ? '(?:.*/)?'
        : `${part
            .replace(/[.+^${}()|[\]\\]/g, '\\$&')
            .replace(/\*/g, '[^/]*')
            .replace(/\?/g, '[^/]')}/`,
    )
    .join('')
    .replace(/\/$/, '')
  return new RegExp(`^${body}${dir ? '/' : '$'}`)
}

function matcher(globs: string[]) {
  const patterns = globs.map(globToRegExp)
  return (file: string) => patterns.some((pattern) => pattern.test(file))
}
