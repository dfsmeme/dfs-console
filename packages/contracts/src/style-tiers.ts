import { STYLE_LOOK } from './styles.ts'

export const STYLE_TIERS = ['must', 'prefer', 'reference'] as const
export type StyleTier = (typeof STYLE_TIERS)[number]

export const STYLE_TIER_HEADINGS = {
  zh: { must: '\u5fc5\u5b88', prefer: '\u503e\u5411', reference: '\u53c2\u8003' },
  en: { must: 'Must', prefer: 'Prefer', reference: 'Reference' },
} as const satisfies Record<'zh' | 'en', Record<StyleTier, string>>

export type StyleTierLanguage = keyof typeof STYLE_TIER_HEADINGS

export interface StyleTierItem {
  tier: StyleTier | null
  text: string
}

export interface StyleTierParse {
  tiered: boolean
  language: StyleTierLanguage | null
  items: StyleTierItem[]
}

const HEADING = /^#{2,4}[ \t]+(\S+)[ \t]*$/
const FENCE = /^[ \t]*(```|~~~)/

function headingTier(line: string): { tier: StyleTier; language: StyleTierLanguage } | null {
  const word = HEADING.exec(line)?.[1]
  if (!word) return null
  for (const language of ['zh', 'en'] as const)
    for (const tier of STYLE_TIERS)
      if (STYLE_TIER_HEADINGS[language][tier].toLowerCase() === word.toLowerCase()) return { tier, language }
  return null
}

export function defaultStyleTier(section: string, brand: boolean): StyleTier {
  return brand && section === STYLE_LOOK ? 'must' : 'prefer'
}

export function parseStyleTiers(text: string): StyleTierParse {
  const items: StyleTierItem[] = []
  let tier: StyleTier | null = null
  let language: StyleTierLanguage | null = null
  let fenced = false
  let current: StyleTierItem | null = null
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (!fenced) {
      const heading = headingTier(line)
      if (heading) {
        tier = heading.tier
        language ??= heading.language
        current = null
        continue
      }
    }
    const fence = FENCE.test(line)
    const continues = current !== null && (fenced || (line.trim() !== '' && /^[ \t]/.test(line)))
    if (continues && current) current.text += `\n${line}`
    else if (line.trim()) {
      current = { tier, text: line }
      items.push(current)
    } else current = fenced ? current : null
    if (fence) fenced = !fenced
  }
  return { tiered: language !== null, language, items }
}

export function writeStyleTiers(
  items: readonly StyleTierItem[],
  fallback: StyleTier,
  language: StyleTierLanguage,
): string {
  const kept = items.filter((item) => item.text.trim())
  if (kept.every((item) => item.tier === null)) return kept.map((item) => item.text).join('\n')
  return STYLE_TIERS.flatMap((tier) => {
    const lines = kept.filter((item) => (item.tier ?? fallback) === tier).map((item) => item.text)
    return lines.length ? [`### ${STYLE_TIER_HEADINGS[language][tier]}\n${lines.join('\n')}`] : []
  }).join('\n\n')
}

export function styleTierSegments(text: string, fallback: StyleTier): Partial<Record<StyleTier, string>> {
  const { items } = parseStyleTiers(text)
  const out: Partial<Record<StyleTier, string>> = {}
  for (const tier of STYLE_TIERS) {
    const lines = items.filter((item) => (item.tier ?? fallback) === tier).map((item) => item.text)
    if (lines.length) out[tier] = lines.join('\n')
  }
  return out
}

const LIST_MARK = /^\s*(?:[-*+]|\d+[.\u3001)])\s+/
const SUMMARY_ORDER: readonly (StyleTier | null)[] = ['reference', null, 'prefer', 'must']

export function styleSummaryText(text: string): string {
  const { items } = parseStyleTiers(text)
  return SUMMARY_ORDER.flatMap((tier) =>
    items.filter((item) => item.tier === tier).map((item) => item.text.replace(LIST_MARK, '')),
  ).join('\n')
}
