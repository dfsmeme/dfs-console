import { defaultStyleTier, parseStyleTiers, STYLE_TIERS, type StyleTier } from '@dfs/contracts'

export interface Point {
  section: string
  text: string
}

export type TierPoints = Record<StyleTier, Point[]>

const LIST_MARK = /^\s*(?:[-*+]|\d+[.\u3001)])\s+/

export function plainPoint(text: string) {
  return text
    .split('\n')
    .map((line) => line.replace(LIST_MARK, '').replace(/^#+\s+/, ''))
    .join('\n')
    .replace(/\*\*|`/g, '')
    .trim()
}

export function pointsOf(
  style: { brand: boolean; sections: Readonly<Record<string, string>> },
  order: readonly string[],
): TierPoints {
  const points: TierPoints = { must: [], prefer: [], reference: [] }
  for (const section of order) {
    const fallback = defaultStyleTier(section, style.brand)
    for (const item of parseStyleTiers(style.sections[section] ?? '').items) {
      const text = plainPoint(item.text)
      if (text) points[item.tier ?? fallback].push({ section, text })
    }
  }
  return points
}

export function bySection(points: readonly Point[]) {
  const groups: { section: string; points: Point[] }[] = []
  for (const point of points) {
    const last = groups.at(-1)
    if (last?.section === point.section) last.points.push(point)
    else groups.push({ section: point.section, points: [point] })
  }
  return groups
}

export const filledTiers = (points: TierPoints) => STYLE_TIERS.filter((tier) => points[tier].length)
