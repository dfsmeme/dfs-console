import { Button } from '@dfs/ui/components/ui/button'
import { Checkbox } from '@dfs/ui/components/ui/checkbox'
import { Input } from '@dfs/ui/components/ui/input'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { useCopy } from '@dfs/ui/lib/language'
import { useState } from 'react'
import { PathText } from '@/components/path-text'
import { sourceAction } from '@/lib/api'
import { formatBytes } from '@/lib/format'
import { embedded, pickDirectoryInHost } from '@/lib/host'
import type { AssetLocation, LinkedSource, ProjectRefName, SourceMode, SourcePlan } from '../../../shared/api'
import { sourceCopy } from '../../../shared/copy/sources'
import { sourcesCopy } from '../copy/library/sources'

function failure(e: Error) {
  toastManager.add({ type: 'error', title: e.message })
}

export function Detach({ id, projectId, folder }: { id: string; projectId: string; folder?: string }) {
  const words = useCopy(sourcesCopy)
  const [ask, setAsk] = useState(false)
  return ask ? (
    <span className="flex flex-wrap items-center gap-1 text-muted-foreground text-xs">
      {words.detachInfo}
      <Button size="xs" variant="outline" onClick={() => setAsk(false)}>
        {words.cancel}
      </Button>
      <Button
        size="xs"
        onClick={() =>
          void sourceAction({ action: 'detach', id, projectId, folder })
            .then(() => setAsk(false))
            .catch(failure)
        }
      >
        {words.confirm}
      </Button>
    </span>
  ) : (
    <Button size="xs" variant="ghost" onClick={() => setAsk(true)}>
      {words.detach}
    </Button>
  )
}

export function LocationStatus({ location }: { location: AssetLocation }) {
  const words = useCopy(sourcesCopy)
  const [ask, setAsk] = useState(false)
  const { source, state, path, candidate } = location
  if (!state) return null
  return (
    <span className="flex flex-wrap items-center gap-1 text-muted-foreground text-xs">
      {words[state]}
      {state === 'changed' && candidate ? (
        ask ? (
          <>
            {words.keepOld}
            <Button size="xs" variant="outline" onClick={() => setAsk(false)}>
              {words.cancel}
            </Button>
            <Button
              size="xs"
              onClick={() =>
                void sourceAction({
                  action: 'scan',
                  id: source,
                  accept: { path: path.slice(path.indexOf('/') + 1), hash: candidate },
                })
                  .then(() => setAsk(false))
                  .catch(failure)
              }
            >
              {words.confirm}
            </Button>
          </>
        ) : (
          <Button size="xs" variant="outline" onClick={() => setAsk(true)}>
            {words.accept}
          </Button>
        )
      ) : null}
    </span>
  )
}

