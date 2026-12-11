import {
  bothOf,
  comma,
  copyOf,
  type LocalizedText,
  localized,
  parseStyleTiers,
  type StyleTier,
  type StyleTierLanguage,
  writeStyleTiers,
} from '@dfs/contracts'
import { proposalsAgentText } from './agent-text/proposals.ts'
import type { ProposalConflict, ProposalKind, ProposalStatus, SourceKind, StyleProposal } from './api.ts'
import { proposalsCopy } from './copy/proposals.ts'

export const PROPOSAL_KIND_NAMES: Record<ProposalKind, LocalizedText> = {
  rule: bothOf(proposalsCopy, 'rule'),
  check: bothOf(proposalsCopy, 'check'),
  example: bothOf(proposalsCopy, 'example'),
  counter: bothOf(proposalsCopy, 'counter'),
}

export const PROPOSAL_STATUS_NAMES: Record<ProposalStatus, LocalizedText> = {
  pending: bothOf(proposalsCopy, 'pending'),
  adopted: bothOf(proposalsCopy, 'adopted'),
  rejected: bothOf(proposalsCopy, 'rejected'),
}

export const SOURCE_KIND_NAMES: Record<SourceKind, LocalizedText> = {
  message: bothOf(proposalsCopy, 'message'),
  feedback: bothOf(proposalsCopy, 'feedback'),
  undo: bothOf(proposalsCopy, 'undo'),
  check: bothOf(proposalsCopy, 'checkSource'),
  render: bothOf(proposalsCopy, 'render'),
  other: bothOf(proposalsCopy, 'other'),
}

export const CONFLICT_MARK = (): string => copyOf(proposalsAgentText).conflictMark
const SIMILAR_SHARE = 0.75
const CONTAINED_MIN = 8

export function isExampleKind(kind: ProposalKind) {
  return kind === 'example' || kind === 'counter'
}

export function conflictNote(conflict: ProposalConflict) {
  return copyOf(proposalsAgentText).conflictNote(conflict.chapter, CONFLICT_MARK())
}

export function withConflictNote(text: string, conflict: ProposalConflict | null) {
  if (!conflict || !text.trim() || Object.values(proposalsAgentText).some((copy) => text.includes(copy.conflictMark)))
    return text
  return `${text.trimEnd()}${conflictNote(conflict)}`
}

function joinerFor(text: string) {
  return /^\s*([-*+]|\d+[.\u3001)])\s/.test(text) ? '\n' : '\n\n'
}

export interface ProposalTier {
  tier: StyleTier
  fallback: StyleTier
}

function tierLanguage(...texts: string[]): StyleTierLanguage {
  return texts.some((text) => /[\u4e00-\u9fff]/.test(text)) ? 'zh' : 'en'
}

function tierAt(text: string, at: number, fallback: StyleTier) {
  return parseStyleTiers(`${text.slice(0, at)}x`).items.at(-1)?.tier ?? fallback
}

function placedInTier(rest: string, next: string, { tier, fallback }: ProposalTier) {
  const parsed = parseStyleTiers(rest)
  const added = parseStyleTiers(next).items.map((item) => ({ tier, text: item.text }))
  const items = parsed.items.map((item) => ({ tier: item.tier ?? fallback, text: item.text }))
  const last = items.findLastIndex((item) => item.tier === tier)
  items.splice(last < 0 ? items.length : last + 1, 0, ...added)
  return writeStyleTiers(items, fallback, parsed.language ?? tierLanguage(rest, next))
}

export function appliedText(
  current: string,
  find: string | null,
  text: string,
  conflict: ProposalConflict | null,
  tier: ProposalTier | null = null,
) {
  const next = withConflictNote(text.trim(), conflict)
  const plain = tier && tier.tier === tier.fallback && !parseStyleTiers(current).tiered
  if (tier && next && !plain) {
    if (!find) return placedInTier(current, next, tier)
    const at = current.indexOf(find)
    if (at < 0) return null
    if (tierAt(current, at, tier.fallback) !== tier.tier)
      return placedInTier(`${current.slice(0, at)}${current.slice(at + find.length)}`, next, tier)
  }
  if (find) {
    const at = current.indexOf(find)
    if (at < 0) return null
    return `${current.slice(0, at)}${next}${current.slice(at + find.length)}`.replace(/\n{3,}/g, '\n\n').trim()
  }
  const before = current.trimEnd()
  return before ? `${before}${joinerFor(next)}${next}` : next
}

