import { z } from 'zod'
import { ItemKindId, PluginIcon, type PluginManifest, type ProjectItemKind } from './plugin.ts'
import { CitationSource } from './view.ts'

export const ITEM_ID_LIMIT = 1000
export const ITEM_CODE_LIMIT = 40
export const ITEM_NAME_LIMIT = 300
export const ITEM_DETAIL_LIMIT = 200
export const ITEM_QUERY_LIMIT = 200
export const ITEM_FIND_LIMIT = 200
export const ITEM_RESOLVE_LIMIT = 500
export const ITEM_CARD_TITLE_LIMIT = 200
export const ITEM_CARD_TEXT_LIMIT = 20_000
export const HOST_ITEMS_CHANGED_PATH = '/host/items-changed'

const ItemId = z.string().min(1).max(ITEM_ID_LIMIT)
const ItemProject = z.string().min(1).max(64)

const clipped = (limit: number) => z.string().transform((value) => value.slice(0, limit))

export const ItemRef = z.object({ kind: ItemKindId, id: ItemId })

export type ItemRef = z.infer<typeof ItemRef>

export const ProjectItem = ItemRef.extend({
  code: z.string().max(ITEM_CODE_LIMIT).optional(),
  name: clipped(ITEM_NAME_LIMIT),
  detail: clipped(ITEM_DETAIL_LIMIT).optional(),
  icon: PluginIcon.optional(),
  thumb: z
    .string()
    .max(2000)
    .regex(/^(?!\/)(?![a-z][a-z0-9+.-]*:)(?!.*(?:^|[/?#])\.\.(?:[/?#]|$))/i)
    .optional(),
})

export type ProjectItem = z.infer<typeof ProjectItem>

export const ItemKindCount = z.object({
  id: ItemKindId,
  total: z.number().int().nonnegative(),
  count: z.number().int().nonnegative(),
  text: z.string().max(ITEM_NAME_LIMIT).optional(),
})

export type ItemKindCount = z.infer<typeof ItemKindCount>

export const ItemsRequest = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('find'),
    projectId: ItemProject,
    query: z.string().max(ITEM_QUERY_LIMIT),
    kind: ItemKindId.nullable(),
    limit: z.number().int().min(0).max(ITEM_FIND_LIMIT),
  }),
  z.object({
    action: z.literal('resolve'),
    projectId: ItemProject,
    refs: z.array(ItemRef).max(ITEM_RESOLVE_LIMIT),
  }),
  z.object({ action: z.literal('cite'), projectId: ItemProject, ref: ItemRef }),
])

export type ItemsRequest = z.infer<typeof ItemsRequest>

export const ItemsFound = z.object({ kinds: z.array(ItemKindCount), items: z.array(ProjectItem) })

export type ItemsFound = z.infer<typeof ItemsFound>

export const ItemsResolved = z.object({ items: z.array(ProjectItem) })

export type ItemsResolved = z.infer<typeof ItemsResolved>

export const ItemCard = z.object({
  title: z.string().trim().min(1).max(ITEM_CARD_TITLE_LIMIT),
  text: z.string().min(1).max(ITEM_CARD_TEXT_LIMIT),
  handoff: z.string().min(1).max(100).optional(),
})

export type ItemCard = z.infer<typeof ItemCard>

export const ItemCited = z.object({ card: ItemCard.nullable() })

export type ItemCited = z.infer<typeof ItemCited>

export const HostItemsChanged = z.object({ projectId: ItemProject.nullable() })

export type HostItemsChanged = z.infer<typeof HostItemsChanged>

type KindLocator = Pick<ProjectItemKind, 'key' | 'params'>

export function itemSource(window: string, kind: KindLocator, id: string): CitationSource {
  return { window, params: { ...kind.params, [kind.key]: id } }
}

export function itemKindOf(
  manifest: Pick<PluginManifest, 'id' | 'items'>,
  source: CitationSource,
): { kind: ProjectItemKind; id: string } | null {
  if (source.window !== manifest.id) return null
  for (const kind of manifest.items?.kinds ?? []) {
    const id = source.params[kind.key]
    if (id && sourceKey(itemSource(source.window, kind, id)) === sourceKey(source)) return { kind, id }
  }
  return null
}

