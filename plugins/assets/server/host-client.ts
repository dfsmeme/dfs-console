import { copyOf, hostPluginPath, PLUGIN_TOKEN_HEADER } from '@dfs/contracts'
import { hostClientCopy } from './copy/host-client.ts'

export const NOT_HOSTED = (): string => copyOf(hostClientCopy).notInHost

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

  async callPlugin(projectId: string | null, pluginId: string, path: string, init: RequestInit = {}) {
    const { hostUrl, token } = this.#options
    if (!hostUrl || !token) throw new Error(NOT_HOSTED())
    const headers = new Headers(init.headers)
    headers.set(PLUGIN_TOKEN_HEADER, token)
    return this.#fetch(`${hostUrl}${hostPluginPath(projectId, pluginId, path)}`, { ...init, headers })
  }
}
