import { localized } from '@dfs/contracts'
import { ArrowUp, CircleAlert, Folder, FolderOpen, HardDrive, TriangleAlert } from 'lucide-react'
import { type KeyboardEvent, useEffect, useState } from 'react'
import { ErrorText } from '@/components/error-text'
import { Pathed, PathText } from '@/components/path-text'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Progress, ProgressIndicator, ProgressTrack } from '@/components/ui/progress'
import { Spinner } from '@/components/ui/spinner'
import { api } from '@/lib/api'
import { parentPath, withTrailingSeparator } from '@/lib/browse-path'
import { refreshProjectList, useCachedProjectList } from '@/lib/projects'
import { changeStorageDir, formatBytes, moveFraction, moveLabel, moveRunning, useStorage } from '@/lib/storage'
import { cn } from '@/lib/utils'
import type { BrowseResponse, StorageMove, StorageStatus } from '../../../../shared/api'
import { tildePath } from '../../../../shared/home-path'
import { storageSettingsCopy } from '../../copy/components/settings/storage-settings'
import { useCopy } from '../../lib/language'
import { SettingResetButton, SettingsRow, SettingsSection } from './settings-layout'

function DirBrowser({
  start,
  home,
  onPick,
  onClose,
}: {
  start: string
  home: string | null
  onPick: (dir: string) => void
  onClose: () => void
}) {
  const copy = useCopy(storageSettingsCopy)

  const [path, setPath] = useState(withTrailingSeparator(start))
  const [listing, setListing] = useState<BrowseResponse | null>(null)

  useEffect(() => {
    let cancelled = false
    setListing(null)
    api<BrowseResponse>(`/api/browse?path=${encodeURIComponent(path)}`)
      .then((result) => {
        if (!cancelled) setListing(result)
      })
      .catch((error: Error) => {
        if (!cancelled) setListing({ ok: false, error: error.message })
      })
    return () => {
      cancelled = true
    }
  }, [path])

  const dir = listing?.ok ? listing.dir : null
  const up = parentPath(path, dir)
  const blocked = listing?.ok ? listing.video : true
  return (
    <div className="mt-3 overflow-hidden rounded-xl border bg-background" data-storage-browser>
      <div className="flex min-h-9 flex-wrap items-center gap-2 border-b bg-muted/72 px-3 py-1">
        <FolderOpen className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <PathText path={dir ? tildePath(dir, home) : path} className="min-w-0 flex-1 text-foreground text-xs" />
        <div className="flex shrink-0 gap-1.5">
          <Button size="xs" variant="ghost" onClick={onClose}>
            {copy.collapse}
          </Button>
          <Button size="xs" disabled={!dir || blocked} onClick={() => dir && onPick(dir)} data-storage-pick>
            {copy.useFolder}
          </Button>
        </div>
      </div>
      {listing && !listing.ok ? (
        <p className="px-3 py-2 text-destructive-foreground text-xs">
          <ErrorText text={listing.error} />
        </p>
      ) : null}
      {listing?.ok && listing.video ? <p className="px-3 py-2 text-warning-foreground text-xs">{copy.noRepo}</p> : null}
      <ul className="m-0 max-h-64 list-none overflow-y-auto p-1">
        {up ? (
          <li>
            <button
              type="button"
              className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => setPath(up)}
            >
              <ArrowUp className="size-4 text-muted-foreground" aria-hidden="true" />
              ..
            </button>
          </li>
        ) : null}
        {listing === null ? (
          <li className="flex h-8 items-center gap-2 px-2 text-muted-foreground text-xs">
            <Spinner aria-hidden="true" className="size-3.5" />
            {copy.loading}
          </li>
        ) : null}
        {listing?.ok && listing.entries.length === 0 ? (
          <li className="px-2 py-1.5 text-muted-foreground text-xs">{copy.noSubfolders}</li>
        ) : null}
        {listing?.ok
          ? listing.entries.map((entry) => (
              <li key={entry.path}>
                <button
                  type="button"
                  className={cn(
                    'flex h-8 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring',
                    entry.video && 'text-muted-foreground',
                  )}
                  onClick={() => setPath(`${entry.path}/`)}
                >
                  <Folder className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                  {entry.video ? <span className="shrink-0 text-xs">{copy.videoRepo}</span> : null}
                </button>
              </li>
            ))
          : null}
      </ul>
    </div>
  )
}

