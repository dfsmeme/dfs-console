import { type AgentSelection, type ProjectSummary, type RemoteView, remoteProjectId } from '../../../../shared/api'

interface ProjectGrant {
  fingerprint?: string
  generation: number
  expiresAt: number
  edit: boolean
}

export interface Inspection {
  choice: AgentSelection
  grant: ProjectGrant | null
  stale?: boolean
}

export function projectGrant(view: RemoteView, choice: AgentSelection, project: ProjectSummary): ProjectGrant | null {
  const remote = project.remote
  if (project.problem || project.id !== choice.project) return null
  if (remote) {
    const row = view.projects.find((p) => remoteProjectId(p.peerId, p.projectId) === project.id)
    if (
      row?.status !== 'online' ||
      remote.status !== 'online' ||
      row.limited ||
      row.fingerprint !== remote.fingerprint ||
      ('generation' in remote && remote.generation !== row.generation) ||
      !remote.scopes.includes('read')
    )
      return null
    return readable(row, remote.scopes.includes('edit'))
  }
  const agent = view.grantors.find((peer) => peer.id === choice.agent && peer.confirmed && peer.online)
  const peer = view.grantor?.peers.find(
    (peer) => peer.fingerprint === agent?.fingerprint && peer.confirmed && peer.online,
  )
  const row = view.grantor?.grants.find((g) => g.peerId === peer?.id && g.projectId === project.id)
  return row && row.revokedAt === null ? readable(row, true) : null
}

export function localAgentGrant(view: RemoteView, choice: AgentSelection, project: ProjectSummary) {
  const fingerprint = project.remote?.fingerprint
  if (!fingerprint) return null
  const row = view.projects.find((item) => remoteProjectId(item.peerId, item.projectId) === choice.project)
  const peer = view.grantors.find((item) => item.id === row?.peerId)
  if (!peer?.confirmed || !peer.online || peer.fingerprint !== fingerprint) return null
  const grant = projectGrant(view, choice, project)
  return grant ? { ...grant, fingerprint } : null
}

function readable(
  row: { generation: number; expiresAt: number; scopes: string[] },
  edit: boolean,
): ProjectGrant | null {
  const { generation, expiresAt, scopes } = row
  if (!Number.isSafeInteger(generation) || generation <= 0 || !(expiresAt > Date.now()) || !scopes.includes('read'))
    return null
  return { generation, expiresAt, edit: edit && scopes.includes('edit') }
}

export function alignInspection(request: Inspection, choice: AgentSelection, grant: ProjectGrant | null): Inspection {
  if (request.choice !== choice) return { choice, grant }
  if (
    request.stale ||
    (request.grant?.fingerprint === grant?.fingerprint &&
      request.grant?.generation === grant?.generation &&
      request.grant?.expiresAt === grant?.expiresAt &&
      request.grant?.edit === grant?.edit)
  )
    return request
  return { choice, grant: null, stale: true }
}

export function currentInspection(request: Inspection, result: Inspection | null | undefined) {
  return request === result && !request.stale && !!request.grant && request.grant.expiresAt > Date.now()
}

export function authorizedStamp(
  request: Inspection,
  result: Inspection | null | undefined,
  stamp: string | null | undefined,
) {
  return currentInspection(request, result) ? (stamp ?? null) : null
}
