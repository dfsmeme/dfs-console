import { copyOf } from '@dfs/contracts'
import { Collections } from '@dfs/plugin-server/collections'
import { Hono } from 'hono'
import { z } from 'zod'
import type { DeleteItem, DeleteItemsResponse, LibraryResponse, UsesResponse } from '../shared/api.ts'
import { appCopy } from './copy/app.ts'
import type { Database } from './db.ts'
import type { Drafts } from './drafts.ts'
import type { EffectLibrary } from './effects/library.ts'
import type { Library } from './library.ts'
import { swatchColors } from './shown-cover.ts'

const NO_CACHE = { 'Cache-Control': 'no-store' }
const IDS_LIMIT = 10_000

export interface ShelfOptions {
  db: Database
  library: Library
  drafts: Pick<Drafts, 'briefs'>
  effects: EffectLibrary | null
  uses: { of: (ids: readonly string[]) => Promise<UsesResponse> }
  now?: () => number
}

export class Shelf {
  readonly #options: ShelfOptions
  readonly collections: Collections

  constructor(options: ShelfOptions) {
    const { db, library, effects, now } = options
    this.#options = options
    this.collections = new Collections({
      db,
      tables: { favorites: 'item_favorites', item: 'item_id' },
      existing: (ids) => {
        const live = new Set([
          ...library.list().map((style) => style.id as string),
          ...(effects?.list().effects ?? []).map((effect) => effect.id),
        ])
        return ids.filter((id) => live.has(id))
      },
      changed: () => library.changed(),
      ...(now ? { now } : {}),
    })
    library.onRemoved((id) => this.collections.forget(id))
    effects?.onRemoved((id) => this.collections.forget(id))
  }

  view(): LibraryResponse {
    const { library, drafts, effects } = this.#options
    const styles = library.list()
    const made = effects?.list() ?? { effects: [], drafts: [] }
    const marksOf = this.collections.marks([...styles, ...made.effects].map((item) => item.id))
    return {
      styles: styles.map((style) => ({ ...style, ...marksOf(style.id), colors: swatchColors(style.look) })),
      effects: made.effects.map((effect) => ({ ...effect, ...marksOf(effect.id) })),
      styleDrafts: drafts.briefs(),
      effectDrafts: made.drafts,
      collections: this.collections.list().map(({ id, name }) => ({ id, name })),
    }
  }

  uses() {
    const { library, uses } = this.#options
    return uses.of(library.list().map((style) => style.id))
  }

  #remove({ id, version }: DeleteItem) {
    const { library, effects } = this.#options
    if (effects?.has(id)) return { name: effects.get(id)?.state.name ?? id, result: effects.remove(id, version) }
    return { name: library.detail(id)?.name ?? id, result: library.remove(id, version) }
  }

  remove(items: readonly DeleteItem[]): DeleteItemsResponse {
    const answer: DeleteItemsResponse = { deleted: [], kept: [] }
    for (const item of items) {
      try {
        const { name, result } = this.#remove(item)
        if (result.ok) answer.deleted.push(item.id)
        else answer.kept.push({ id: item.id, name, error: result.error })
      } catch (error) {
        answer.kept.push({ id: item.id, name: item.id, error: (error as Error).message })
      }
    }
    return answer
  }
}

const Id = z.string().min(1).max(64)
const IdList = z.array(Id).max(IDS_LIMIT)
const FavoriteBody = z.object({ ids: IdList, favorite: z.boolean() })
const NameBody = z.object({ name: z.string().max(1000) })
const AssignBody = z.object({
  ids: IdList,
  add: IdList,
  remove: IdList,
  create: z.string().max(1000).nullable(),
})
const DeleteBody = z.object({
  items: z.array(z.object({ id: Id, version: z.int().positive() })).max(IDS_LIMIT),
})

async function bodyOf<T>(c: { req: { json: () => Promise<unknown> } }, schema: z.ZodType<T>) {
  const parsed = schema.safeParse(await c.req.json().catch(() => null))
  return parsed.success ? parsed.data : null
}

export function shelfRoutes(shelf: Shelf) {
  const { collections } = shelf
  const bad = () => Response.json({ ok: false, error: copyOf(appCopy).badRequest }, { status: 400, headers: NO_CACHE })
  return new Hono()
    .get('/library', (c) => c.json(shelf.view(), 200, NO_CACHE))
    .get('/library/uses', async (c) => c.json(await shelf.uses(), 200, NO_CACHE))
    .post('/library/favorite', async (c) => {
      const body = await bodyOf(c, FavoriteBody)
      if (!body) return bad()
      collections.favorite(body.ids, body.favorite)
      return c.json({ ok: true }, 200, NO_CACHE)
    })
    .post('/library/delete', async (c) => {
      const body = await bodyOf(c, DeleteBody)
      return body ? c.json(shelf.remove(body.items), 200, NO_CACHE) : bad()
    })
    .post('/collections', async (c) => {
      const body = await bodyOf(c, NameBody)
      return body ? c.json(collections.create(body.name), 200, NO_CACHE) : bad()
    })
    .post('/collections/assign', async (c) => {
      const body = await bodyOf(c, AssignBody)
      return body ? c.json(collections.assign(body), 200, NO_CACHE) : bad()
    })
    .patch('/collections/:id', async (c) => {
      const body = await bodyOf(c, NameBody)
      return body ? c.json(collections.rename(c.req.param('id'), body.name), 200, NO_CACHE) : bad()
    })
    .delete('/collections/:id', (c) => {
      collections.remove(c.req.param('id'))
      return c.json({ ok: true }, 200, NO_CACHE)
    })
}
