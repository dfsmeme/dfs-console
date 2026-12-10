import { copyOf } from '@dfs/contracts'
import type { Hono } from 'hono'
import type { ClimbNoteBody, ClimbPickBody, ClimbResponse, UpdateClimbBody } from '../../shared/climbs.ts'
import type { AppEnv } from '../app.ts'
import { climbRoutesCopy } from '../copy/climbs/routes.ts'
import { ClimbError, type Climbs } from './climbs.ts'

async function body<T>(request: { json(): Promise<unknown> }) {
  return ((await request.json().catch(() => null)) ?? {}) as T
}

export function mountClimbRoutes(app: Hono<AppEnv>, climbs: Climbs) {
  const respond = async (run: () => Promise<{ id: string }> | { id: string }): Promise<ClimbResponse> => {
    try {
      const climb = await run()
      return { ok: true, climb: await climbs.view(climb.id) }
    } catch (error) {
      if (error instanceof ClimbError) return { ok: false, error: error.message }
      return { ok: false, error: (error as Error).message }
    }
  }

  app.get('/climbs/:id', async (c) => {
    const id = c.req.param('id')
    if (!climbs.store.get(id)) return c.json({ error: copyOf(climbRoutesCopy).notFound }, 404)
    return c.json(await climbs.view(id))
  })

  app.get('/climbs/:id/scope', async (c) => {
    const climb = climbs.store.get(c.req.param('id'))
    if (!climb) return c.json({ error: copyOf(climbRoutesCopy).notFound }, 404)
    return c.json(await climbs.scope(climb.projectId, climb.target))
  })

  app.post('/climbs/:id', async (c) => {
    const update = await body<UpdateClimbBody>(c.req)
    return c.json(await respond(() => climbs.update(c.req.param('id'), update)))
  })

  app.post('/climbs/:id/start', async (c) => c.json(await respond(() => climbs.start(c.req.param('id')))))
  app.post('/climbs/:id/stop', async (c) => c.json(await respond(() => climbs.stop(c.req.param('id')))))
  app.post('/climbs/:id/resume', async (c) => c.json(await respond(() => climbs.resume(c.req.param('id')))))
  app.post('/climbs/:id/close', async (c) => c.json(await respond(() => climbs.close(c.req.param('id')))))

  app.post('/climbs/:id/rounds/:n/note', async (c) => {
    const note = await body<ClimbNoteBody>(c.req)
    return c.json(
      await respond(() => climbs.note(c.req.param('id'), Number(c.req.param('n')), String(note.text ?? ''))),
    )
  })

  app.post('/climbs/:id/pick', async (c) => {
    const pick = await body<ClimbPickBody>(c.req)
    return c.json(await respond(() => climbs.pick(c.req.param('id'), Number(pick.round))))
  })
}
