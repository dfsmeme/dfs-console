import { Badge } from '@dfs/ui/components/ui/badge'
import {
  availableRemoteScopes,
  type RemotePluginIssue,
  type RemoteProjectStatus,
  type RemoteProjectView,
  type RemoteScope,
  type RemoteView,
} from '../../../../shared/api'
import { pluginIssueText, remotePluginsCopy } from '../../../../shared/copy/remote-plugins'
import { remoteProjectsCopy } from '../../copy/components/projects/remote-projects'
import { remoteSessionBarCopy } from '../../copy/components/projects/remote-session-bar'
import { useCopy } from '../../lib/language'

interface Props {
  view: RemoteView | null
  project?: RemoteProjectView
  status: RemoteProjectStatus | 'noRead' | 'unavailable' | 'history'
  scopes: readonly RemoteScope[]
}

export function PluginIssues({ issues, local = false }: { issues?: RemotePluginIssue[]; local?: boolean }) {
  const copy = useCopy(remotePluginsCopy)
  if (!issues?.length) return null
  return (
    <span className="block wrap-anywhere whitespace-pre-line font-medium text-foreground text-xs" data-remote-plugin>
      {pluginIssueText(copy, issues, local)}
    </span>
  )
}

export function RemoteStatus({ view, project, status, scopes }: Props) {
  const copy = useCopy(remoteProjectsCopy)
  const session = useCopy(remoteSessionBarCopy)
  const online = status === 'online'
  const limited = online ? project?.limited : null
  const issues = online && project?.status === 'online' ? project.pluginIssues : undefined
  const available = limited ? scopes.filter((scope) => scope === 'read') : availableRemoteScopes(scopes, issues)
  const readOnly = online && available.length === 1 && available[0] === 'read'
  const upgrade =
    project?.status === status && (limited || status === 'offline')
      ? view?.grantors.find((peer) => peer.id === project.peerId && peer.fingerprint === project.fingerprint)?.upgrade
      : undefined
  const reason = upgrade ? copy.upgrade[upgrade.side](upgrade.version) : limited
  const labels = { ...copy.status, history: session.history, unavailable: session.unavailable }
  const label = readOnly ? copy.readOnly : limited ? labels.noRead : labels[status]
  const connected = readOnly ? 'outline' : 'success'
  const variant = status === 'revoked' ? 'error' : !online || limited || issues?.length ? 'warning' : connected
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-foreground text-xs">
      {online && !readOnly && available.length > 0 ? (
        <span>{available.map((scope) => copy.scopeNames[scope]).join(' · ')}</span>
      ) : null}
      <Badge variant={variant}>{label}</Badge>
      <PluginIssues issues={issues} local />
      {reason ? (
        <span className="wrap-anywhere font-medium" data-remote-limited>
          {reason}
        </span>
      ) : null}
    </span>
  )
}
