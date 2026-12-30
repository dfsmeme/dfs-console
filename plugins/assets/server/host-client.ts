import { copyOf, HostThread, hostThreadPath } from '@dfs/contracts'
import { HostApi, type HostClientOptions } from '@dfs/plugin-server/host-client'
import { hostClientCopy } from './copy/host-client.ts'

export const THREAD_TIMEOUT_MS = 5000

export class HostClient extends HostApi {
  constructor(options: HostClientOptions) {
    super(options, () => copyOf(hostClientCopy).notInHost)
  }

  async thread(threadId: string) {
    const res = await this.get(hostThreadPath(threadId), { signal: AbortSignal.timeout(THREAD_TIMEOUT_MS) })
    return res.ok ? HostThread.parse(await res.json()) : null
  }
}
