import {
  copyOf,
  HOST_CREATED_PATH,
  HOST_TRANSFERS_PATH,
  HostGeneratedImage,
  HostThread,
  HostTransferReply,
  hostGeneratedImagePath,
  hostThreadPath,
  type ViewLinkTarget,
} from '@dfs/contracts'
import { HostApi } from '@dfs/plugin-server/host-client'
import { hostClientCopy } from './copy/host-client.ts'

const THREAD_TIMEOUT_MS = 10_000

export const STANDALONE_LIBRARY = (): string => copyOf(hostClientCopy).noAssets

export class HostClient extends HostApi {
  override projects(timeoutMs = THREAD_TIMEOUT_MS) {
    return super.projects(timeoutMs)
  }

  async declareCreated(targets: readonly ViewLinkTarget[]) {
    const res = await this.post(HOST_CREATED_PATH, { targets })
    if (!res.ok) throw new Error(copyOf(hostClientCopy).consoleBad(res.status))
  }

  async reportTransfer(report: unknown): Promise<HostTransferReply | null> {
    const res = await this.post(HOST_TRANSFERS_PATH, report, AbortSignal.timeout(THREAD_TIMEOUT_MS))
    if (!res.ok) {
      await res.body?.cancel()
      return null
    }
    const parsed = HostTransferReply.safeParse(await res.json().catch(() => null))
    return parsed.success ? parsed.data : null
  }

  async thread(threadId: string): Promise<HostThread> {
    const res = await this.get(hostThreadPath(threadId), { signal: AbortSignal.timeout(THREAD_TIMEOUT_MS) })
    const body = (await res.json().catch(() => null)) as { error?: unknown } | null
    if (!res.ok)
      throw new Error(typeof body?.error === 'string' ? body.error : copyOf(hostClientCopy).consoleBad(res.status))
    return HostThread.parse(body)
  }

  async generatedImage(threadId: string, hash: string) {
    const res = await this.get(hostGeneratedImagePath(threadId, hash), {
      signal: AbortSignal.timeout(THREAD_TIMEOUT_MS),
    })
    if (!res.ok) {
      await res.body?.cancel()
      return false
    }
    return HostGeneratedImage.parse(await res.json()).generated
  }

  async json<T>(projectId: string | null, pluginId: string, path: string, init: RequestInit = {}): Promise<T> {
    const res = await this.callPlugin(projectId, pluginId, path, init)
    const body = (await res.json().catch(() => null)) as T | { error?: string } | null
    if (!res.ok) {
      const reason =
        body && typeof body === 'object' && 'error' in body && body.error
          ? body.error
          : copyOf(hostClientCopy).badStatus(res.status)
      throw new Error(reason)
    }
    return body as T
  }
}
