import { copyOf, type RemoteRendersReply, type RemoteRendersRequest } from '@dfs/contracts'
import { pluginIssueText, remotePluginsCopy } from '../../shared/copy/remote-plugins.ts'
import { remoteCopy } from '../copy/remote.ts'
import { parseRemoteProjectId } from './bridge.ts'
import type { RemoteGrantee } from './grantee.ts'

const say = () => copyOf(remoteCopy)
const PAGE_SESSION = 'page'
const ONCE_RETRY = { start: { attempts: 5, waitMs: 15_000 }, cancel: { attempts: 2, waitMs: 5_000 } }

type Grantee = Pick<RemoteGrantee, 'projects' | 'call' | 'callOnce'>

export class RemoteRendersPage {
  readonly #grantee: Grantee

  constructor(grantee: Grantee) {
    this.#grantee = grantee
  }

  #project(id: string) {
    const key = parseRemoteProjectId(id)
    if (!key) return null
    return (
      this.#grantee
        .projects()
        .find((project) => project.peerId === key.peerId && project.projectId === key.projectId) ?? null
    )
  }

  machineOf(id: string) {
    const project = this.#project(id)
    if (
      !project?.scopes.includes('render') ||
      project.limited ||
      project.pluginIssues?.some((item) => item.plugin === 'editor')
    )
      return null
    if (project.status !== 'online' && project.status !== 'offline') return null
    return project.peerName
  }

  async call(id: string, input: RemoteRendersRequest): Promise<RemoteRendersReply> {
    const project = this.#project(id)
    const issue = project?.pluginIssues?.find((item) => item.plugin === 'editor')
    if (issue && project?.scopes.includes('render'))
      return { ok: false, code: 'plugin-version', error: pluginIssueText(copyOf(remotePluginsCopy), [issue], true) }
    if (!project || this.machineOf(id) === null) return { ok: false, code: 'no-render', error: say().rendersOff }
    const args: Record<string, unknown> = { action: input.action }
    if (input.request !== undefined) args.request = input.request
    if (input.id !== undefined) args.id = input.id
    if (input.engine !== undefined) args.engine = input.engine
    if (input.dir !== undefined) args.dir = input.dir
    const { peerId, projectId } = project
    try {
      const value =
        input.action === 'start' || input.action === 'cancel'
          ? await this.#grantee.callOnce(
              peerId,
              projectId,
              'renders.page',
              args,
              PAGE_SESSION,
              ONCE_RETRY[input.action],
            )
          : await this.#grantee.call(peerId, projectId, 'renders.page', args, PAGE_SESSION)
      return { ok: true, value }
    } catch (error) {
      const code = typeof (error as { code?: unknown }).code === 'string' ? (error as { code: string }).code : 'failed'
      if (input.action === 'cancel' && (code === 'offline' || code === 'timeout'))
        return { ok: false, code, error: say().stopUnconfirmed(project.peerName) }
      return { ok: false, code, error: (error as Error).message }
    }
  }
}
