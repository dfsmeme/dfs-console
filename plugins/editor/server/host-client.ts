import {
  copyOf,
  HOST_CREATED_PATH,
  HOST_PROJECTS_PATH,
  HOST_TRANSFERS_PATH,
  HostGeneratedImage,
  HostProjects,
  HostThread,
  HostTransferReply,
  hostGeneratedImagePath,
  hostPluginPath,
  hostThreadPath,
  PLUGIN_TOKEN_HEADER,
  type ViewLinkTarget,
} from '@dfs/contracts'
import { hostClientCopy } from './copy/host-client.ts'

const THREAD_TIMEOUT_MS = 10_000

export const STANDALONE_LIBRARY = (): string => copyOf(hostClientCopy).noAssets

export interface HostClientOptions {
  hostUrl: string
  token: string
  fetch?: typeof fetch
}

export class HostClient {
  readonly #options: HostClientOptions
  readonly #fetch: typeof fetch

  constructor(options: HostClientOptions) {
    this.#options = { ...options, hostUrl: options.hostUrl.replace(/\/+$/, '') }
    this.#fetch = options.fetch ?? fetch
  }

  call(projectId: string | null, pluginId: string, path: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers)
    headers.set(PLUGIN_TOKEN_HEADER, this.#options.token)
    return this.#fetch(`${this.#options.hostUrl}${hostPluginPath(projectId, pluginId, path)}`, { ...init, headers })
  }

  host(path: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers)
    headers.set(PLUGIN_TOKEN_HEADER, this.#options.token)
    return this.#fetch(`${this.#options.hostUrl}${path}`, { ...init, headers })
  }

  async projects() {
    const res = await this.host(HOST_PROJECTS_PATH, { signal: AbortSignal.timeout(THREAD_TIMEOUT_MS) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return HostProjects.parse(await res.json()).projects
  }

  async declareCreated(targets: readonly ViewLinkTarget[]) {
    const headers = new Headers({ 'content-type': 'application/json' })
    headers.set(PLUGIN_TOKEN_HEADER, this.#options.token)
    const res = await this.#fetch(`${this.#options.hostUrl}${HOST_CREATED_PATH}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ targets }),
    })
    if (!res.ok) throw new Error(copyOf(hostClientCopy).consoleBad(res.status))
  }

  async reportTransfer(report: unknown): Promise<HostTransferReply | null> {
    const res = await this.host(HOST_TRANSFERS_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(report),
      signal: AbortSignal.timeout(THREAD_TIMEOUT_MS),
    })
    if (!res.ok) {
      await res.body?.cancel()
      return null
    }
    const parsed = HostTransferReply.safeParse(await res.json().catch(() => null))
    return parsed.success ? parsed.data : null
  }

  async thread(threadId: string): Promise<HostThread> {
    const res = await this.host(hostThreadPath(threadId), { signal: AbortSignal.timeout(THREAD_TIMEOUT_MS) })
    const body = (await res.json().catch(() => null)) as { error?: unknown } | null
    if (!res.ok)
      throw new Error(typeof body?.error === 'string' ? body.error : copyOf(hostClientCopy).consoleBad(res.status))
    return HostThread.parse(body)
  }

  async generatedImage(threadId: string, hash: string) {
    const res = await this.host(hostGeneratedImagePath(threadId, hash), {
      signal: AbortSignal.timeout(THREAD_TIMEOUT_MS),
    })
    if (!res.ok) {
      await res.body?.cancel()
      return false
    }
    return HostGeneratedImage.parse(await res.json()).generated
  }

  async json<T>(projectId: string | null, pluginId: string, path: string, init: RequestInit = {}): Promise<T> {
    const res = await this.call(projectId, pluginId, path, init)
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
