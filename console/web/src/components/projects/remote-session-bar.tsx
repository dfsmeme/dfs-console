import { useEffect, useState } from 'react'
import { remoteSessionProblem, useProjectSendGrant } from '@/lib/projects'
import { useRemote } from '@/lib/remote'
import { remoteMachineName } from '@/lib/remote-project-label'
import { type RemoteProjectRef, remoteProjectId, type ThreadSummary } from '../../../../shared/api'
import { remoteSessionBarCopy } from '../../copy/components/projects/remote-session-bar'
import { useCopy } from '../../lib/language'
import { RemoteStatus } from './remote-status'

function Machine({ label, name, fingerprint }: { label: string; name?: string; fingerprint?: string }) {
  return (
    <span className="flex min-w-0 items-center gap-x-1.5 @max-[17rem]:grid @max-[17rem]:grid-cols-[auto_minmax(0,1fr)]">
      <span className="shrink-0">{label}</span>
      {name ? (
        <bdi className="max-w-44 truncate text-foreground" title={name}>
          {name}
        </bdi>
      ) : null}
      {fingerprint ? <span className="col-span-2 shrink-0 font-mono text-foreground">{fingerprint}</span> : null}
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
  const scopes = status === 'online' && row ? remote.scopes.filter((scope) => row.scopes.includes(scope)) : []
  return (
    <div
      className="@container flex shrink-0 flex-wrap items-center gap-x-5 gap-y-1 border-b bg-muted/60 px-4 py-1.5 text-muted-foreground text-xs"
      data-remote-session-bar
    >
      <Machine label={copy.agent} name={view?.identity.name} fingerprint={view?.identity.fingerprint} />
      <Machine
        label={copy.project}
        name={row?.peerName ?? remoteMachineName(remote)}
        fingerprint={remote.fingerprint}
      />
      <div role="status" className="ms-auto min-w-0">
        {status ? <RemoteStatus view={view} project={row} status={status} scopes={scopes} /> : null}
      </div>
    </div>
  )
}
