import { copyOf } from '@dfs/contracts'
import type { Env, Hono } from 'hono'
import { z } from 'zod'
import type { CodexAuthActionResponse } from '../shared/api.ts'
import type { CodexAuth } from './agents/codex-auth.ts'
import { codexAuthRoutesCopy } from './copy/codex-auth-routes.ts'

export interface CodexAuthRoutesDeps {
  auth: Pick<
    CodexAuth,
    | 'start'
    | 'paste'
    | 'authorizationUrl'
    | 'cancel'
    | 'logout'
    | 'remove'
    | 'setApiKey'
    | 'clearApiKey'
    | 'setMethod'
    | 'dismissError'
  >
  disconnect: () => void
}

const StartBody = z.object({ clientId: z.string().min(1).max(200).optional() })
const PasteBody = z.object({ url: z.string().min(1).max(8000) })
const ApiKeyBody = z.object({ apiKey: z.string().min(1).max(1000) })
const MethodBody = z.object({ method: z.enum(['chatgpt', 'apiKey']) })

async function body(c: { req: { json: () => Promise<unknown> } }) {
  return c.req.json().catch(() => null)
}

function failed(error: unknown): CodexAuthActionResponse {
  return { ok: false, error: (error as Error).message }
}

export function codexAuthRoutes<E extends Env>(app: Hono<E>, { auth, disconnect }: CodexAuthRoutesDeps) {
  app.post('/providers/codex/login', async (c) => {
    const parsed = StartBody.safeParse((await body(c)) ?? {})
    if (!parsed.success) return c.json({ error: copyOf(codexAuthRoutesCopy).badParams }, 400)
    try {
      const { flowId } = await auth.start(parsed.data)
      const url = auth.authorizationUrl(flowId)
      if (!url) throw new Error(copyOf(codexAuthRoutesCopy).loginOver)
      return c.json({ ok: true, flowId, url } satisfies CodexAuthActionResponse)
    } catch (error) {
      return c.json(failed(error))
    }
  })

  app.post('/providers/codex/login/paste', async (c) => {
    const parsed = PasteBody.safeParse(await body(c))
    if (!parsed.success) return c.json(failed(new Error(copyOf(codexAuthRoutesCopy).needCallback)))
    try {
      await auth.paste(parsed.data.url)
    } catch (error) {
      return c.json(failed(error))
    }
    return c.json({ ok: true } satisfies CodexAuthActionResponse)
  })

  app.post('/providers/codex/login/cancel', (c) => {
    auth.cancel()
    return c.json({ ok: true } satisfies CodexAuthActionResponse)
  })

  app.post('/providers/codex/login/dismiss', (c) => {
    auth.dismissError()
    return c.json({ ok: true } satisfies CodexAuthActionResponse)
  })

  app.post('/providers/codex/logout', async (c) => {
    disconnect()
    const warning = await auth.logout()
    return c.json({ ok: true, warning } satisfies CodexAuthActionResponse)
  })

  app.post('/providers/codex/accounts/:clientId/delete', async (c) => {
    const warning = await auth.remove(c.req.param('clientId'))
    disconnect()
    return c.json({ ok: true, warning } satisfies CodexAuthActionResponse)
  })

  app.post('/providers/codex/api-key', async (c) => {
    const parsed = ApiKeyBody.safeParse(await body(c))
    if (!parsed.success) return c.json(failed(new Error(copyOf(codexAuthRoutesCopy).needKey)))
    try {
      auth.setApiKey(parsed.data.apiKey)
    } catch (error) {
      return c.json(failed(error))
    }
    disconnect()
    return c.json({ ok: true } satisfies CodexAuthActionResponse)
  })

  app.post('/providers/codex/api-key/delete', (c) => {
    auth.clearApiKey()
    disconnect()
    return c.json({ ok: true } satisfies CodexAuthActionResponse)
  })

  app.post('/providers/codex/method', async (c) => {
    const parsed = MethodBody.safeParse(await body(c))
    if (!parsed.success) return c.json({ error: copyOf(codexAuthRoutesCopy).badParams }, 400)
    try {
      auth.setMethod(parsed.data.method)
    } catch (error) {
      return c.json(failed(error))
    }
    disconnect()
    return c.json({ ok: true } satisfies CodexAuthActionResponse)
  })
}
