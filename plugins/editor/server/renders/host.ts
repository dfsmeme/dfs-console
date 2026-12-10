import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { ASSET_API, ASSETS_PLUGIN_ID, copyOf, EDITOR_PLUGIN_ID, ProjectId, StoreRenderResponse } from '@dfs/contracts'
import type { RenderCompositionsResponse } from '../../shared/renders.ts'
import { renderHostCopy } from '../copy/renders/host.ts'
import { describeFailure } from '../frames/bundle-problems.ts'
import type { CompositionListing } from '../frames/grabber.ts'
import type { HostClient } from '../host-client.ts'
import type { RenderLibrary } from './manager.ts'

export const PROJECT_FILE = '.dfs/project.json'

export function projectIdReader(repoDir: string) {
  let cached: string | null | undefined
  return async () => {
    if (cached !== undefined) return cached
    const text = await readFile(path.join(repoDir, PROJECT_FILE), 'utf8').catch(() => null)
    let id: unknown = null
    try {
      id = text ? (JSON.parse(text) as { id?: unknown }).id : null
    } catch {}
    cached = ProjectId.safeParse(id).success ? (id as string) : null
    return cached
  }
}

export function hostRenderLibrary(host: HostClient): RenderLibrary {
  return {
    store: async (request) => {
      const res = await host.call(null, ASSETS_PLUGIN_ID, ASSET_API.renders, {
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
      const res = await host.call(id, EDITOR_PLUGIN_ID, 'api/health').catch(() => null)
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
