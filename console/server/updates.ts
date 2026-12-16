import { copyOf } from '@dfs/contracts'
import { isMaintenanceHour, UPDATE_MODES, type UpdateMode, type UpdateState } from '@dfs/contracts/desktop'
import type { Hono } from 'hono'
import type { UpdatesResponse } from '../shared/api.ts'
import type { AppEnv } from './app.ts'
import { updatesCopy } from './copy/updates.ts'

export interface UpdatesBridge {
  readonly update: UpdateState | null
  readonly problem?: string | null
  checkUpdate(): void
  installUpdate(): void
  setUpdateMode(mode: UpdateMode): void
  setMaintenance(patch: { enabled?: boolean; startHour?: number }): void
}

const NOT_DESKTOP = (): string => copyOf(updatesCopy).desktopOnly

export function mountUpdateRoutes(app: Hono<AppEnv>, updates: UpdatesBridge | null) {
  app.get('/updates', (c) =>
    c.json({
      state: updates?.update ?? null,
      ...(c.env?.onHost === true ? { onHost: true } : {}),
      ...(updates?.problem ? { problem: updates.problem } : {}),
    } satisfies UpdatesResponse),
  )

  app.post('/updates/check', (c) => {
    if (!updates?.update) return c.json({ error: NOT_DESKTOP() }, 404)
    updates.checkUpdate()
    return c.json({ ok: true })
  })

  app.post('/updates/install', (c) => {
    const state = updates?.update
    if (!updates || !state) return c.json({ error: NOT_DESKTOP() }, 404)
    if (state.install !== 'restart') return c.json({ error: copyOf(updatesCopy).manualOnly }, 409)
    if (state.status !== 'ready') return c.json({ error: copyOf(updatesCopy).notReady }, 409)
    try {
      updates.installUpdate()
    } catch (error) {
      return c.json({ error: (error as Error).message }, 409)
    }
    return c.json({ ok: true })
  })

  app.post('/updates/mode', async (c) => {
    const state = updates?.update
    if (!updates || !state) return c.json({ error: NOT_DESKTOP() }, 404)
    if (state.mode === null) return c.json({ error: copyOf(updatesCopy).manualOnly }, 409)
    const body = (await c.req.json().catch(() => null)) as { mode?: unknown } | null
    if (!UPDATE_MODES.includes(body?.mode as UpdateMode)) return c.json({ error: copyOf(updatesCopy).badMode }, 400)
    updates.setUpdateMode(body?.mode as UpdateMode)
    return c.json({ ok: true })
  })

  app.post('/updates/maintenance', async (c) => {
    const state = updates?.update
    if (!updates || !state) return c.json({ error: NOT_DESKTOP() }, 404)
    if (!state.maintenance) return c.json({ error: copyOf(updatesCopy).noMaintenance }, 409)
    if (state.channel && c.env?.onHost !== true) return c.json({ error: copyOf(updatesCopy).hostOnly }, 403)
    const body = (await c.req.json().catch(() => null)) as { enabled?: unknown; startHour?: unknown } | null
    const patch: { enabled?: boolean; startHour?: number } = {}
    if (typeof body?.enabled === 'boolean') patch.enabled = body.enabled
    if (body?.startHour !== undefined) {
      if (!isMaintenanceHour(body.startHour)) return c.json({ error: copyOf(updatesCopy).badMaintenance }, 400)
      patch.startHour = body.startHour
    }
    if (patch.enabled === undefined && patch.startHour === undefined)
      return c.json({ error: copyOf(updatesCopy).badMaintenance }, 400)
    if (patch.enabled && !state.channel && state.mode !== 'auto')
      return c.json({ error: copyOf(updatesCopy).maintenanceNeedsAuto }, 409)
    updates.setMaintenance(patch)
    return c.json({ ok: true })
  })
}
