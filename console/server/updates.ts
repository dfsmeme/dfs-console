import { copyOf } from '@dfs/contracts'
import type { UpdateState } from '@dfs/contracts/desktop'
import type { Hono } from 'hono'
import type { UpdatesResponse } from '../shared/api.ts'
import type { AppEnv } from './app.ts'
import { updatesCopy } from './copy/updates.ts'

export interface UpdatesBridge {
  readonly update: UpdateState | null
  checkUpdate(): void
  installUpdate(): void
}

const NOT_DESKTOP = (): string => copyOf(updatesCopy).desktopOnly

export function mountUpdateRoutes(app: Hono<AppEnv>, updates: UpdatesBridge | null) {
  app.get('/updates', (c) => c.json({ state: updates?.update ?? null } satisfies UpdatesResponse))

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
    updates.installUpdate()
    return c.json({ ok: true })
  })
}