export function normalized(text: string) {
  return text.replace(/[\s\p{P}\p{S}]+/gu, '').toLowerCase()
}

function bigrams(text: string) {
  const counts = new Map<string, number>()
  for (let at = 0; at < text.length - 1; at += 1) {
    const pair = text.slice(at, at + 2)
    counts.set(pair, (counts.get(pair) ?? 0) + 1)
  }
  return counts
}

export function similar(a: string, b: string) {
  const x = normalized(a)
  const y = normalized(b)
  if (!x || !y) return false
  if (x === y) return true
  const shorter = x.length < y.length ? x : y
  const longer = shorter === x ? y : x
  if (shorter.length >= CONTAINED_MIN && longer.includes(shorter)) return true
  const left = bigrams(x)
  const right = bigrams(y)
  let shared = 0
  for (const [pair, count] of left) shared += Math.min(count, right.get(pair) ?? 0)
  const total = Math.max(1, x.length - 1 + (y.length - 1))
  return (2 * shared) / total >= SIMILAR_SHARE
}

export function proposalWords(proposal: Pick<StyleProposal, 'kind' | 'find' | 'text'>) {
  const removal = Boolean(proposal.find) && !proposal.text.trim()
  if (isExampleKind(proposal.kind)) {
    if (!proposal.find) return copyOf(proposalsCopy).addExample
    return removal ? copyOf(proposalsCopy).removeExample : copyOf(proposalsCopy).editCaption
  }
  if (removal) return copyOf(proposalsCopy).remove
  return proposal.find ? copyOf(proposalsCopy).edit : copyOf(proposalsCopy).add
}

export function shownText(proposal: Pick<StyleProposal, 'text' | 'finalText' | 'status'>) {
  return proposal.status === 'adopted' && proposal.finalText !== null ? proposal.finalText : proposal.text
}

type Decided = Pick<StyleProposal, 'id' | 'kind' | 'section' | 'status' | 'edited' | 'finalText' | 'adoptedVersion'>

export function decisionNote(styleName: string, proposals: readonly Decided[], sectionName: (id: string) => string) {
  const decided = proposals.filter((proposal) => proposal.status !== 'pending')
  if (!decided.length) return null
  const lines = decided.map((proposal) => {
    const where = copyOf(proposalsAgentText).where(
      localized(PROPOSAL_KIND_NAMES[proposal.kind]),
      sectionName(proposal.section),
    )
    if (proposal.status === 'rejected') return copyOf(proposalsAgentText).rejectedLine(proposal.id, where)
    const version = proposal.adoptedVersion ? copyOf(proposalsAgentText).versionNote(proposal.adoptedVersion) : ''
    const edited = proposal.edited ? copyOf(proposalsAgentText).editedNote(proposal.finalText ?? '') : ''
    return copyOf(proposalsAgentText).adoptedLine(proposal.id, where, version, edited)
  })
  const adopted = decided.filter((proposal) => proposal.status === 'adopted').length
  const rejected = decided.length - adopted
  const pending = proposals.length - decided.length
  const counts = [
    adopted ? copyOf(proposalsCopy).adoptedCount(adopted) : '',
    rejected ? copyOf(proposalsCopy).rejectedCount(rejected) : '',
    pending ? copyOf(proposalsCopy).pendingCount(pending) : '',
  ].filter(Boolean)
  return {
    text: [copyOf(proposalsAgentText).handledIntro(styleName), ...lines].join('\n'),
    summary: copyOf(proposalsCopy).summary(counts.join(comma())),
  }
}
