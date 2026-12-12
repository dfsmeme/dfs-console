import { THREAD_TITLE_MAX } from './api.ts'

const SENTENCE_END = /[\u3002\uff01\uff1f!?\uff1b;]|\.(?=\s)/
const URL_PATTERN = /https?:\/\/[^\s<>"'\u300c\u300d\u3010\u3011\uff08\uff09()\uff0c\u3002]+/gi
const FILE_PATTERN = /@([^\s@]+)/g
const LEADING_FILLERS = [
  '\u8bf7\u5e2e\u6211',
  '\u8bf7\u4f60',
  '\u9ebb\u70e6\u4f60',
  '\u5e2e\u6211',
  '\u5e2e\u5fd9',
  '\u9ebb\u70e6',
  '\u4f7f\u7528',
  '\u8bf7',
]
const LEADING_USE = /^\u7528(?=\s*(?:@|https?:\/\/))/i
const LEADING_JUNK = /^[\s,\uff0c:\uff1a\u3001.\u3002;\uff1b!\uff01?\uff1f-]+/
const TITLE_JOIN = ' \u00b7 '

export function clampTitle(text: string) {
  return Array.from(text.trim().replace(/\s+/g, ' ')).slice(0, THREAD_TITLE_MAX).join('').trimEnd()
}

function siteOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./i, '')
  } catch {
    return null
  }
}

function fileName(path: string) {
  const base =
    path
      .replace(/[/\\]+$/, '')
      .split(/[/\\]/)
      .pop() ?? path
  const dot = base.lastIndexOf('.')
  return dot > 0 ? base.slice(0, dot) : base
}

function dropFillers(text: string) {
  let rest = text.replace(LEADING_JUNK, '')
  for (let changed = true; changed; ) {
    changed = false
    const use = LEADING_USE.exec(rest)
    if (use) {
      rest = rest.slice(use[0].length).replace(LEADING_JUNK, '')
      changed = true
      continue
    }
    for (const filler of LEADING_FILLERS) {
      if (!rest.startsWith(filler) || rest.length === filler.length) continue
      rest = rest.slice(filler.length).replace(LEADING_JUNK, '')
      changed = true
      break
    }
  }
  return rest
}

export function ruleTitle(text: string, fallback: string) {
  const line = text.trim().split('\n')[0]?.trim() ?? ''
  if (!line) return fallback
  const sites: string[] = []
  const withoutUrls = line.replace(URL_PATTERN, (url) => {
    const site = siteOf(url)
    if (site && !sites.includes(site)) sites.push(site)
    return ' '
  })
  const cleaned = dropFillers(withoutUrls.trim()).replace(FILE_PATTERN, (_match, path: string) => fileName(path))
  const sentence = clampTitle(cleaned.split(SENTENCE_END)[0] ?? cleaned)
  const title = clampTitle([sentence, sites.join(', ')].filter(Boolean).join(TITLE_JOIN))
  return title || clampTitle(line) || fallback
}
