import {
  clearLocalCache,
  type LocalCachePersistence,
  listLocalCacheFiles,
  localCachePersistence,
  openLocalCache,
  type ProjectUsage,
  requestLocalCachePersistence,
  subscribeLocalCacheChanges,
  usageByProject,
} from '@dfs/contracts/local-cache'
import { ErrorText } from '@dfs/ui/components/error-text'
import { Button } from '@dfs/ui/components/ui/button'
import { cn } from '@dfs/ui/lib/utils'
import { useCallback, useEffect, useState } from 'react'
import { formatBytes, localCacheRows, persistenceState } from '@/lib/local-cache'
import { useProjectList } from '@/lib/projects'
import { useArmedConfirm } from '@/lib/use-armed-confirm'
import { localCachePanelCopy } from '../../copy/components/settings/local-cache-panel'
import { useCopy } from '../../lib/language'
import { SettingsRow, SettingsSection } from './settings-layout'

const REFRESH_MS = 5000

type CacheView =
  | { kind: 'loading' }
  | { kind: 'unavailable' }
  | { kind: 'ready'; usage: ProjectUsage[]; persistence: LocalCachePersistence }

async function readUsage(pluginId: string): Promise<CacheView> {
  const db = await openLocalCache()
  if (!db) return { kind: 'unavailable' }
  try {
    const files = await listLocalCacheFiles(db, { plugin: pluginId })
    return { kind: 'ready', usage: usageByProject(files, pluginId), persistence: await localCachePersistence() }
  } finally {
    db.close()
  }
}

async function clear(pluginId: string, project?: string) {
  const db = await openLocalCache()
  if (!db) return
  try {
    await clearLocalCache(db, { plugin: pluginId, project })
  } finally {
    db.close()
  }
}

function ClearButton({
  label,
  confirmLabel,
  onClear,
}: {
  label: string
  confirmLabel: string
  onClear: () => Promise<void>
}) {
  const copy = useCopy(localCachePanelCopy)

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const confirm = useArmedConfirm<HTMLDivElement>(busy)

  const run = () => {
    setBusy(true)
    setError(null)
    onClear()
      .catch((caught: Error) => setError(caught.message))
      .finally(() => {
        setBusy(false)
        confirm.disarm()
      })
  }

  return (
    <div className="flex flex-col items-end gap-1">
      {confirm.armed ? (
        <div ref={confirm.ref} className="flex items-center gap-1.5">
          <Button variant="ghost" disabled={busy} onClick={confirm.disarm}>
            {copy.cancel}
          </Button>
          <Button variant="destructive" disabled={busy} onClick={run} className="tabular-nums">
            {busy ? copy.clearing : confirm.label(confirmLabel)}
          </Button>
        </div>
      ) : (
        <Button variant="ghost" className="text-destructive-foreground hover:bg-destructive/8" onClick={confirm.arm}>
          {label}
        </Button>
      )}
      {error ? (
        <span className="text-destructive-foreground text-xs">
          <ErrorText text={error} />
        </span>
      ) : null}
    </div>
  )
}

const PERSISTENCE_DOTS = { ok: 'bg-success', warn: 'bg-warning', unknown: 'bg-muted-foreground/60' }

function PersistenceRow({ persistence, onChange }: { persistence: LocalCachePersistence; onChange: () => void }) {
  const copy = useCopy(localCachePanelCopy)

  const [asking, setAsking] = useState(false)
  const [refused, setRefused] = useState(false)
  const state = persistenceState(persistence, refused)
  const ask = () => {
    setAsking(true)
    requestLocalCachePersistence()
      .then((result) => {
        setRefused(result !== 'persisted')
        onChange()
      })
      .finally(() => setAsking(false))
  }
  return (
    <SettingsRow
      title={copy.persistent}
      description={state.detail}
      data-local-cache="persistence"
      control={
        <span className="flex items-center gap-3 text-sm" data-persistence={persistence}>
          <span className="flex items-center gap-2">
            <span aria-hidden="true" className={cn('size-2 rounded-full', PERSISTENCE_DOTS[state.tone])} />
            {state.label}
          </span>
          {persistence === 'transient' ? (
            <Button variant="outline" disabled={asking} onClick={ask}>
              {asking ? copy.requesting : copy.requestAgain}
            </Button>
          ) : null}
        </span>
      }
    />
  )
}

export function LocalCachePanel({ pluginId }: { pluginId: string }) {
  const copy = useCopy(localCachePanelCopy)

  const [view, setView] = useState<CacheView>({ kind: 'loading' })
  const { list } = useProjectList()
  const refresh = useCallback(() => {
    readUsage(pluginId)
      .then(setView)
      .catch(() => setView({ kind: 'unavailable' }))
  }, [pluginId])

  useEffect(() => {
    refresh()
    const timer = setInterval(refresh, REFRESH_MS)
    const unsubscribe = subscribeLocalCacheChanges(refresh)
    return () => {
      clearInterval(timer)
      unsubscribe()
    }
  }, [refresh])

  const clearAndRefresh = async (project?: string) => {
    await clear(pluginId, project)
    refresh()
  }

  let body: React.ReactNode
  if (view.kind === 'loading') {
    body = <SettingsRow title={copy.loading} />
  } else if (view.kind === 'unavailable') {
    body = <SettingsRow title={copy.unavailable} description={copy.unavailableDesc} />
  } else {
    const rows = localCacheRows(view.usage, list?.projects ?? [])
    const total = rows.reduce((sum, row) => sum + row.bytes, 0)
    body = (
      <>
        <PersistenceRow persistence={view.persistence} onChange={refresh} />
        {rows.length === 0 ? <SettingsRow title={copy.empty} data-local-cache="empty" /> : null}
        {rows.map((row) => (
          <SettingsRow
            key={row.project}
            data-local-cache-project={row.project}
            title={row.removed ? copy.removedProject(row.name) : row.name}
            description={copy.rowSize(formatBytes(row.bytes), row.files)}
            control={
              <ClearButton
                label={copy.clear}
                confirmLabel={copy.confirmClear}
                onClear={() => clearAndRefresh(row.project)}
              />
            }
          />
        ))}
        {rows.length > 0 ? (
          <SettingsRow
            title={copy.clearAll}
            description={copy.total(formatBytes(total))}
            data-local-cache="all"
            control={
              <ClearButton
                label={copy.clearAll}
                confirmLabel={copy.confirmClearAll}
                onClear={() => clearAndRefresh()}
              />
            }
          />
        ) : null}
      </>
    )
  }

  return (
    <SettingsSection title={copy.title} data-local-cache-plugin={pluginId}>
      {body}
    </SettingsSection>
  )
}
