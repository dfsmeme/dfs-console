import { copyOf } from '@dfs/contracts'
import { Hono } from 'hono'
import { z } from 'zod'
import type { EditResponse, EditSaveResponse, RoughCutResponse } from '../../shared/api.ts'
import { editCopy } from '../copy/edit.ts'
import { EditProblem, type EditService } from './service.ts'

const NO_STORE = { 'Cache-Control': 'no-store' }
const Save = z.object({
  revision: z.string().min(1),
  doc: z.unknown(),
  duration: z.number().positive().nullable().optional(),
})
const Rough = z.object({ captions: z.boolean() })

function reason(error: unknown) {
  if (error instanceof EditProblem) return error.message
  throw error
}

export function editRoutes(get: (slug: string) => EditService | null) {
  const serviceOf = (slug: string | undefined) => get(slug ?? '')
  const none = () => ({ ok: false as const, error: copyOf(editCopy).onlyWeb })
  return new Hono()
    .get('/', async (c) => {
      const service = serviceOf(c.req.param('slug' as never))
      if (!service) return c.json(none() satisfies EditResponse, 200, NO_STORE)
      const body: EditResponse = await service.read().then(
        ({ doc, revision, video }) => ({ ok: true, doc, revision, video }),
        (error) => ({ ok: false, error: reason(error) }),
      )
      return c.json(body, 200, NO_STORE)
    })
    .put('/', async (c) => {
      const service = serviceOf(c.req.param('slug' as never))
      const request = Save.safeParse(await c.req.json().catch(() => null))
      if (!service || !request.success)
        return c.json({ error: service ? copyOf(editCopy).badRequest : none().error }, 400)
      const { revision, doc, duration } = request.data
      const body: EditSaveResponse = await service
        .save({ revision, doc, duration: duration ?? null })
        .catch((error) => ({ ok: false as const, conflict: false, error: reason(error) }))
      return c.json(body, 200, NO_STORE)
    })
    .post('/rough', async (c) => {
      const service = serviceOf(c.req.param('slug' as never))
      const request = Rough.safeParse(await c.req.json().catch(() => null))
      if (!service || !request.success)
        return c.json({ error: service ? copyOf(editCopy).badRequest : none().error }, 400)
      const body: RoughCutResponse = await service.start(request.data.captions).then(
        ({ saved, cut }) => ({ ...saved, notes: cut.notes }),
        (error) => ({ ok: false, conflict: false, error: reason(error), notes: [] }),
      )
      return c.json(body, 200, NO_STORE)
    })
}
