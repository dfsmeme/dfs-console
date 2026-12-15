import { copyOf, HostThread, hostPluginPath, hostThreadPath, PLUGIN_TOKEN_HEADER } from '@dfs/contracts'
import { hostClientCopy } from './copy/host-client.ts'

export const NOT_HOSTED = (): string => copyOf(hostClientCopy).notInHost

export const THREAD_TIMEOUT_MS = 5000

export interface HostClientOptions {
  hostUrl: string | null
  token: string | null
  fetch?: typeof fetch
}

export class HostClient {
  readonly #options: HostClientOptions
  readonly #fetch: typeof fetch

  constructor(options: HostClientOptions) {
    this.#options = options
    this.#fetch = options.fetch ?? fetch
  }

  get available() {
    return Boolean(this.#options.hostUrl && this.#options.token)
  }

  async #send(path: string, init: RequestInit) {
    const { hostUrl, token } = this.#options
    if (!hostUrl || !token) throw new Error(NOT_HOSTED())
    const headers = new Headers(init.headers)
    headers.set(PLUGIN_TOKEN_HEADER, token)
    return this.#fetch(`${hostUrl}${path}`, { ...init, headers })
  }

  async thread(threadId: string) {
    const res = await this.#send(hostThreadPath(threadId), { signal: AbortSignal.timeout(THREAD_TIMEOUT_MS) })
    return res.ok ? HostThread.parse(await res.json()) : null
  }

  async post(path: string, body: unknown, signal: AbortSignal) {
    const headers = { 'content-type': 'application/json' }
    return this.#send(path, { method: 'POST', headers, body: JSON.stringify(body), signal })
  }

  async callPlugin(projectId: string | null, pluginId: string, path: string, init: RequestInit = {}) {
    return this.#send(hostPluginPath(projectId, pluginId, path), init)
  }
}
