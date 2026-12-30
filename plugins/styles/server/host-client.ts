import { copyOf } from '@dfs/contracts'
import { HostApi, type HostClientOptions } from '@dfs/plugin-server/host-client'
import { hostClientCopy } from './copy/host-client.ts'

export class HostClient extends HostApi {
  constructor(options: HostClientOptions) {
    super(options, () => copyOf(hostClientCopy).notInHost)
  }
}
