import { lookSummary, type UnansweredUses } from '@dfs/contracts'
import type { ListShow, ListState } from '@/lib/view-state'
import type {
  DraftBrief,
  EffectItem,
  LibraryResponse,
  StyleItem,
  UsesResponse,
  UsingProject,
} from '../../../shared/api'
import type { EffectDraftBrief } from '../../../shared/effects'

export type ShelfItem = (StyleItem & { type: 'style' }) | (EffectItem & { type: 'effect' })
export type ShelfDraft = (DraftBrief & { type: 'style' }) | (EffectDraftBrief & { type: 'effect' })

export const SHELF_SORTS = ['updated', 'name'] as const
export type ShelfSort = (typeof SHELF_SORTS)[number]

export interface Shelf {
  items: readonly ShelfItem[]
  drafts: readonly ShelfDraft[]
}

export interface ShelfSection {
  type: ShelfItem['type']
  titled: boolean
  drafts: ShelfDraft[]
  items: ShelfItem[]
}

export type Place = Pick<ListState, 'show' | 'collection'>

const NAMES = new Intl.Collator('zh', { numeric: true, sensitivity: 'base' })

export function shelfOf(library: LibraryResponse): Shelf {
  return {
    items: [
      ...library.styles.map((style) => ({ ...style, type: 'style' as const })),
      ...library.effects.map((effect) => ({ ...effect, type: 'effect' as const })),
    ],
    drafts: [
      ...library.styleDrafts
        .filter((draft) => draft.kind === 'import')
        .map((draft) => ({ ...draft, type: 'style' as const })),
      ...library.effectDrafts
        .filter((draft) => draft.kind === 'new')
        .map((draft) => ({ ...draft, type: 'effect' as const })),
    ],
  }
}

export function revisionsOf(library: LibraryResponse): ReadonlyMap<string, ShelfDraft> {
  return new Map<string, ShelfDraft>([
    ...library.styleDrafts
      .filter(({ kind }) => kind === 'package')
      .map((draft) => [draft.id, { ...draft, type: 'style' as const }] as const),
    ...library.effectDrafts
      .filter(({ kind }) => kind === 'revise')
      .map((draft) => [draft.id, { ...draft, type: 'effect' as const }] as const),
  ])
}

export function summaryOf(item: ShelfItem) {
  return item.type === 'style' ? lookSummary(item.look) : item.summary
}

function plain(text: string) {
  return text.normalize('NFKC').toLocaleLowerCase()
}

export function matches(words: readonly string[], query: string) {
  const wanted = plain(query).split(/\s+/).filter(Boolean)
  const text = plain(words.join('\n'))
  return wanted.every((word) => text.includes(word))
}

const wordsOf = (item: ShelfItem) => [item.name, item.type === 'style' ? item.look : item.summary]

export function inPlace(item: ShelfItem, place: Place, uses: UsesResponse | null) {
  if (place.collection) return item.collections.includes(place.collection)
  switch (place.show) {
    case 'styles':
      return item.type === 'style'
    case 'effects':
      return item.type === 'effect'
    case 'brand':
      return item.type === 'style' && item.brand
    case 'favorites':
      return item.favorite
    case 'loose':
      return !item.collections.length
    case 'unused':
      return item.type === 'style' && uses !== null && !uses.unanswered.length && !uses.used[item.id]?.length
  }
}

const DRAFTS_IN: Partial<Record<ListShow, ShelfItem['type']>> = { styles: 'style', effects: 'effect' }

export function sectionsIn(
  shelf: Shelf,
  state: Pick<ListState, 'show' | 'collection' | 'query'>,
  sort: ShelfSort,
  uses: UsesResponse | null,
): ShelfSection[] {
  const draftType = state.collection ? undefined : DRAFTS_IN[state.show]
  const drafts = shelf.drafts.filter((draft) => draft.type === draftType && matches([draft.name], state.query))
  const items = shelf.items
    .filter((item) => inPlace(item, state, uses) && matches(wordsOf(item), state.query))
    .sort((a, b) => (sort === 'name' ? NAMES.compare(a.name, b.name) : 0) || b.updatedAt - a.updatedAt)
  const sections = (['style', 'effect'] as const)
    .map((type) => ({
      type,
      titled: false,
      drafts: drafts.filter((draft) => draft.type === type),
      items: items.filter((item) => item.type === type),
    }))
    .filter((section) => section.drafts.length || section.items.length)
  return sections.map((section) => ({ ...section, titled: sections.length > 1 }))
}

export interface ShelfCounts {
  shows: Record<ListShow, number | null>
  collections: Record<string, number>
}

export function countsOf(shelf: Shelf, query: string, uses: UsesResponse | null): ShelfCounts {
  const found = shelf.items.filter((item) => matches(wordsOf(item), query))
  const count = (show: ListShow) => found.filter((item) => inPlace(item, { show, collection: null }, uses)).length
  const collections: Record<string, number> = {}
  for (const item of found) for (const id of item.collections) collections[id] = (collections[id] ?? 0) + 1
  return {
    shows: {
      styles: count('styles'),
      effects: count('effects'),
      brand: count('brand'),
      favorites: count('favorites'),
      loose: count('loose'),
      unused: uses && !uses.unanswered.length ? count('unused') : null,
    },
    collections,
  }
}

export type Deletable = Pick<ShelfItem, 'id' | 'name' | 'version' | 'type'>

export interface DeletePlan {
  free: Deletable[]
  used: { item: Deletable; projects: UsingProject[] }[]
  unanswered: UnansweredUses[]
}

export function deletePlan(items: readonly Deletable[], uses: UsesResponse | null): DeletePlan {
  const used = items.flatMap((item) => {
    const projects = item.type === 'style' ? uses?.used[item.id] : undefined
    return projects?.length ? [{ item, projects }] : []
  })
  const inUse = new Set(used.map(({ item }) => item.id))
  return {
    free: items.filter((item) => !inUse.has(item.id)),
    used,
    unanswered: items.some((item) => item.type === 'style') ? (uses?.unanswered ?? []) : [],
  }
}
