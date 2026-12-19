import { CitationSource, copyOf, ITEM_QUERY_LIMIT } from '@dfs/contracts'
import type { Hono } from 'hono'
import { z } from 'zod'
import { REMOTE_PROJECT_PREFIX } from '../../shared/api.ts'
import {
  type BookmarksResponse,
  type CiteItemResponse,
  ITEMS_PAGE,
  type ProjectItemsResponse,
  type SetBookmarkResponse,
} from '../../shared/items.ts'
import type { AppEnv } from '../app.ts'
import { itemsCopy } from '../copy/items.ts'
import type { ProjectItems } from './project-items.ts'

const BookmarkBody = z.object({ source: CitationSource, on: z.boolean() })
const CiteBody = z.object({ source: CitationSource })

export function mountItemsRoutes(app: Hono<AppEnv>, items: ProjectItems) {
  const bad = () => ({ error: copyOf(itemsCopy).badRequest })
  const remote = (id: string) => id.startsWith(REMOTE_PROJECT_PREFIX)

  app.get('/projects/:id/items', async (c) => {
    if (remote(c.req.param('id')))
      return c.json({ kinds: [], items: [], starting: [], failed: [] } satisfies ProjectItemsResponse)
    const limit = Number(c.req.query('limit') ?? ITEMS_PAGE)
    const found = await items.find(c.req.param('id'), {
      query: (c.req.query('q') ?? '').trim().slice(0, ITEM_QUERY_LIMIT),
      kind: c.req.query('kind') || null,
      window: c.req.query('window') || null,
      limit: Number.isInteger(limit) ? Math.min(Math.max(limit, 0), ITEMS_PAGE) : ITEMS_PAGE,
    })
    return c.json(found satisfies ProjectItemsResponse)
  })

  app.post('/projects/:id/items/cite', async (c) => {
    const body = CiteBody.safeParse(await c.req.json().catch(() => null))
    if (!body.success || remote(c.req.param('id'))) return c.json(bad(), 400)
    return c.json((await items.cite(c.req.param('id'), body.data.source)) satisfies CiteItemResponse)
  })

  app.get('/projects/:id/bookmarks', async (c) =>
    c.json({
      bookmarks: remote(c.req.param('id')) ? [] : await items.list(c.req.param('id')),
    } satisfies BookmarksResponse),
  )

  app.put('/projects/:id/bookmarks', async (c) => {
    const body = BookmarkBody.safeParse(await c.req.json().catch(() => null))
    if (!body.success || remote(c.req.param('id'))) return c.json(bad(), 400)
    return c.json((await items.set(c.req.param('id'), body.data.source, body.data.on)) satisfies SetBookmarkResponse)
  })
}
