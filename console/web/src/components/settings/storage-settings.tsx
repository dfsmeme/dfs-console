import { joinHostPath, localized } from '@dfs/contracts'
import { ErrorText } from '@dfs/ui/components/error-text'
import { Pathed, PathText } from '@dfs/ui/components/path-text'
import { Alert, AlertDescription, AlertTitle } from '@dfs/ui/components/ui/alert'
import { Button } from '@dfs/ui/components/ui/button'
import { Dialog, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from '@dfs/ui/components/ui/dialog'
import { Progress, ProgressIndicator, ProgressTrack } from '@dfs/ui/components/ui/progress'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { cn } from '@dfs/ui/lib/utils'
import { CircleAlert, CircleCheck, FolderOpen, Info, TriangleAlert } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { openDirectoryPicker } from '@/lib/directory-picker'
import { refreshProjectList, useCachedProjectList } from '@/lib/projects'
import {
  changeStorageDir,
  decideStorageWait,
  formatBytes,
  moveFraction,
  moveLabel,
  moveRunning,
  planStorageMove,
  removeOldStorage,
  useStorage,
} from '@/lib/storage'
import {
  CONSOLE_SETTINGS,
  type SettingsSnapshot,
  type StorageMove,
  type StorageOldFiles,
  type StoragePlan,
  type StorageStatus,
} from '../../../../shared/api'
import { platformOfHome, tildePath } from '../../../../shared/home-path'
import { storageSettingsCopy } from '../../copy/components/settings/storage-settings'
import { useCopy } from '../../lib/language'
import { SettingFieldRow } from './setting-field'
import { SettingResetButton, SettingsRow, SettingsSection } from './settings-layout'

function Fact({ tone, children }: { tone: 'ok' | 'info' | 'warning' | 'error'; children: ReactNode }) {
  const Icon = tone === 'ok' ? CircleCheck : tone === 'info' ? Info : tone === 'warning' ? TriangleAlert : CircleAlert
  return (
    <li
      className={cn(
        'flex items-start gap-2',
        tone === 'error' && 'text-destructive-foreground',
        tone === 'warning' && 'text-warning-foreground',
        tone === 'info' && 'text-muted-foreground',
      )}
    >
      <Icon className={cn('mt-0.5 size-4 shrink-0', tone === 'ok' && 'text-success-foreground')} aria-hidden="true" />
      <span className="min-w-0 break-words">{children}</span>
    </li>
  )
}

function PlanFacts({ plan, home }: { plan: StoragePlan; home: string | null }) {
  const copy = useCopy(storageSettingsCopy)
  return (
    <ul className="flex flex-col gap-1.5 text-sm" data-storage-plan>
      {plan.same ? <Fact tone="info">{copy.same}</Fact> : null}
      {!plan.same && plan.files === 0 ? <Fact tone="info">{copy.nothing}</Fact> : null}
      {plan.files > 0 ? <Fact tone="info">{copy.files(plan.files, formatBytes(plan.bytes))}</Fact> : null}
      {plan.files > 0 && plan.sameDisk !== null ? (
        <Fact tone="info">{plan.sameDisk ? copy.sameDisk : copy.otherDisk}</Fact>
      ) : null}
      {plan.creates ? <Fact tone="info">{copy.creates}</Fact> : null}
      {plan.writable ? <Fact tone="ok">{copy.writable}</Fact> : null}
      {plan.free !== null ? <Fact tone="info">{copy.free(formatBytes(plan.free))}</Fact> : null}
      {plan.tasks.map((task) => (
        <Fact key={`${task.plugin}:${task.label}`} tone="warning">
          {copy.task(task.plugin, task.label, task.interruptible ? copy.paused : copy.waits)}
        </Fact>
      ))}
      {plan.blockers.map((blocker) => (
        <Fact key={blocker} tone="error">
          <ErrorText text={tildePath(blocker, home)} />
        </Fact>
      ))}
    </ul>
  )
}

function PlanDialog({
  dir,
  home,
  onClose,
  onOther,
}: {
  dir: string
  home: string | null
  onClose: () => void
  onOther: () => void
}) {
  const copy = useCopy(storageSettingsCopy)
  const [plan, setPlan] = useState<StoragePlan | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    planStorageMove(dir)
      .then((result) => {
        if (cancelled) return
        if (result.ok) setPlan(result.plan)
        else setError(result.error)
      })
      .catch((caught: Error) => {
        if (!cancelled) setError(caught.message)
      })
    return () => {
      cancelled = true
    }
  }, [dir])

  const go = async () => {
    setBusy(true)
    setError(null)
    try {
      const result = await changeStorageDir(dir)
      if (result.ok) onClose()
      else setError(result.error)
    } catch (caught) {
      setError((caught as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const blocked = !plan || plan.same || plan.blockers.length > 0
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogPopup className="sm:max-w-lg" data-storage-plan-dialog>
        <DialogHeader>
          <DialogTitle>{copy.planTitle}</DialogTitle>
        </DialogHeader>
        <DialogPanel className="flex flex-col gap-4">
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
            {plan?.from ? (
              <>
                <dt className="text-muted-foreground">{copy.from}</dt>
                <dd className="min-w-0">
                  <PathText path={tildePath(plan.from, home)} />
                </dd>
              </>
            ) : null}
            <dt className="text-muted-foreground">{copy.to}</dt>
            <dd className="min-w-0">
              <PathText path={tildePath(plan?.to ?? dir, home)} />
            </dd>
          </dl>
          {plan ? (
            <PlanFacts plan={plan} home={home} />
          ) : !error ? (
            <p className="flex items-center gap-2 text-muted-foreground text-sm">
              <Spinner className="size-4" aria-hidden="true" />
              {copy.reading}
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="text-destructive-foreground text-sm">
              <ErrorText text={error} />
            </p>
          ) : null}
        </DialogPanel>
        <DialogFooter>
          <Button variant="ghost" onClick={onOther} className="sm:me-auto">
            <FolderOpen aria-hidden="true" />
            {copy.other}
          </Button>
          <Button variant="outline" onClick={onClose}>
            {copy.cancel}
          </Button>
          <Button disabled={blocked || busy} onClick={() => void go()} data-storage-go>
            {busy ? <Spinner aria-hidden="true" /> : null}
            {plan && plan.files > 0 ? copy.move : copy.switch}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  )
}

function MoveProgress({ move, home }: { move: StorageMove; home: string | null }) {
  const copy = useCopy(storageSettingsCopy)
  const [deciding, setDeciding] = useState(false)
  const running = moveRunning(move)
  const fraction = moveFraction(move)
  const showBar = running || move.state === 'done'

  const decide = async (wait: boolean) => {
    setDeciding(true)
    try {
      await decideStorageWait(wait)
    } finally {
      setDeciding(false)
    }
  }

  return (
    <div className="space-y-2 px-4 py-4" data-storage-move={move.state}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        {running ? <Spinner className="size-4 text-muted-foreground" aria-hidden="true" /> : null}
        <span
          className={cn('font-medium', move.state === 'failed' ? 'text-destructive-foreground' : 'text-foreground')}
        >
          {moveLabel(move)}
        </span>
        <span className="min-w-0 text-muted-foreground text-xs">
          <PathText path={tildePath(move.from, home)} className="font-sans" /> →{' '}
          <PathText path={tildePath(move.to, home)} className="font-sans" />
        </span>
      </div>
      {showBar ? (
        <Progress value={Math.round(fraction * 100)} aria-label={moveLabel(move)}>
          <ProgressTrack>
            <ProgressIndicator className={move.state === 'done' ? 'bg-success' : undefined} />
          </ProgressTrack>
        </Progress>
      ) : null}
      {move.totalFiles > 0 ? (
        <p className="text-muted-foreground text-xs tabular-nums">
          {move.doneFiles} / {move.totalFiles} {copy.filesSep} {formatBytes(move.doneBytes)} /{' '}
          {formatBytes(move.totalBytes)}
          {running && move.current ? (
            <span className="ms-1">
              · <PathText path={move.current} className="font-sans" />
            </span>
          ) : null}
        </p>
      ) : null}
      {move.state === 'waiting' ? (
        <Alert variant="warning" data-storage-waiting>
          <TriangleAlert aria-hidden="true" />
          <AlertTitle className="font-normal">{copy.waitingFor}</AlertTitle>
          <AlertDescription>
            <ul className="list-disc ps-5 text-xs">
              {move.waitingFor.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            <div className="mt-2 flex gap-2">
              <Button size="sm" variant="outline" disabled={deciding} onClick={() => void decide(true)}>
                {copy.keepWaiting}
              </Button>
              <Button size="sm" variant="outline" disabled={deciding} onClick={() => void decide(false)}>
                {copy.stop}
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      ) : null}
      {move.error ? (
        <Alert variant="error">
          <CircleAlert aria-hidden="true" />
          <AlertTitle className="font-normal [overflow-wrap:anywhere]">
            <ErrorText text={move.error} />
          </AlertTitle>
        </Alert>
      ) : null}
    </div>
  )
}

function OldFilesRow({ old, home, disabled }: { old: StorageOldFiles; home: string | null; disabled: boolean }) {
  const copy = useCopy(storageSettingsCopy)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [leftovers, setLeftovers] = useState<string[]>([])

  const remove = async () => {
    setBusy(true)
    setError(null)
    try {
      const result = await removeOldStorage(old.dir)
      if (!result.ok) setError(result.error)
      else setLeftovers(result.leftovers)
    } catch (caught) {
      setError((caught as Error).message)
    } finally {
      setBusy(false)
      setConfirming(false)
    }
  }

  return (
    <SettingsRow
      data-storage-old={old.dir}
      title={copy.oldTitle(formatBytes(old.bytes))}
      description={<PathText path={tildePath(old.dir, home)} />}
      status={
        error || leftovers.length ? (
          <>
            {error ? (
              <p role="alert" className="text-destructive-foreground">
                <ErrorText text={error} />
              </p>
            ) : null}
            {leftovers.length ? (
              <div className="text-warning-foreground">
                <p>{copy.leftover}</p>
                <ul className="list-disc ps-5">
                  {leftovers.map((line) => (
                    <li key={line}>
                      <Pathed text={line} />
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </>
        ) : null
      }
      control={
        confirming ? (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setConfirming(false)} disabled={busy}>
              {copy.cancel}
            </Button>
            <Button variant="destructive" onClick={() => void remove()} disabled={busy} data-storage-old-confirm>
              {busy ? <Spinner aria-hidden="true" /> : null}
              {busy ? copy.removing : copy.confirmRemove}
            </Button>
          </div>
        ) : (
          <Button
            variant="outline"
            className="text-destructive-foreground"
            disabled={disabled}
            onClick={() => setConfirming(true)}
            data-storage-old-remove
          >
            {copy.removeOld}
          </Button>
        )
      }
    />
  )
}

function DirRow({
  status,
  home,
  onChange,
}: {
  status: StorageStatus
  home: string | null
  onChange: (dir: string | null) => void
}) {
  const copy = useCopy(storageSettingsCopy)
  const running = moveRunning(status.move)
  const isDefault = status.dir === status.defaultDir && !status.unreadable
  return (
    <SettingsRow
      data-storage-dir
      title={copy.storageDir}
      description={status.dir ? <PathText path={tildePath(status.dir, home)} /> : null}
      resetAction={
        isDefault || running ? null : (
          <SettingResetButton label={copy.storageDir} onClick={() => onChange(status.defaultDir)} />
        )
      }
      status={
        status.unreadable || status.free !== null || status.problem ? (
          <>
            {status.unreadable ? (
              <p role="alert" className="text-destructive-foreground" data-storage-unreadable>
                <ErrorText text={status.unreadable} />
              </p>
            ) : null}
            {status.free !== null ? (
              <p data-storage-free>
                {copy.freeSpace} <span className="text-foreground tabular-nums">{formatBytes(status.free)}</span>
              </p>
            ) : null}
            {status.problem ? <p className="text-warning-foreground">{status.problem}</p> : null}
          </>
        ) : null
      }
      control={
        <Button variant="outline" disabled={running} onClick={() => onChange(null)} data-storage-change>
          <FolderOpen aria-hidden="true" />
          {copy.change}
        </Button>
      }
    />
  )
}

export function StorageSettingsPanel({ snapshot }: { snapshot: SettingsSnapshot | null }) {
  const copy = useCopy(storageSettingsCopy)
  const { status } = useStorage()
  const list = useCachedProjectList()
  const home = list?.home ?? null
  const listed = list !== null
  const [planFor, setPlanFor] = useState<string | null>(null)

  useEffect(() => {
    if (!listed) void refreshProjectList().catch(() => {})
  }, [listed])

  if (!status) return null

  const pick = async () => {
    const dir = await openDirectoryPicker({
      title: copy.pickTitle,
      purpose: 'storage',
      confirmLabel: copy.next,
      start: status.dir ?? status.defaultDir,
      current: status.dir,
      defaultPath: status.defaultDir,
    })
    if (dir) setPlanFor(dir)
  }

  const platform = platformOfHome(home)
  const running = moveRunning(status.move)
  const newProjectsDir = snapshot?.settings.find((setting) => setting.key === CONSOLE_SETTINGS.newProjectsDir)
  return (
    <>
      <SettingsSection title={copy.folders}>
        <DirRow status={status} home={home} onChange={(dir) => (dir ? setPlanFor(dir) : void pick())} />
        {status.move ? <MoveProgress move={status.move} home={home} /> : null}
        {status.old.map((old) => (
          <OldFilesRow key={old.dir} old={old} home={home} disabled={running} />
        ))}
        {newProjectsDir ? <SettingFieldRow setting={newProjectsDir} /> : null}
      </SettingsSection>
      <SettingsSection title={copy.users}>
        {status.users.length === 0 ? (
          <p className="px-4 py-4 text-muted-foreground text-xs">{copy.noUsers}</p>
        ) : (
          status.users.map((user) => (
            <SettingsRow
              key={user.id}
              data-storage-user={user.id}
              title={localized(user.name)}
              description={
                status.dir ? (
                  <PathText path={tildePath(joinHostPath(status.dir, user.prefix.slice(0, -1), platform), home)} />
                ) : null
              }
            />
          ))
        )}
      </SettingsSection>
      {planFor ? (
        <PlanDialog
          key={planFor}
          dir={planFor}
          home={home}
          onClose={() => setPlanFor(null)}
          onOther={() => {
            setPlanFor(null)
            void pick()
          }}
        />
      ) : null}
    </>
  )
}
