import { copyOf, STORYBOARD_PANELS_PATH, STORYBOARD_PLUGIN_ID, StoryboardPanelBriefs } from '@dfs/contracts'
import { Hono } from 'hono'
import type { PanelsResponse } from '../shared/panels.ts'
import { panelsCopy } from './copy/panels.ts'
import type { HostClient } from './host-client.ts'

export const STANDALONE_PANELS = (): string => copyOf(panelsCopy).noBoard
export const NO_PROJECT_ID = (): string => copyOf(panelsCopy).noProjectId
const TIMEOUT_MS = 4000

export type PanelsSource = () => Promise<PanelsResponse>

export function storyboardPanels(host: HostClient | null, projectId: () => Promise<string | null>): PanelsSource {
  return async () => {
    if (!host) return { ok: false, error: STANDALONE_PANELS(), retry: false }
    const id = await projectId()
    if (!id) return { ok: false, error: NO_PROJECT_ID(), retry: false }
    try {
      const body = await host.json<unknown>(id, STORYBOARD_PLUGIN_ID, STORYBOARD_PANELS_PATH, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      const parsed = StoryboardPanelBriefs.safeParse(body)
      if (!parsed.success) return { ok: false, error: copyOf(panelsCopy).badFormat, retry: true }
      return { ok: true, panels: parsed.data.panels }
    } catch (error) {
      return { ok: false, error: copyOf(panelsCopy).failed((error as Error).message), retry: true }
    }
  }
}

export function panelRoutes(source: PanelsSource) {
  return new Hono().get('/', async (c) => c.json(await source(), 200, { 'Cache-Control': 'no-store' }))
}
