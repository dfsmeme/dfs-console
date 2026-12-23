import type { TopicOutline } from '@dfs/contracts'

const SAME_DIRECTION = 0.62

function pairs(text: string) {
  const bare = Array.from(
    text
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ''),
  )
  const found = new Set<string>()
  for (let at = 0; at + 1 < bare.length; at += 1) found.add(`${bare[at]}${bare[at + 1]}`)
  return found
}

export function likeness(a: string, b: string) {
  const left = pairs(a)
  const right = pairs(b)
  if (!left.size || !right.size) return left.size === right.size ? 1 : 0
  let shared = 0
  for (const pair of left) if (right.has(pair)) shared += 1
  return (2 * shared) / (left.size + right.size)
}

function partsOf(outline: TopicOutline) {
  return {
    claim: `${outline.title}${outline.hook}`,
    points: outline.sections.map((section) => section.point).join(''),
    evidence: outline.sections.map((section) => section.evidence).join(''),
  }
}

export type SamePart = 'claim' | 'points' | 'evidence'

export function samePart(a: TopicOutline, b: TopicOutline): SamePart | null {
  const left = partsOf(a)
  const right = partsOf(b)
  for (const part of ['claim', 'points', 'evidence'] as const)
    if (likeness(left[part], right[part]) > SAME_DIRECTION) return part
  return null
}

export function sameOutline(a: TopicOutline, b: TopicOutline) {
  const text = ({ title, hook, sections, ending }: TopicOutline) =>
    JSON.stringify([title, hook, sections.map(({ point, evidence }) => [point, evidence]), ending])
  return text(a) === text(b)
}
