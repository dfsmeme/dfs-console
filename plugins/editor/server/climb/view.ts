import { createHash } from 'node:crypto'
import {
  copyOf,
  type EngineProject,
  HOST_CLIMBS_PATH,
  type HostClimbCheckout,
  HYPERFRAMES_ENTRY,
  hostClimbCheckoutPath,
  hostClimbMediaPath,
  noEngineName,
  SANDBOX_GRANT_HEADER,
} from '@dfs/contracts'
import { Hono } from 'hono'
import type { ClimbPlayResponse, ClimbsResponse } from '../../shared/climb.ts'
import { climbViewCopy } from '../copy/climb/view.ts'
import { sandboxSlugBase } from '../frame-site.ts'
import type { HostClient } from '../host-client.ts'
import { grantOf, type SandboxPasses } from '../sandbox.ts'
import { ROOT_OUTSIDE, sameRepository } from './routes.ts'

export const VARIANT_PREFIX = '~'
export const VARIANT_LIMIT = 32
export const STANDALONE_CLIMBS = (): string => copyOf(climbViewCopy).needConsole
export const FRAMES_ONLY = (): string => copyOf(climbViewCopy).remotionStills
const NO_TARGET = noEngineName()
const NO_GRANT = (): string => copyOf(climbViewCopy).needSession
const HASH = /^[a-f0-9]{64}$/
const CLIMB_ID = /^climb_[A-Za-z0-9-]{1,80}$/
const NO_STORE = { 'Cache-Control': 'no-store' }

export interface ClimbVariant {
  root: string
  project: EngineProject
}

export interface ClimbViewOptions {
  host: Pick<HostClient, 'host'> | null
  repoDir: string
  base: string
  passes: SandboxPasses
  hosted: boolean
  target: () => EngineProject | null
}

export class ClimbViewError extends Error {
  readonly status: 400 | 403 | 404 | 409 | 502

  constructor(message: string, status: ClimbViewError['status']) {
    super(message)
    this.status = status
  }
}

async function hostJson<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => null)) as T | { error?: unknown } | null
  if (res.ok && body) return body as T
  const reason =
    body && typeof body === 'object' && 'error' in body && typeof body.error === 'string'
      ? body.error
      : copyOf(climbViewCopy).consoleBad(res.status)
  throw new ClimbViewError(reason, res.status === 404 ? 404 : res.status === 409 ? 409 : 502)
}

export function variantSlug(root: string, dir: string) {
  return `${VARIANT_PREFIX}${createHash('sha256')
    .update(JSON.stringify([root, dir]))
    .digest('hex')
    .slice(0, 24)}`
}

export class ClimbViews {
  readonly #options: ClimbViewOptions
  readonly #variants = new Map<string, ClimbVariant>()

  constructor(options: ClimbViewOptions) {
    this.#options = options
  }

  variant(slug: string): ClimbVariant | null {
    return slug.startsWith(VARIANT_PREFIX) ? (this.#variants.get(slug) ?? null) : null
  }

  #host() {
    if (!this.#options.host) throw new ClimbViewError(STANDALONE_CLIMBS(), 404)
    return this.#options.host
  }

  async list(): Promise<ClimbsResponse> {
    return hostJson<ClimbsResponse>(await this.#host().host(HOST_CLIMBS_PATH))
  }

  media(hash: string) {
    return this.#host().host(hostClimbMediaPath(hash))
  }

  async play(id: string, n: number, grant: string, given: unknown): Promise<ClimbPlayResponse> {
    const project = this.#options.target()
    if (!project) throw new ClimbViewError(NO_TARGET, 409)
    if (project.engine === 'remotion') throw new ClimbViewError(FRAMES_ONLY(), 409)
    const checkout = await hostJson<HostClimbCheckout>(
      await this.#host().host(hostClimbCheckoutPath(id, n), { method: 'POST' }),
    )
    const root = await sameRepository(checkout.root, this.#options.repoDir)
    if (!root) throw new ClimbViewError(ROOT_OUTSIDE(), 502)
    const slug = variantSlug(root, project.dir)
    this.#variants.delete(slug)
    this.#variants.set(slug, { root, project })
    for (const old of this.#variants.keys()) {
      if (this.#variants.size <= VARIANT_LIMIT) break
      this.#variants.delete(old)
    }
    const issued = this.#options.passes.issue(given, grant)
    return {
      ...issued,
      engine: project.engine,
      path: `${sandboxSlugBase(this.#options.base, grant, issued.pass, slug)}${HYPERFRAMES_ENTRY}`,
    }
  }

  grant(header: string | undefined) {
    return grantOf(this.#options.hosted, header)
  }
}

function failed(error: unknown) {
  if (error instanceof ClimbViewError) return { error: error.message, status: error.status }
  return { error: (error as Error).message, status: 502 as const }
}

export function climbViewRoutes(views: ClimbViews | null) {
  return new Hono()
    .get('/', async (c) => {
      try {
        if (!views) throw new ClimbViewError(STANDALONE_CLIMBS(), 404)
        return c.json(await views.list(), 200, NO_STORE)
      } catch (error) {
        const { error: message, status } = failed(error)
        return c.json({ error: message }, status, NO_STORE)
      }
    })
    .get('/media/:hash', async (c) => {
      const hash = c.req.param('hash')
      if (!views || !HASH.test(hash)) return c.json({ error: copyOf(climbViewCopy).noImage }, 404)
      try {
        const res = await views.media(hash)
        if (!res.ok || !res.body) return c.json({ error: copyOf(climbViewCopy).noImage }, 404)
        return new Response(res.body, {
          status: 200,
          headers: {
            'Content-Type': res.headers.get('content-type') ?? 'application/octet-stream',
            'Cache-Control': 'private, max-age=31536000, immutable',
            'X-Content-Type-Options': 'nosniff',
          },
        })
      } catch (error) {
        return c.json({ error: (error as Error).message }, 502)
      }
    })
    .post('/:id/rounds/:n/play', async (c) => {
      const id = c.req.param('id')
      const n = Number(c.req.param('n'))
      if (!views) return c.json({ error: STANDALONE_CLIMBS() }, 404)
      if (!CLIMB_ID.test(id) || !Number.isInteger(n) || n < 0)
        return c.json({ error: copyOf(climbViewCopy).noRound }, 404)
      const grant = views.grant(c.req.header(SANDBOX_GRANT_HEADER))
      if (!grant) return c.json({ error: NO_GRANT() }, 403)
      const given = (await c.req.json().catch(() => null)) as { pass?: unknown } | null
      try {
        return c.json(await views.play(id, n, grant, given?.pass), 200, NO_STORE)
      } catch (error) {
        const { error: message, status } = failed(error)
        return c.json({ error: message }, status, NO_STORE)
      }
    })
}
