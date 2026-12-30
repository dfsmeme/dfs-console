import { copyOf, EFFECTS_API, EffectId, EffectList, STYLES_PLUGIN_ID } from '@dfs/contracts'
import { Hono } from 'hono'
import { effectsCopy } from './copy/effects.ts'
import type { HostClient } from './host-client.ts'

const TIMEOUT_MS = 4000

export async function listEffects(host: HostClient | null) {
  if (!host) return { ok: false, error: copyOf(effectsCopy).noStyles, effects: [] }
  try {
    const body = await host.json<unknown>(null, STYLES_PLUGIN_ID, EFFECTS_API.list, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    const parsed = EffectList.safeParse(body)
    if (!parsed.success) return { ok: false, error: copyOf(effectsCopy).badFormat, effects: [] }
    return { ok: true, error: null, effects: parsed.data.effects }
  } catch (error) {
    return { ok: false, error: copyOf(effectsCopy).failed((error as Error).message), effects: [] }
  }
}

export async function effectCover(host: HostClient | null, id: string): Promise<Response> {
  if (!host || !EffectId.safeParse(id).success) return new Response(null, { status: 204 })
  try {
    const res = await host.callPlugin(null, STYLES_PLUGIN_ID, EFFECTS_API.cover(id), {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (res.status !== 200 || !res.body) return new Response(null, { status: 204 })
    const headers = new Headers({
      'Cache-Control': 'private, max-age=300',
      'Content-Security-Policy': 'sandbox',
      'X-Content-Type-Options': 'nosniff',
    })
    const type = res.headers.get('content-type')
    if (type) headers.set('content-type', type)
    return new Response(res.body, { status: 200, headers })
  } catch {
    return new Response(null, { status: 204 })
  }
}

export function effectRoutes(host: HostClient | null) {
  return new Hono()
    .get('/', async (c) => c.json(await listEffects(host), 200, { 'Cache-Control': 'no-store' }))
    .get('/:id/cover', (c) => effectCover(host, c.req.param('id')))
}
