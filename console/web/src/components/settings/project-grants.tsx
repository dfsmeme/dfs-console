import { ErrorText } from '@dfs/ui/components/error-text'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { Checkbox } from '@dfs/ui/components/ui/checkbox'
import { Input } from '@dfs/ui/components/ui/input'
import { Label } from '@dfs/ui/components/ui/label'
import { ChevronRight, Download, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { formatDate } from '@/lib/format'
import { auditExportPath, auditLog, DAY_MS, revokeGrant, saveGrant } from '@/lib/remote'
import { useArmedConfirm } from '@/lib/use-armed-confirm'
import {
  REMOTE_GRANT_DEFAULT_DAYS,
  REMOTE_SCOPES,
  type RemoteAuditEntry,
  type RemoteGrantorView,
  type RemoteGrantView,
  type RemotePeerView,
  type RemoteScope,
} from '../../../../shared/api'
import { remoteSettingsCopy } from '../../copy/components/settings/remote-settings'
import { useCopy } from '../../lib/language'
import { SettingsSection } from './settings-layout'

const duration = REMOTE_GRANT_DEFAULT_DAYS * DAY_MS

function localDate(value: number) {
  return new Date(value - new Date(value).getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

function ProjectGrant({ projectId, peerId, grant }: { projectId: string; peerId: string; grant?: RemoteGrantView }) {
  const copy = useCopy(remoteSettingsCopy)
  const active = grant && grant.revokedAt === null && grant.expiresAt > Date.now()
  const [scopes, setScopes] = useState<RemoteScope[]>(active ? grant.scopes : ['read'])
  const [expiry, setExpiry] = useState(() => localDate(active ? grant.expiresAt : Date.now() + duration))
  const [stopRenders, setStopRenders] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const confirm = useArmedConfirm<HTMLButtonElement>(busy)
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (reason) {
      setError((reason as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const save = (expiresAt: number) => {
    if (!(expiresAt > Date.now())) return setError(copy.expiryError)
    return run(() => saveGrant(peerId, { projectIds: [projectId], scopes, expiresAt }))
  }
  const original = active ? grant.expiresAt : null
  return (
    <div className="space-y-3 pt-3" data-remote-grant-editor>
      <fieldset className="space-y-2" disabled={busy}>
        <legend className="mb-2 font-medium text-sm">{copy.scopes}</legend>
        {REMOTE_SCOPES.map((scope) => (
          <Label key={scope} className="flex items-start gap-2 font-normal text-sm">
            <Checkbox
              className="mt-0.5 shrink-0"
              checked={scopes.includes(scope)}
              onCheckedChange={(checked) =>
                setScopes((current) => (checked ? [...current, scope] : current.filter((item) => item !== scope)))
              }
              data-remote-grant-scope={scope}
            />
            <span className="shrink-0">{copy.scopeNames[scope]}</span>
            <span className="text-muted-foreground text-xs leading-5">{copy.scopeHints[scope]}</span>
          </Label>
        ))}
      </fieldset>
      <Label className="flex flex-wrap items-center gap-2 font-normal text-sm">
        {copy.expires}
        <Input
          className="w-auto min-w-0 max-w-full"
          type="datetime-local"
          value={expiry}
          data-remote-grant-expires
          onChange={(event) => setExpiry(event.currentTarget.value)}
        />
      </Label>
      {active && grant.scopes.includes('render') ? (
        <Label className="flex items-center gap-2 font-normal text-muted-foreground text-xs">
          <Checkbox
            checked={stopRenders}
            onCheckedChange={(value) => setStopRenders(value === true)}
            data-remote-revoke-stop-renders=""
          />
          {copy.stopRendersOnRevoke}
        </Label>
      ) : null}
      {error ? <ErrorText text={error} /> : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          loading={busy}
          disabled={!scopes.length || !expiry || busy}
          onClick={() => save(original && expiry === localDate(original) ? original : Date.parse(expiry))}
          data-remote-grant-save
        >
          {copy.save}
        </Button>
        {grant?.revokedAt === null ? (
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() =>
              run(() =>
                saveGrant(peerId, {
                  projectIds: [projectId],
                  scopes: grant.scopes,
                  expiresAt: Math.max(grant.expiresAt, Date.now()) + duration,
                }),
              )
            }
            data-remote-grant-renew
          >
            {copy.renew}
          </Button>
        ) : null}
        {active ? (
          <Button
            ref={confirm.ref}
            variant="destructive-outline"
            size="sm"
            disabled={busy}
            onClick={confirm.armed ? () => run(() => revokeGrant(peerId, projectId, stopRenders)) : confirm.arm}
            data-remote-grant-revoke
          >
            {confirm.armed ? confirm.label(copy.confirmRevoke) : copy.revoke}
          </Button>
        ) : null}
      </div>
    </div>
  )
}

export function ProjectGrants({ peer, grantor }: { peer: RemotePeerView; grantor: RemoteGrantorView }) {
  const copy = useCopy(remoteSettingsCopy)
  if (!peer.confirmed) return null
  return (
    <div className="mt-3 divide-y border-t" data-remote-grants>
      {!grantor.projects.length ? <p className="py-2 text-muted-foreground text-xs">{copy.noProjectsHere}</p> : null}
      {grantor.projects.map((project) => {
        const grant = grantor.grants.find((entry) => entry.peerId === peer.id && entry.projectId === project.id)
        const state = !grant
          ? 'none'
          : grant.revokedAt !== null
            ? 'revoked'
            : grant.expiresAt <= Date.now()
              ? 'expired'
              : 'active'
        return (
          <details className="group/project py-2" key={project.id} data-remote-grant={state}>
            <summary
              className="flex cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 text-sm"
              data-remote-grant-project={project.id}
            >
              <ChevronRight
                className="size-4 shrink-0 text-muted-foreground group-open/project:rotate-90"
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1 basis-32 break-words">
                {project.title ?? project.name}
                <span className="block break-all font-mono text-muted-foreground text-xs">{project.id}</span>
              </span>
              {grant && state === 'active' ? (
                <span className="flex flex-wrap items-center gap-1 text-xs" data-remote-grant-state>
                  {grant.scopes.map((scope) => (
                    <Badge variant="outline" key={scope}>
                      {copy.scopeNames[scope]}
                    </Badge>
                  ))}
                  <span className="text-muted-foreground">{copy.expiresAt(formatDate(grant.expiresAt))}</span>
                </span>
              ) : (
                <span className="text-muted-foreground text-xs" data-remote-grant-state>
                  {state === 'none' ? copy.notGranted : state === 'expired' ? copy.expired : copy.revoked}
                </span>
              )}
            </summary>
            <ProjectGrant key={`${state}/${grant?.generation}`} peerId={peer.id} projectId={project.id} grant={grant} />
          </details>
        )
      })}
    </div>
  )
}

export function ProjectAudit() {
  const copy = useCopy(remoteSettingsCopy)
  const [entries, setEntries] = useState<RemoteAuditEntry[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  const [more, setMore] = useState(false)
  const load = useCallback(async (before?: number) => {
    setBusy(true)
    setError('')
    try {
      const page = await auditLog(before)
      setEntries((rows) => (before ? [...rows, ...page] : page))
      setMore(page.length === 200)
    } catch (reason) {
      setError((reason as Error).message)
    } finally {
      setBusy(false)
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])
  return (
    <SettingsSection
      title={copy.audit}
      data-remote-audit
      headerAction={
        <>
          <Button variant="ghost" size="icon-sm" aria-label={copy.refresh} disabled={busy} onClick={() => load()}>
            <RefreshCw aria-hidden="true" />
          </Button>
          <Button variant="ghost" size="sm" render={<a href={auditExportPath} download />}>
            <Download aria-hidden="true" />
            {copy.exportCsv}
          </Button>
        </>
      }
    >
      {error ? <ErrorText text={error} /> : null}
      {!busy && !error && !entries.length ? (
        <p className="p-4 text-muted-foreground text-xs">{copy.auditEmpty}</p>
      ) : null}
      <ProjectAuditRows entries={entries} />
      {more ? (
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => load(entries.at(-1)?.id)}>
          {copy.more}
        </Button>
      ) : null}
    </SettingsSection>
  )
}

export function ProjectAuditRows({ entries }: { entries: RemoteAuditEntry[] }) {
  const copy = useCopy(remoteSettingsCopy)
  return (
    <>
      {entries.map((entry) => (
        <div
          key={entry.id}
          className="space-y-1 break-words px-4 py-3 text-muted-foreground text-xs"
          data-remote-audit-entry
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="tabular-nums">{formatDate(entry.at)}</span>
            <span className="font-medium text-foreground">
              {Object.hasOwn(copy.opNames, entry.kind) ? copy.opNames[entry.kind] : entry.kind}
            </span>
            <span className={entry.ok ? 'text-success-foreground' : 'text-destructive-foreground'}>
              {!entry.ok
                ? copy.auditFailed
                : entry.kind === 'assets.upload' || entry.kind === 'assets.direct'
                  ? copy.auditProcessed
                  : copy.auditOk}
            </span>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            <span>
              {copy.initiator} · {entry.initiatorName ?? copy.unverified} {entry.initiatorId?.slice(-8)}
            </span>
            <span>
              {copy.agent} · {entry.peerName} {entry.peerId.slice(-8)}
            </span>
          </div>
          {entry.session ? (
            <p className="break-all">
              {copy.session} · {entry.session}
            </p>
          ) : null}
          <p className="break-all font-mono">{[entry.projectId, entry.target].filter(Boolean).join(' / ')}</p>
          {entry.detail ? <p>{entry.detail}</p> : null}
        </div>
      ))}
    </>
  )
}
