import {
  copyOf,
  type RemoteMachineReply,
  type RemoteReadReply,
  type RemoteReadRequest,
  remoteMachineLabel,
} from '@dfs/contracts'
import { remoteCopy } from '../copy/remote.ts'
import type { RemoteGrantee } from './grantee.ts'

const say = () => copyOf(remoteCopy)

export class MachinesRead {
  readonly #grantee: Pick<RemoteGrantee, 'projects' | 'callMachine'> & Partial<Pick<RemoteGrantee, 'readScope'>>

  constructor(grantee: Pick<RemoteGrantee, 'projects' | 'callMachine'> & Partial<Pick<RemoteGrantee, 'readScope'>>) {
    this.#grantee = grantee
  }

  machines() {
    const found = new Map<string, { name: string; fingerprint: string; online: boolean }>()
    for (const project of this.#grantee.projects()) {
      if (!project.scopes.includes('read')) continue
      if (project.status !== 'online' && project.status !== 'offline') continue
      const known = found.get(project.peerId)
      found.set(project.peerId, {
        name: project.peerName,
        fingerprint: project.fingerprint,
        online: (known?.online ?? false) || project.status === 'online',
      })
    }
    const listed = [...found].map(([machine, value]) => ({ machine, ...value }))
    return listed.map((entry) => ({
      ...entry,
      sameName: listed.some((other) => other.machine !== entry.machine && other.name === entry.name),
    }))
  }

  async read(pluginId: string, input: RemoteReadRequest): Promise<RemoteReadReply> {
    const chosen = this.machines().filter((machine) => input.machine === null || machine.machine === input.machine)
    const machines = await Promise.all(
      chosen.map(async ({ machine, name, fingerprint, sameName, online }): Promise<RemoteMachineReply> => {
        const shown = { machine, name, fingerprint, sameName }
        const scope = () => (this.#grantee.readScope ? { scope: this.#grantee.readScope(machine) } : {})
        const label = remoteMachineLabel(shown)
        if (!online) return { ...shown, ...scope(), online, ok: false, error: say().offline(label) }
        try {
          const result = await this.#grantee.callMachine(machine, 'plugin.remoteRead', {
            plugin: pluginId,
            request: input.request,
          })
          return { ...shown, ...scope(), online, ok: true, result, error: null }
        } catch (error) {
          const code = (error as { code?: unknown }).code
          return {
            ...shown,
            ...scope(),
            online: code !== 'offline' && code !== 'timeout',
            ok: false,
            error: (error as Error).message,
          }
        }
      }),
    )
    return { machines }
  }
}
