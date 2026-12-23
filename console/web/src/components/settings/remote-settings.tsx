import { ErrorText } from '@dfs/ui/components/error-text'
import { Checkbox } from '@dfs/ui/components/ui/checkbox'
import { Label } from '@dfs/ui/components/ui/label'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { useState } from 'react'
import { api } from '@/lib/api'
import { useRemote } from '@/lib/remote'
import { agentChoiceCopy } from '../../copy/components/projects/agent-choice'
import { remoteSettingsCopy } from '../../copy/components/settings/remote-settings'
import { useCopy } from '../../lib/language'
import { LoadFailure } from './load-failure'
import { PeerSettings } from './peer-settings'
import { ProjectAudit, ProjectGrants } from './project-grants'

function AgentGrant({ id, name, allowed }: { id: string; name: string; allowed: boolean }) {
  const copy = useCopy(agentChoiceCopy)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  return (
    <div className="mt-3 space-y-1 border-t pt-3">
      <Label className="flex items-start gap-2 text-sm">
        <Checkbox
          checked={allowed}
          disabled={saving}
          data-agent-grant={id}
          onCheckedChange={(checked) => {
            setSaving(true)
            setError('')
            void api(`/api/remote/agents/${encodeURIComponent(id)}/codex`, {
              method: 'PUT',
              body: { allowed: checked === true },
            })
              .catch((error: Error) => setError(error.message))
              .finally(() => setSaving(false))
          }}
        />
        <span className="wrap-anywhere">{copy.allow(name)}</span>
      </Label>
      <p className="ps-6 text-muted-foreground text-xs">{copy.hint}</p>
      {error ? <ErrorText text={error} /> : null}
    </div>
  )
}

export function RemoteSettingsPanel() {
  const copy = useCopy(remoteSettingsCopy)
  const { view, error, reload } = useRemote()
  if (!view)
    return error ? (
      <LoadFailure error={error} onRetry={reload} />
    ) : (
      <p className="flex items-center gap-2 text-muted-foreground text-sm">
        <Spinner aria-hidden="true" className="size-3.5" />
        {copy.loading}
      </p>
    )
  return (
    <div className="flex flex-col gap-6" data-remote-settings>
      {error ? <LoadFailure error={error} onRetry={reload} /> : null}
      <PeerSettings
        view={view}
        renderGrants={(peer, grantor) => (
          <>
            {grantor.agentPeers ? (
              <AgentGrant name={peer.name} id={peer.id} allowed={grantor.agentPeers.includes(peer.id)} />
            ) : null}
            <ProjectGrants peer={peer} grantor={grantor} />
          </>
        )}
      />
      {view.grantor ? <ProjectAudit /> : null}
    </div>
  )
}
