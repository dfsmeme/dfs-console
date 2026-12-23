export interface FeedEntry {
  title: string
  url: string
  summary: string
  publishedAt: number | null
}

export const FEED_TITLE_LIMIT = 300
export const FEED_SUMMARY_LIMIT = 600

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

export function decodeEntities(text: string) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name.startsWith('#')) {
      const code = /^#x/i.test(name) ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1))
      return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : ''
    }
    return NAMED[name.toLowerCase()] ?? whole
  })
}

function rawText(inner: string) {
  return inner
    .split(/(<!\[CDATA\[[\s\S]*?\]\]>)/)
    .map((part) => (part.startsWith('<![CDATA[') ? part.slice(9, -3) : decodeEntities(part)))
    .join('')
}

export function plainText(html: string) {
  const bare = html.replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' ').replace(/<[^>]*>/g, ' ')
  return decodeEntities(bare).replace(/\s+/g, ' ').trim()
}

function clip(text: string, limit: number) {
  const chars = Array.from(text)
  return chars.length > limit ? `${chars.slice(0, limit - 1).join('')}…` : text
}

function child(block: string, names: readonly string[]) {
  for (const name of names) {
    const found = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}\\s*>`, 'i').exec(block)
    if (found?.[1]?.trim()) return rawText(found[1]).trim()
  }
  return ''
}

function attribute(tag: string, name: string) {
  const found = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag)
  return found ? decodeEntities(found[1] ?? found[2] ?? '') : ''
}

function linkOf(block: string, base: string) {
  const tags = block.match(/<link\b[^>]*>/gi) ?? []
  const atom = tags.filter((tag) => attribute(tag, 'href'))
  const chosen = atom.find((tag) => (attribute(tag, 'rel') || 'alternate') === 'alternate') ?? atom[0]
  const guid = /<guid\b[^>]*isPermaLink\s*=\s*["']false/i.test(block) ? '' : child(block, ['guid'])
  const raw = (chosen ? attribute(chosen, 'href') : child(block, ['link'])) || guid
  if (!raw) return ''
  try {
    const url = new URL(raw, base)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : ''
  } catch {
    return ''
  }
}

export function parseFeed(xml: string, base: string): FeedEntry[] | null {
  const body = xml.replace(/<!--[\s\S]*?-->/g, '')
  if (!/<(rss|feed|rdf:RDF)\b/i.test(body)) return null
  const blocks = body.match(/<(item|entry)\b[^>]*>[\s\S]*?<\/\1\s*>/gi) ?? []
  return blocks.flatMap((block) => {
    const title = clip(plainText(child(block, ['title'])), FEED_TITLE_LIMIT)
    const url = linkOf(block, base)
    if (!title || !url) return []
    const at = Date.parse(child(block, ['pubDate', 'published', 'updated', 'dc:date']))
    const summary = plainText(child(block, ['description', 'summary', 'content:encoded', 'content']))
    return [{ title, url, summary: clip(summary, FEED_SUMMARY_LIMIT), publishedAt: Number.isFinite(at) ? at : null }]
  })
}

const TRACKING = /^(utm_.*|fbclid|gclid|ref|ref_src|source|cmpid|mc_cid|mc_eid)$/i

export function linkKey(value: string) {
  const url = new URL(value)
  for (const name of [...url.searchParams.keys()]) if (TRACKING.test(name)) url.searchParams.delete(name)
  url.searchParams.sort()
  const path = url.pathname.replace(/\/+$/, '')
  return `${url.hostname.toLowerCase().replace(/^www\./, '')}${path}${url.search}`
}

export function titleKey(title: string) {
  return title
    .normalize('NFKC')
    .toLowerCase()
    .replace(/(?<!\p{N})\.|\.(?!\p{N})/gu, '')
    .replace(/[^\p{L}\p{N}.]+/gu, '')
}