export function SourceActions({
  source,
  projects,
  onJob,
  onRemove,
}: {
  source: LinkedSource
  projects: ProjectRefName[]
  onJob: () => void
  onRemove: () => void
}) {
  const words = useCopy(sourcesCopy)
  const errors = useCopy(sourceCopy)
  const [ask, setAsk] = useState<{ mode: SourceMode; plan: SourcePlan; restore?: boolean }>()
  const [busy, setBusy] = useState(false)
  const [typed, setTyped] = useState('')
  const [locating, setLocating] = useState(false)
  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    try {
      await action()
    } catch (e) {
      failure(e as Error)
    } finally {
      setBusy(false)
    }
  }
  const { id, root, offline, added, remaining, changed, missing, warning } = source
  const scan = async (relocate?: string) => {
    await sourceAction({ action: 'scan', id, relocate })
    setLocating(false)
    onJob()
  }
  const nameOf = (id: string) => projects.find((pr) => pr.id === id)?.name ?? id
  const plan = ask?.plan
  const mode = ask?.mode
  const problem =
    plan && mode
      ? (mode === 'remove' && (plan.protected || plan.unknown)) || (mode === 'used' && plan.unknown)
        ? errors.blocked
        : mode !== 'remove' && plan.free !== null && plan.bytes > plan.free
          ? errors.space
          : null
      : null
  return (
    <section
      className="mx-4 mt-3 flex max-h-[40%] shrink-0 flex-col gap-2 overflow-auto rounded-lg border bg-muted/30 p-3 text-xs"
      data-linked-source
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-medium">{words.external}</span>
        <span className="break-all text-muted-foreground" title={root}>
          <PathText path={root} />
        </span>
        <span className="ms-auto tabular-nums">{words.status(remaining, added, missing, changed)}</span>
      </div>
      {offline || warning ? (
        <p role="alert" className="text-warning-foreground">
          {offline ? words.offline : null} {warning}
        </p>
      ) : null}
      {source.projects.map((p) => (
        <div className="flex flex-wrap items-center gap-1" key={p.folder + p.projectId}>
          {nameOf(p.projectId)} {p.folder}
          <Detach id={id} {...p} />
        </div>
      ))}
      {plan && mode ? (
        <div className="flex flex-wrap items-center gap-2">
          <strong>{words[mode]}</strong>
          {mode === 'remove'
            ? words.stop(plan.count)
            : words.impact(
                plan.count,
                formatBytes(plan.bytes),
                plan.free === null ? words.unknown : formatBytes(plan.free),
              )}
          {plan.canRestore && ask ? (
            <label htmlFor={`restore-${id}`} className="flex items-center gap-2">
              <Checkbox
                id={`restore-${id}`}
                disabled={busy}
                checked={!!ask.restore}
                onCheckedChange={(restore) => setAsk({ ...ask, restore })}
              />
              {words.restore(plan.restoreProjects?.map(nameOf).join(' / ') ?? '')}
            </label>
          ) : plan.restoreProjects ? (
            <span role="alert">{words.ambiguous}</span>
          ) : null}
          {problem ? <span role="alert">{problem}</span> : null}
          <Button size="xs" variant="outline" disabled={busy} onClick={() => setAsk(undefined)}>
            {words.cancel}
          </Button>
          <Button
            size="xs"
            disabled={!!problem || (!plan.count && mode !== 'remove')}
            loading={busy}
            onClick={() =>
              run(async () => {
                await sourceAction({ action: 'confirm', id, mode, version: plan.version, restore: ask?.restore })
                setAsk(undefined)
                if (mode === 'remove') onRemove()
                else onJob()
              })
            }
          >
            {words.confirm}
          </Button>
        </div>
      ) : locating ? (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void run(() => scan(typed))
          }}
        >
          <Input
            value={typed}
            aria-label={words.relocate}
            placeholder={root}
            onChange={(e) => setTyped(e.currentTarget.value)}
          />
          <Button variant="outline" onClick={() => setLocating(false)}>
            {words.cancel}
          </Button>
          <Button type="submit" disabled={!typed} loading={busy}>
            {words.confirm}
          </Button>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-1">
          <Button size="xs" variant="outline" disabled={busy} onClick={() => run(() => scan())}>
            {words.scan}
          </Button>
          <Button
            size="xs"
            variant="ghost"
            disabled={busy}
            onClick={() =>
              run(async () => {
                if (!embedded) return setLocating(true)
                const dir = await pickDirectoryInHost({
                  purpose: 'read',
                  title: words.relocate,
                  confirmLabel: words.confirm,
                })
                if (dir) await scan(dir)
              })
            }
          >
            {words.relocate}
          </Button>
          {(['used', 'all', 'remove'] as const).map((mode) => (
            <Button
              size="xs"
              key={mode}
              variant={mode === 'remove' ? 'ghost' : 'outline'}
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const response = await sourceAction({ action: 'plan', mode, id })
                  if ('plan' in response && response.plan) setAsk({ mode, plan: response.plan })
                })
              }
            >
              {words[mode]}
            </Button>
          ))}
        </div>
      )}
    </section>
  )
}