function MoveProgress({ move, home }: { move: StorageMove; home: string | null }) {
  const copy = useCopy(storageSettingsCopy)

  const running = moveRunning(move)
  const fraction = moveFraction(move)
  const showBar = running || move.state === 'done'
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
      {move.error ? (
        <Alert variant="error">
          <CircleAlert aria-hidden="true" />
          <AlertTitle className="font-normal [overflow-wrap:anywhere]">
            <ErrorText text={move.error} />
          </AlertTitle>
        </Alert>
      ) : null}
      {move.leftovers.length ? (
        <Alert variant="warning" role="status">
          <TriangleAlert aria-hidden="true" />
          <AlertTitle className="font-normal">{copy.leftover}</AlertTitle>
          <AlertDescription>
            <ul className="list-disc ps-5 text-xs">
              {move.leftovers.map((line) => (
                <li key={line}>
                  <Pathed text={line} />
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}
    </div>
  )
}

function DirRow({ status, home }: { status: StorageStatus; home: string | null }) {
  const copy = useCopy(storageSettingsCopy)

  const shown = tildePath(status.dir, home)
  const [draft, setDraft] = useState(shown)
  const [editing, setEditing] = useState(false)
  const [browsing, setBrowsing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const running = moveRunning(status.move)

  useEffect(() => {
    if (!editing) setDraft(shown)
  }, [shown, editing])

  const submit = async (dir: string) => {
    setBusy(true)
    setError(null)
    try {
      const result = await changeStorageDir(dir)
      if (result.ok) {
        setEditing(false)
        setBrowsing(false)
      } else setError(result.error)
    } catch (caught) {
      setError((caught as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter' && draft.trim() && draft.trim() !== shown) {
      event.preventDefault()
      void submit(draft.trim())
    } else if (event.key === 'Escape') {
      setEditing(false)
      setDraft(shown)
      setError(null)
    }
  }

  const changed = draft.trim() !== '' && draft.trim() !== shown
  const isDefault = status.dir === status.defaultDir
  return (
    <SettingsRow
      data-storage-dir
      title={copy.storageDir}
      resetAction={
        isDefault || running ? null : (
          <SettingResetButton label={copy.storageDir} disabled={busy} onClick={() => void submit(status.defaultDir)} />
        )
      }
      status={
        <>
          {status.free !== null ? (
            <p data-storage-free>
              {copy.freeSpace} <span className="text-foreground tabular-nums">{formatBytes(status.free)}</span>
            </p>
          ) : null}
          {status.problem ? <p className="text-warning-foreground">{status.problem}</p> : null}
          {error ? (
            <p role="alert" className="text-destructive-foreground">
              <ErrorText text={error} />
            </p>
          ) : null}
        </>
      }
      control={
        <div className="flex w-full min-w-0 flex-col gap-2 @min-[32rem]/settings-row:w-96">
          <Input
            value={draft}
            disabled={running || busy}
            aria-label={copy.storageDir}
            aria-invalid={error !== null || undefined}
            spellCheck={false}
            autoComplete="off"
            className="font-mono text-xs sm:text-xs"
            onChange={(event) => {
              setEditing(true)
              setDraft(event.currentTarget.value)
            }}
            onKeyDown={onKeyDown}
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={running || busy} onClick={() => setBrowsing((open) => !open)}>
              <FolderOpen />
              {copy.browse}
            </Button>
            <Button disabled={!changed || running || busy} onClick={() => void submit(draft.trim())}>
              {busy ? <Spinner aria-hidden="true" /> : null}
              {busy ? copy.checking : copy.switchDir}
            </Button>
          </div>
        </div>
      }
    >
      {browsing ? (
        <DirBrowser
          start={draft.trim() || status.dir}
          home={home}
          onClose={() => setBrowsing(false)}
          onPick={(dir) => {
            setEditing(true)
            setDraft(tildePath(dir, home))
            setBrowsing(false)
            setError(null)
          }}
        />
      ) : null}
    </SettingsRow>
  )
}

export function StorageSettingsPanel() {
  const copy = useCopy(storageSettingsCopy)

  const { status } = useStorage()
  const list = useCachedProjectList()
  const home = list?.home ?? null
  const listed = list !== null

  useEffect(() => {
    if (!listed) void refreshProjectList().catch(() => {})
  }, [listed])

  if (!status) return null
  return (
    <>
      <SettingsSection
        title={copy.storage}
        icon={<HardDrive className="size-4 text-muted-foreground" aria-hidden="true" />}
      >
        <DirRow status={status} home={home} />
        {status.move ? <MoveProgress move={status.move} home={home} /> : null}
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
              description={<PathText path={tildePath(`${status.dir}/${user.prefix}`, home)} />}
            />
          ))
        )}
      </SettingsSection>
    </>
  )
}
