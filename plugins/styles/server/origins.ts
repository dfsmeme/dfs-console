import {
  copyOf,
  HOST_PROJECTS_PATH,
  HostProjects,
  HostThread,
  hostThreadPath,
  SHOTLIST_PLUGIN_ID,
  SHOTLIST_SNAPSHOTS_PATH,
  ShotListSnapshotResponse,
} from '@dfs/contracts'
import type { CurationThreadState } from '../shared/api.ts'
import { originsCopy } from './copy/origins.ts'
import type { HostClient } from './host-client.ts'
import { projectName } from './uses.ts'

export const ORIGIN_TIMEOUT_MS = 5000
export const SNAPSHOT_TIMEOUT_MS = 60_000

export type SnapshotResult =
  | { ok: true; bytes: Buffer; mimeType: 'image/jpeg' | 'image/png' | 'image/webp' }
  | { ok: false; error: string }

export interface Origins {
  threadTitle(threadId: string): Promise<string | null>
  projectName(projectId: string): Promise<string | null>
  snapshot(projectId: string, shot: string, version: number | null): Promise<SnapshotResult>
}

export class HostOrigins implements Origins {
  readonly #host: Pick<HostClient, 'get' | 'callPlugin'>

  constructor(host: Pick<HostClient, 'get' | 'callPlugin'>) {
    this.#host = host
  }

  async threadTitle(threadId: string) {
    try {
      const res = await this.#host.get(hostThreadPath(threadId), { signal: AbortSignal.timeout(ORIGIN_TIMEOUT_MS) })
      if (!res.ok) return null
      const parsed = HostThread.safeParse(await res.json())
      return parsed.success ? parsed.data.title || null : null
    } catch {
      return null
    }
  }

  async threadState(threadId: string): Promise<CurationThreadState | null> {
    try {
      const res = await this.#host.get(hostThreadPath(threadId), { signal: AbortSignal.timeout(ORIGIN_TIMEOUT_MS) })
      if (res.status === 404) return 'gone'
      if (!res.ok) return null
      const parsed = HostThread.safeParse(await res.json())
      if (!parsed.success) return null
      return parsed.data.state === 'idle' ? 'stopped' : 'working'
    } catch {
      return null
    }
  }

  async projectName(projectId: string) {
    try {
      const res = await this.#host.get(HOST_PROJECTS_PATH, { signal: AbortSignal.timeout(ORIGIN_TIMEOUT_MS) })
      if (!res.ok) return null
      const project = HostProjects.parse(await res.json()).projects.find((item) => item.id === projectId)
      return project ? projectName(project).name : null
    } catch {
      return null
    }
  }

  async snapshot(projectId: string, shot: string, version: number | null): Promise<SnapshotResult> {
    try {
      const res = await this.#host.callPlugin(projectId, SHOTLIST_PLUGIN_ID, SHOTLIST_SNAPSHOTS_PATH, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ shot, version }),
        signal: AbortSignal.timeout(SNAPSHOT_TIMEOUT_MS),
      })
      const parsed = ShotListSnapshotResponse.safeParse(await res.json().catch(() => null))
      if (!parsed.success) return { ok: false, error: copyOf(originsCopy).noKeyframe(res.status) }
      if (!parsed.data.ok) return { ok: false, error: parsed.data.error }
      return { ok: true, bytes: Buffer.from(parsed.data.data, 'base64'), mimeType: parsed.data.mimeType }
    } catch (error) {
      return { ok: false, error: copyOf(originsCopy).keyframeFailed((error as Error).message) }
    }
  }
}