export function isPlace(manifest: Pick<PluginManifest, 'id' | 'places'>, source: CitationSource) {
  if (source.window !== manifest.id) return false
  return manifest.places.some(
    (place) =>
      Boolean(source.params[place.key]) &&
      Object.entries(source.params).every(([key, value]) => value && (key === place.key || place.with.includes(key))),
  )
}

export function sourceKey(source: CitationSource) {
  return JSON.stringify([source.window, ...Object.entries(source.params).sort(([a], [b]) => (a < b ? -1 : 1))])
}

export function parseCitationSource(value: unknown): CitationSource | null {
  const parsed = CitationSource.safeParse(value)
  return parsed.success ? parsed.data : null
}

export interface ItemEntry {
  item: ProjectItem
  words?: readonly string[]
}

export interface ItemKindEntries {
  id: string
  entries: readonly ItemEntry[]
  text?: string
}

const plain = (text: string) => text.normalize('NFKC').toLowerCase()
const compact = (text: string) => plain(text).replace(/[\p{P}\p{S}\s]+/gu, '')
const bareCode = (text: string) => compact(text).replace(/(^|\D)0+(?=\d)/g, '$1')

interface Term {
  plain: string
  compact: string
}

export function itemTerms(query: string): Term[] {
  return plain(query)
    .split(/\s+/)
    .filter(Boolean)
    .map((term) => ({ plain: term, compact: compact(term) }))
}

function has(text: string, term: Term) {
  return term.compact ? compact(text).includes(term.compact) : plain(text).includes(term.plain)
}

const EXCERPT_LEAD = 12

function excerpt(text: string, terms: readonly Term[]) {
  const lower = plain(text)
  const at = Math.min(...terms.map((term) => lower.indexOf(term.plain)).filter((index) => index >= 0))
  return Number.isFinite(at) && at > EXCERPT_LEAD * 2 ? `…${text.slice(at - EXCERPT_LEAD)}` : text
}

const RANK_CODE = 0
const RANK_NAME_START = 1
const RANK_NAME = 2
const RANK_WORDS = 3

export function matchItem({ item, words = [] }: ItemEntry, terms: readonly Term[]) {
  if (!terms.length) return { rank: RANK_CODE, item }
  const code = bareCode(item.code ?? '')
  const head = [item.code ?? '', code, item.name]
  const only = terms.length === 1 ? terms[0] : undefined
  const asked = only ? bareCode(only.plain) : ''
  if (asked && code && (code === asked || code.replace(/^\D+/, '') === asked)) return { rank: RANK_CODE, item }
  if (!terms.every((term) => [...head, ...words].some((text) => has(text, term)))) return null
  if (only?.compact && compact(item.name).startsWith(only.compact)) return { rank: RANK_NAME_START, item }
  if (terms.every((term) => head.some((text) => has(text, term)))) return { rank: RANK_NAME, item }
  const word = words.find((text) => terms.some((term) => has(text, term)))
  return { rank: RANK_WORDS, item: word ? { ...item, detail: excerpt(word, terms) } : item }
}

export function itemRank(item: ProjectItem, query: string) {
  return matchItem({ item }, itemTerms(query))?.rank ?? RANK_WORDS
}

export function findItems(
  kinds: readonly ItemKindEntries[],
  request: { query: string; kind: string | null; limit: number },
): ItemsFound {
  const terms = itemTerms(request.query)
  const counts: ItemKindCount[] = []
  const matches: { rank: number; item: ProjectItem }[] = []
  for (const kind of kinds) {
    const found = kind.entries.flatMap((entry) => matchItem(entry, terms) ?? [])
    counts.push({
      id: kind.id,
      total: kind.entries.length,
      count: found.length,
      ...(kind.text === undefined ? {} : { text: kind.text }),
    })
    if (request.kind === null || request.kind === kind.id) matches.push(...found)
  }
  return {
    kinds: counts,
    items: matches
      .sort((a, b) => a.rank - b.rank)
      .slice(0, request.limit)
      .map((match) => match.item),
  }
}
