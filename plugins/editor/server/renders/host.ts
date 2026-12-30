import {
  ASSET_API,
  ASSETS_PLUGIN_ID,
  AssetId,
  copyOf,
  EDITOR_PLUGIN_ID,
  RenderOrigin,
  StoreRenderResponse,
} from '@dfs/contracts'
import { projectIdFrom } from '@dfs/plugin-server/project-files'
import type { RenderCompositionsResponse } from '../../shared/renders.ts'
import { renderHostCopy } from '../copy/renders/host.ts'
import { describeFailure } from '../frames/bundle-problems.ts'
import type { CompositionListing } from '../frames/grabber.ts'
import type { HostClient } from '../host-client.ts'
import type { RenderLibrary } from './manager.ts'

export function orderedRenderRefresh<T>(read: () => Promise<T>, apply: (reply: T) => void) {
  let requested = 0
  let applied = 0
  return async () => {
    const sequence = ++requested
    const reply = await read()
    if (sequence < applied) return
    applied = sequence
    apply(reply)
  }
}

export function projectIdReader(repoDir: string) {
  const id = projectIdFrom('/', repoDir)
  return async () => (projectIdFrom('/', repoDir) === id ? id : null)
}

export function hostRenderLibrary(host: HostClient): RenderLibrary {
  return {
    origins: async (id, signal) => {
      const reply = await host.json<{ asset?: { id: string; renders: unknown } }>(
        null,
        ASSETS_PLUGIN_ID,
        ASSET_API.asset(AssetId.parse(id)),
        { signal },
      )
      return reply?.asset?.id === id ? RenderOrigin.array().parse(reply.asset.renders) : []
    },
    store: async (request) => {
      const res = await host.callPlugin(null, ASSETS_PLUGIN_ID, ASSET_API.renders, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(request),
      })
      const parsed = StoreRenderResponse.safeParse(await res.json().catch(() => null))
      if (parsed.success) return parsed.data
      return { ok: false, reason: 'failed', error: copyOf(renderHostCopy).assetsBad(res.status) }
    },
  }
}

export function selfKeepAlive(host: HostClient, projectId: () => Promise<string | null>) {
  return () => {
    void (async () => {
      const id = await projectId()
      if (!id) return
      const res = await host.callPlugin(id, EDITOR_PLUGIN_ID, 'api/health').catch(() => null)
      await res?.body?.cancel().catch(() => {})
    })()
  }
}

export function renderCompositions(listing: CompositionListing): RenderCompositionsResponse {
  if (!listing.ok) return { ok: false, error: describeFailure(listing.failure), compositions: [] }
  return {
    ok: true,
    compositions: listing.compositions.map(({ id, width, height, fps, durationInFrames }) => ({
      id,
      width,
      height,
      fps,
      durationInFrames,
    })),
  }
}
