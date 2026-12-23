import { Button } from '@dfs/ui/components/ui/button'
import { Checkbox } from '@dfs/ui/components/ui/checkbox'
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from '@dfs/ui/components/ui/dialog'
import { Input } from '@dfs/ui/components/ui/input'
import { Progress } from '@dfs/ui/components/ui/progress'
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from '@dfs/ui/components/ui/select'
import { useCopy } from '@dfs/ui/lib/language'
import { CloudDownload, Folder, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { BarAction } from '@/components/bar-action'
import { offlineAction } from '@/lib/api'
import { formatBytes } from '@/lib/format'
import { useHostModal } from '@/lib/host'
import { offlineCopy } from '../../../shared/copy/offline'
import {
  type CacheReport,
  type OfflineAction,
  type OfflineFile,
  type OfflineProgress,
  type OfflineView,
  offlineTotals,
} from '../../../shared/offline'
import { prepareCopy } from '../copy/library/offline'

function paths(file: OfflineFile) {
  return file.folders.flatMap(({ source, path }) => {
    const parts = path.split('/')
    return parts.map((_, i) => {
      const name = parts.slice(0, i + 1).join('/')
      return { id: JSON.stringify([source, name]), name }
    })
  })
}

function FileList({
  files,
  custom,
  picked,
  change,
  onOpen,
}: {
  files: OfflineFile[]
  custom: boolean
  picked: Set<string>
  change: (next: Set<string>) => void
  onOpen: (id: string) => void
}) {
  const t = useCopy(prepareCopy)
  const [folder, setFolder] = useState('*')
  const [query, setQuery] = useState('')
  const options = new Map<string, string>()
  for (const file of files)
    for (const path of paths(file)) options.set(path.id, `${file.machine ?? t.local} / ${path.name}`)
  const shown = files.filter(
    (file) =>
      (!options.has(folder) || paths(file).some((path) => path.id === folder)) &&
      file.name.toLowerCase().includes(query.trim().toLowerCase()),
  )
  const all = shown.every((file) => picked.has(file.key))
  function toggle(items: OfflineFile[], select: boolean) {
    const next = new Set(picked)
    for (const item of items)
      if (select) next.add(item.key)
      else next.delete(item.key)
    change(next)
  }
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {custom ? (
        <>
          <div className="flex min-w-0 flex-wrap gap-2">
            <Select value={folder} onValueChange={(v) => setFolder(v ?? '*')}>
              <SelectTrigger className="min-w-0 flex-1 basis-40" aria-label={t.folders}>
                <Folder />
                <SelectValue className="truncate">{options.get(folder) ?? t.folders}</SelectValue>
              </SelectTrigger>
              <SelectPopup alignItemWithTrigger={false} className="max-w-[min(85vw,28rem)]">
                <SelectItem value="*">{t.folders}</SelectItem>
                {[...options].map(([id, label]) => (
                  <SelectItem key={id} value={id} className="break-all">
                    {label}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
            <Input
              className="min-w-0 flex-1 basis-36"
              value={query}
              placeholder={t.find}
              aria-label={t.find}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="flex items-center justify-between gap-1 text-muted-foreground text-xs">
            {t.count(shown.length)}
            <Button size="xs" variant="ghost" disabled={!shown.length} onClick={() => toggle(shown, !all)}>
              {all && shown.length ? t.clear : t.select}
            </Button>
          </div>
        </>
      ) : null}
      <div className="max-h-[min(29dvh,16rem)] min-w-0 divide-y overflow-y-auto rounded-lg border" data-offline-files>
        {!shown.length ? <p className="p-4 text-center text-muted-foreground text-sm">{t.none}</p> : null}
        {shown.map((file) => (
          <div key={file.key} className="flex min-w-0 items-center gap-2 px-3 py-2" data-offline-state={file.state}>
            <div className="flex min-w-0 flex-1 items-center gap-2">
              {custom ? (
                <Checkbox
                  checked={picked.has(file.key)}
                  aria-label={file.name}
                  onCheckedChange={(v) => toggle([file], v)}
                />
              ) : null}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm" title={file.name}>
                  {file.name}
                </span>
                <span className="block truncate text-muted-foreground text-xs" title={file.folders[0]?.path}>
                  {[file.machine ?? t.local, file.folders[0]?.path, file.used ? t.used : file.linked ? t.added : null]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
            </div>
            <span className="flex max-w-[45%] flex-col items-end text-end text-muted-foreground text-xs">
              {file.localId && file.state === 'ready' ? (
                <Button
                  size="xs"
                  variant="link"
                  className="h-auto px-0 text-xs"
                  title={t.open}
                  onClick={() => onOpen(file.localId ?? '')}
                >
                  {t.ready}
                </Button>
              ) : (
                <span className={file.unavailable ? 'text-destructive' : ''}>{t[file.state]}</span>
              )}
              {formatBytes(file.size)}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

function Job({ job, busy, run }: { job: OfflineProgress; busy: boolean; run: (action: OfflineAction) => void }) {
  const t = useCopy(prepareCopy)
  const live = job.status === 'waiting' || job.status === 'running'
  const active = live || job.status === 'paused' || job.status === 'failed'
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-muted p-3 text-xs" data-offline-job={job.status}>
      <div className="flex flex-wrap items-center justify-between gap-2 font-medium">
        {job.adding && job.status === 'done' ? t.adopted : t[job.status]}
        <span className="tabular-nums">
          {job.done} / {job.count} · {formatBytes(job.bytes)} / {formatBytes(job.total)}
        </span>
      </div>
      {active ? (
        <>
          <Progress value={job.total ? (job.bytes * 100) / job.total : 0} aria-label={t.running} />
          <span className="truncate" title={job.current}>
            {job.current}
          </span>
          {job.error ? <span className="break-words text-destructive">{job.error}</span> : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button size="xs" disabled={busy} onClick={() => run(live ? 'pause' : 'resume')}>
              {live ? t.pause : job.status === 'failed' ? t.retry : t.resume}
            </Button>
            <Button size="xs" variant="outline" disabled={busy} onClick={() => run('cancel')}>
              {t.cancel}
            </Button>
            <span className="text-muted-foreground">{t.cancelInfo}</span>
          </div>
        </>
      ) : null}
    </div>
  )
}

function OfflinePanel({ initial, onOpen }: { initial: string; onOpen: (id: string) => void }) {
  const t = useCopy(prepareCopy)
  const errors = useCopy(offlineCopy)
  const [view, setView] = useState<OfflineView>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [mode, setMode] = useState<'used' | 'all' | 'custom'>('used')
  const [picked, change] = useState(new Set<string>())
  const [cache, setCache] = useState<CacheReport>()
  const [release, setRelease] = useState(false)
  const project = view?.project ?? initial
  const current = view?.projects.find((p) => p.id === project)
  const load = useCallback(async (id: string) => {
    const next = await offlineAction({ action: 'list', project: id })
    setView(next.view)
  }, [])
  useEffect(() => {
    setBusy(true)
    load(initial)
      .catch(async (e: Error) => {
        if (initial) await load('').catch(() => {})
        setError(e.message)
      })
      .finally(() => setBusy(false))
  }, [initial, load])
  const status = view?.job?.status
  useEffect(() => {
    if (status !== 'running' && status !== 'waiting') return
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const tick = async () => {
      try {
        const { job } = await offlineAction({ action: 'status', project })
        if (stopped || !job) return
        if (job.status !== 'running' && job.status !== 'waiting') {
          await load(project)
          return
        }
        setView((prev) => (prev && prev.project === project ? { ...prev, job } : prev))
      } catch (e) {
        if (!stopped) setError((e as Error).message)
      }
      if (!stopped) timer = setTimeout(tick, 750)
    }
    timer = setTimeout(tick, 450)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [project, status, load])
  const custom = mode === 'custom'
  const files = (view?.files ?? []).filter((f) => custom || (mode === 'used' ? f.used : f.available))
  const selected = custom ? files.filter((f) => picked.has(f.key)) : files
  const { bytes, space, unique, missing } = offlineTotals(selected)
  const short = view && (view.free === null || space > view.free)
  const blocked =
    busy ||
    !unique.length ||
    !!short ||
    !!missing.length ||
    (!custom && (mode === 'used' ? view?.usedIncomplete : view?.incomplete))
  const active = status && status !== 'done' && status !== 'cancelled'
  const remote = selected.filter((f) => !!f.machine)
  const linked = remote.every((f) => f.linked)
  async function run(action: OfflineAction, id = project) {
    setBusy(true)
    setError('')
    setRelease(false)
    try {
      if (id !== project) {
        change(new Set())
        setMode('used')
      }
      if (action !== 'list') {
        const items = action === 'link' || action === 'unlink' ? remote : selected
        const response = await offlineAction({
          action,
          project: id,
          keys: items.map((f) => f.key),
          version: cache?.version,
          range: action === 'start' ? mode : undefined,
        })
        if (action === 'inspect') {
          setCache(response.cache)
          return
        }
        setCache(undefined)
        if (response.job && ['running', 'waiting'].includes(response.job.status)) {
          setView((v) => v && { ...v, job: response.job ?? null })
          return
        }
      }
      await load(id)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <DialogHeader>
        <DialogTitle>{t.title}</DialogTitle>
        <DialogDescription>{cache ? t.cleanInfo : current?.remote ? t.remote : t.here}</DialogDescription>
      </DialogHeader>
      <DialogPanel className="flex min-w-0 flex-col gap-3 text-sm">
        {cache ? (
          <>
            <div className="flex flex-col gap-2">
              {cache.machines.length
                ? cache.machines.map((machine) => (
                    <div className="flex flex-wrap justify-between gap-1" key={machine.id}>
                      <span className="truncate">{machine.name}</span>
                      {t.cache(formatBytes(machine.size), formatBytes(machine.freeable))}
                      {machine.missing ? (
                        <span className="basis-full text-muted-foreground text-xs">
                          {t.missingEntries(machine.missing)}
                        </span>
                      ) : null}
                    </div>
                  ))
                : t.cacheEmpty}
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" disabled={busy} onClick={() => setCache(undefined)}>
                {t.back}
              </Button>
              <Button
                disabled={busy || !cache.machines.some((m) => m.freeable || m.missing)}
                onClick={() => run('clean')}
              >
                {t.clean}
              </Button>
            </div>
          </>
        ) : view && current ? (
          <>
            <div className="flex min-w-0 items-center gap-2">
              <Select value={project} disabled={busy} onValueChange={(id) => id && run('list', id)}>
                <SelectTrigger className="min-w-0 flex-1" aria-label={t.project}>
                  <SelectValue className="truncate">{current.name}</SelectValue>
                </SelectTrigger>
                <SelectPopup alignItemWithTrigger={false} className="max-w-[85vw]">
                  {view.projects.map((p) => (
                    <SelectItem key={p.id} value={p.id} className="break-all">
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t.refresh}
                title={t.refresh}
                disabled={busy}
                onClick={() => run('list')}
              >
                <RefreshCw />
              </Button>
            </div>
            {view.unsupported.length ? (
              <span className="text-muted-foreground text-xs">{errors.upgrade(view.unsupported.join(', '))}</span>
            ) : null}
            {view.job ? <Job busy={busy} job={view.job} run={run} /> : null}
            {!active ? (
              <>
                <fieldset className="flex flex-wrap gap-1" aria-label={t.scope}>
                  {(['used', 'all', 'custom'] as const).map((key) => (
                    <Button
                      key={key}
                      size="sm"
                      variant={key === mode ? 'secondary' : 'ghost'}
                      aria-pressed={key === mode}
                      onClick={() => setMode(key)}
                    >
                      {t[key]}
                    </Button>
                  ))}
                </fieldset>
                {custom && !current.remote ? <div className="text-muted-foreground text-xs">{t.choose}</div> : null}
                <FileList
                  key={project + mode}
                  files={files}
                  custom={custom}
                  picked={picked}
                  change={change}
                  onOpen={onOpen}
                />
                <div className="grid grid-cols-3 gap-2 text-muted-foreground text-xs" data-offline-totals>
                  {[
                    [t.transfer, formatBytes(bytes)],
                    [t.space, formatBytes(space)],
                    [t.free, view.free === null ? t.unknown : formatBytes(view.free)],
                  ].map(([label, value]) => (
                    <div key={label}>
                      {label}
                      <div className="font-medium text-foreground text-sm tabular-nums">{value}</div>
                    </div>
                  ))}
                </div>
                {short ? <span className="text-destructive">{errors.space}</span> : null}
                {view.incomplete ? <span className="text-destructive">{errors.incomplete}</span> : null}
                {missing.length ? <span className="text-destructive">{t.unavailable(missing.length)}</span> : null}
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <span className="me-auto text-muted-foreground text-xs">{t.count(unique.length)}</span>
                  {custom && remote.length && !current.remote ? (
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => run(linked ? 'unlink' : 'link')}>
                      {linked ? t.unlink : t.link}
                    </Button>
                  ) : null}
                  {custom && selected.length === 1 && !current.remote ? (
                    <Button size="sm" variant="outline" disabled={blocked} onClick={() => run('add')}>
                      {t.add}
                    </Button>
                  ) : null}
                  <Button size="sm" disabled={blocked} onClick={() => run('start')}>
                    {t.start}
                  </Button>
                </div>
              </>
            ) : null}
            <div className="flex flex-wrap items-center gap-1 border-t pt-2">
              {release ? (
                <>
                  <span className="text-xs">{t.releaseInfo}</span>
                  <Button size="xs" variant="ghost" onClick={() => setRelease(false)}>
                    {t.back}
                  </Button>
                  <Button size="xs" disabled={busy} onClick={() => run('release')}>
                    {t.confirm}
                  </Button>
                </>
              ) : (
                <>
                  <Button variant="ghost" size="xs" disabled={busy || !!active} onClick={() => run('inspect')}>
                    {t.inspect}
                  </Button>
                  {view.pins ? (
                    <Button variant="ghost" size="xs" disabled={busy || !!active} onClick={() => setRelease(true)}>
                      {t.release(view.pins)}
                    </Button>
                  ) : null}
                </>
              )}
            </div>
          </>
        ) : busy ? null : (
          <span>{view?.unsupported.length ? errors.upgrade(view.unsupported.join(', ')) : t.empty}</span>
        )}
        {busy ? <span className="text-muted-foreground text-xs">{t.loading}</span> : null}
        {error ? (
          <div role="alert" className="break-words text-destructive">
            {error}
          </div>
        ) : null}
      </DialogPanel>
    </>
  )
}

export function OfflineButton({
  labelled,
  project,
  onOpen,
  onClose,
}: {
  labelled: boolean
  onClose: () => void
  project: string | null
  onOpen: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const t = useCopy(prepareCopy)
  function changeOpen(next: boolean) {
    setOpen(next)
    if (!next) onClose()
  }
  useHostModal(open, (reason) => {
    if (reason === 'escape') changeOpen(false)
  })
  return (
    <>
      <BarAction
        icon={<CloudDownload />}
        label={t.title}
        labelled={labelled}
        onClick={() => setOpen(true)}
        data-prepare-offline
      />
      <Dialog open={open} onOpenChange={changeOpen}>
        <DialogPopup className="max-w-xl" data-offline>
          {open ? (
            <OfflinePanel
              initial={project ?? ''}
              onOpen={(id) => {
                changeOpen(false)
                onOpen(id)
              }}
            />
          ) : null}
        </DialogPopup>
      </Dialog>
    </>
  )
}
