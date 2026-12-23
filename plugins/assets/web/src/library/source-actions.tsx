import { BusyButton } from '@dfs/ui/components/busy-button'
import { Button } from '@dfs/ui/components/ui/button'
import { Checkbox } from '@dfs/ui/components/ui/checkbox'
import { Input } from '@dfs/ui/components/ui/input'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { Clapperboard, TriangleAlert } from 'lucide-react'
import { useRef, useState } from 'react'
import { PathText } from '@/components/path-text'
import { sourceAction } from '@/lib/api'
import { formatBytes } from '@/lib/format'
import { embedded, pickDirectoryInHost } from '@/lib/host'
import type { AssetLocation, LinkedSource, ProjectRefName, SourceMode, SourcePlan } from '../../../shared/api'
import { sourceCopy } from '../../../shared/copy/sources'
import { planProblem } from '../../../shared/source-plan'
import { sourcesCopy } from '../copy/library/sources'

const BUSY = 'aria-disabled:pointer-events-none aria-disabled:opacity-64'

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
  panel,
  source,
  projects,
  onJob,
  onRemove,
}: {
  panel: string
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
  const last = useRef<SourceMode | 'relocate' | null>(null)
  const run = async (action: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    try {
      await action()
    } catch (e) {
      failure(e as Error)
    } finally {
      setBusy(false)
    }
  }
  const { id, root, added, remaining, changed, missing, warning } = source
  const scan = async (relocate?: string) => {
    await sourceAction({ action: 'scan', id, relocate })
    setLocating(false)
    onJob()
  }
  const nameOf = (id: string) => projects.find((pr) => pr.id === id)?.name ?? id
  const plan = ask?.plan
  const mode = ask?.mode
  const problem = plan && mode ? planProblem(mode, plan, errors) : null
  const openPlan = async (mode: SourceMode) => {
    const response = await sourceAction({ action: 'plan', mode, id })
    if ('plan' in response && response.plan) setAsk({ mode, plan: response.plan })
  }
  return (
    <section
      id={panel}
      aria-label={words.external}
      className="flex max-h-[45svh] shrink-0 flex-col gap-2 overflow-auto border-b bg-muted/40 px-4 py-3 text-xs"
      data-linked-source
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="min-w-0 break-all" title={root}>
          <span className="me-2 text-muted-foreground">{words.external}</span>
          <PathText path={root} />
        </span>
        <span className="flex flex-wrap gap-x-3 text-muted-foreground tabular-nums sm:ms-auto">
          <span>{words.trackedCount(remaining)}</span>
          {added ? <span>{words.addedCount(added)}</span> : null}
          {missing ? <span className="text-warning-foreground">{words.missingCount(missing)}</span> : null}
          {changed ? <span className="text-warning-foreground">{words.changedCount(changed)}</span> : null}
        </span>
      </div>
      {warning ? (
        <p role="alert" className="flex items-start gap-1.5 text-warning-foreground">
          <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 wrap-anywhere">{warning}</span>
        </p>
      ) : null}
      {source.projects.map((p) => (
        <div className="flex min-w-0 flex-wrap items-center gap-1.5" key={p.folder + p.projectId}>
          <Clapperboard className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="min-w-0 truncate">{nameOf(p.projectId)}</span>
          {p.folder ? <span className="min-w-0 truncate text-muted-foreground">{p.folder}</span> : null}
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
          <Button size="xs" variant="outline" disabled={busy} autoFocus onClick={() => setAsk(undefined)}>
            {words.cancel}
          </Button>
          <BusyButton
            size="xs"
            disabled={!!problem || (!plan.count && mode !== 'remove')}
            loading={busy}
            onClick={() =>
              run(async () => {
                try {
                  await sourceAction({ action: 'confirm', id, mode, version: plan.version, restore: ask?.restore })
                } catch (e) {
                  await openPlan(mode).catch(() => {})
                  throw e
                }
                setAsk(undefined)
                if (mode === 'remove') onRemove()
                else onJob()
              })
            }
          >
            {words.confirm}
          </BusyButton>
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
            autoFocus
            value={typed}
            aria-label={words.relocate}
            placeholder={root}
            onChange={(e) => setTyped(e.currentTarget.value)}
          />
          <Button variant="outline" onClick={() => setLocating(false)}>
            {words.cancel}
          </Button>
          <BusyButton type="submit" disabled={!typed} loading={busy}>
            {words.confirm}
          </BusyButton>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="xs" variant="outline" className={BUSY} aria-disabled={busy} onClick={() => run(() => scan())}>
            {words.scan}
          </Button>
          <Button
            size="xs"
            variant="outline"
            className={BUSY}
            aria-disabled={busy}
            autoFocus={last.current === 'relocate'}
            onClick={() =>
              run(async () => {
                last.current = 'relocate'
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
              variant={mode === 'remove' ? 'destructive-outline' : 'ghost'}
              className={cn(BUSY, mode === 'remove' && 'ms-auto')}
              aria-disabled={busy}
              autoFocus={last.current === mode}
              onClick={() =>
                run(async () => {
                  last.current = mode
                  await openPlan(mode)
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
