import { copyOf } from '@dfs/contracts'
import { REMOTE_SCOPES, type RemoteGrantView, type RemoteScope } from '../../shared/api.ts'
import { remoteCopy } from '../copy/remote.ts'
import { RemoteError } from './files.ts'

const say = () => copyOf(remoteCopy)

export interface TaskParty {
  peerId: string
  epoch: string
  publicKey: string
  generation: number
}

export interface ProjectTask {
  assets?: string[]
  id: string
  projectId: string
  session: string
  turn: string
  initiator: TaskParty | null
  agent: TaskParty | null
}

export interface TaskAuthority {
  verify?(id: string, peerId: string | null, finalizing: boolean): Promise<void>
  markRender?(id: string): void
  renderTasks?(grant: RemoteGrantView): string[]
  resolve(id: string): ProjectTask | null
  bound(agentId: string | null, session: string): string | null
  agentAllowed(task: ProjectTask, phase: 'accept' | 'continue', finalizing: boolean): boolean
}

export interface GrantSource {
  relationship(id: string): { publicKey: string; epoch: string; granteeId: string; confirmed: boolean } | null
  grant(
    peerId: string,
    projectId: string,
  ): {
    scopes: RemoteScope[]
    generation: number
    revokedAt: number | null
    expiresAt: number
  } | null
}

export function unverifiedTask() {
  return new RemoteError('unverified-task', say().unverifiedTask)
}

export function checkTask(
  authority: TaskAuthority | undefined,
  taskId: string,
  agentId: string | null,
  request: {
    op?: string
    projectId: string
    session: string | null
    generation: number
    args: Record<string, unknown>
  },
  phase: 'accept' | 'continue',
) {
  const task = authority?.resolve(taskId)
  if (
    !authority ||
    !task ||
    !taskId ||
    task.id !== taskId ||
    task.projectId !== request.projectId ||
    !task.session ||
    task.session !== request.session ||
    authority.bound(agentId, task.session) !== taskId ||
    !task.turn ||
    task.turn !== request.args?.turn ||
    (task.agent === null
      ? agentId !== null
      : task.agent.peerId !== agentId || task.agent.generation !== request.generation) ||
    authority.agentAllowed(task, phase, request.op === 'turn.changes') !== true
  )
    throw unverifiedTask()
  return task
}

export function projectAccess(
  source: GrantSource,
  projectId: string,
  parties: Pick<ProjectTask, 'initiator' | 'agent'>,
  machine: string,
  now: number,
) {
  const allowed = (party: TaskParty | null) => {
    if (party === null) return REMOTE_SCOPES
    const peer = source.relationship(party.peerId)
    if (
      !peer?.confirmed ||
      peer.granteeId !== party.peerId ||
      !peer.epoch ||
      peer.epoch !== party.epoch ||
      !party.publicKey ||
      peer.publicKey !== party.publicKey
    )
      throw new RemoteError('no-grant', say().noGrant)
    const grant = source.grant(party.peerId, projectId)
    if (!grant) throw new RemoteError('project-not-granted', say().projectNotGranted)
    if (grant.revokedAt !== null) throw new RemoteError('revoked', say().revoked(machine))
    if (grant.expiresAt <= now) throw new RemoteError('expired', say().expired(machine))
    if (party.generation !== grant.generation) throw new RemoteError('stale-generation', say().staleGeneration)
    return grant.scopes
  }
  const first = allowed(parties.initiator)
  const second = parties.initiator === parties.agent ? first : allowed(parties.agent)
  return REMOTE_SCOPES.filter((scope) => first.includes(scope) && second.includes(scope))
}
