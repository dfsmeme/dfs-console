import { Badge } from '@dfs/ui/components/ui/badge'
import { useEffect, useState } from 'react'
import { remoteSessionProblem, useProjectSendGrant } from '@/lib/projects'
import { useRemote } from '@/lib/remote'
import { remoteMachineName } from '@/lib/remote-project-label'
import { type RemoteProjectRef, remoteProjectId, type ThreadSummary } from '../../../../shared/api'
import { remoteProjectsCopy } from '../../copy/components/projects/remote-projects'
import { remoteSessionBarCopy } from '../../copy/components/projects/remote-session-bar'
import { useCopy } from '../../lib/language'

function Machine({ label, name, fingerprint }: { label: string; name?: string; fingerprint?: string }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <span className="shrink-0">{label}</span>
      {name ? (
        <bdi className="max-w-44 truncate text-foreground" title={name}>
          {name}
        </bdi>
      ) : null}
      {fingerprint ? <span className="shrink-0 font-mono text-foreground">{fingerprint}</span> : null}
    </span>
  )
}

function useExpired(expiresAt: number | undefined) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!expiresAt || expiresAt <= now) return
    const timer = setTimeout(() => setNow(Date.now()), Math.min(expiresAt - Date.now(), 2_147_483_647))
    return () => clearTimeout(timer)
  }, [expiresAt, now])
  return expiresAt !== undefined && expiresAt <= Date.now()
}

interface Props {
  projectId: string
  remote: RemoteProjectRef
  threadId: string | null
  threads: readonly Pick<ThreadSummary, 'id' | 'historyThrough'>[] | null
}

export function RemoteSessionBar({ projectId, remote, threadId, threads }: Props) {
  const copy = useCopy(remoteSessionBarCopy)
  const projects = useCopy(remoteProjectsCopy)
  const { view, error } = useRemote()
  const grant = useProjectSendGrant(projectId, threadId)
  const thread = threads?.find((item) => item.id === threadId)
  const history = thread?.historyThrough !== undefined || (threadId && remote.closedThreads?.includes(threadId))
  const row = view?.projects.find(
    (item) => remoteProjectId(item.peerId, item.projectId) === projectId && item.fingerprint === remote.fingerprint,
  )
  const expired = useExpired(row?.expiresAt)
  function sessionStatus() {
    if (remote.status !== 'online') return remote.status
    if (history) return 'history'
    if (!view && !error) return null
    if (error || !row?.fingerprint || !Number.isFinite(row.expiresAt) || (threadId && !thread)) return 'unavailable'
    if (expired) return 'expired'
    return remoteSessionProblem(remote, grant) ?? remoteSessionProblem(row, grant) ?? 'online'
  }
  const status = sessionStatus()
  const labels = { ...projects.status, history: copy.history, unavailable: copy.unavailable }
  const scopes =
    status === 'online' && row
      ? remote.scopes.filter((scope) => row.scopes.includes(scope) && (!row.limited || scope === 'read'))
      : []
  return (
    <div
      className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-1 border-b bg-muted/60 px-4 py-1.5 text-muted-foreground text-xs"
      data-remote-session-bar
    >
      <Machine label={copy.agent} name={view?.identity.name} fingerprint={view?.identity.fingerprint} />
      <Machine
        label={copy.project}
        name={row?.peerName ?? remoteMachineName(remote)}
        fingerprint={remote.fingerprint}
      />
      <span className="ms-auto flex flex-wrap items-center justify-end gap-2">
        {scopes.length ? (
          <span className="text-foreground">{scopes.map((scope) => projects.scopeNames[scope]).join(' · ')}</span>
        ) : null}
        {status ? <Badge variant={status === 'online' ? 'success' : 'warning'}>{labels[status]}</Badge> : null}
      </span>
    </div>
  )
}
