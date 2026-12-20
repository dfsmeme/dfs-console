import { Button } from '@dfs/ui/components/ui/button'
import { Checkbox } from '@dfs/ui/components/ui/checkbox'
import { CommandFooter } from '@dfs/ui/components/ui/command'
import { Input } from '@dfs/ui/components/ui/input'
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from '@dfs/ui/components/ui/select'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { useCopy } from '@dfs/ui/lib/language'
import { FilePlus, Folder, FolderInput, Monitor, Plus } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { PathText } from '@/components/path-text'
import { associateAssets, browse, fetchDestinations, sourceAction, startImport } from '@/lib/api'
import { formatBytes } from '@/lib/format'
import { createProjectInHost, embedded, pickDirectoryInHost } from '@/lib/host'
import { uploadClient } from '@/lib/upload-client'
import type { BrowseResponse, ProjectRefName, RemoteMachineAssets } from '../../../shared/api'
import { scanCopy } from '../../../shared/copy/scan'
import { addCopy } from '../copy/library/add'
import { importDialogCopy } from '../copy/library/import-dialog'
import { sourcesCopy } from '../copy/library/sources'
import { PaletteHeader, PalettePanel } from './palette'
import { remoteWho } from './remote-assets'
import { type DeviceSelection, scanGroups } from './scan'
import { desktopPaths, sourceSelections, storagePreference } from './source-selection'
export interface AddOptions {
  follow?: { source: string; folder: string }
  projectId: string | null
  device: DeviceSelection | null
  ids: string[] | null
  machines: RemoteMachineAssets[]
  onRemote: (id: string) => void
  onPick: (directory: boolean) => void
  onClose: () => void
}

export function AddAssets({
  options,
  onStarted,
  retryDir,
  importing,
}: {
  options: AddOptions
  onStarted: () => void
  importing: boolean
  retryDir?: string
}) {
  const { projectId, device, ids, machines, onRemote, onPick, onClose } = options
  const copy = useCopy(addCopy)
  const dialog = useCopy(importDialogCopy)
  const scan = useCopy(scanCopy)
  const [dir, setDir] = useState<string | null>(retryDir ?? null)
  const [typed, setTyped] = useState('')
  const [result, setResult] = useState<BrowseResponse | null>(null)
  const [target, setTarget] = useState(projectId)
  const [destinations, setDestinations] = useState<ProjectRefName[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [excluded, setExcluded] = useState(new Set<number>())
  useEffect(() => {
    if (!embedded || (!dir && !device && !ids)) return
    const controller = new AbortController()
    fetchDestinations(controller.signal)
      .then(setDestinations)
      .catch((e: Error) => {
        if (!controller.signal.aborted) setError(e.message)
      })
    return () => controller.abort()
  }, [dir, device, ids])
  const words = useCopy(sourcesCopy)
  const paths = useMemo(() => (device ? desktopPaths(device) : null), [device])
  const [choices, setChoices] = useState<Partial<Record<'folder' | 'loose', boolean>>>({})
  const current = destinations.find((p) => p.id === target)
  useEffect(() => {
    if (!dir) return
    const controller = new AbortController()
    browse(dir, controller.signal)
      .then((response) => {
        if (!controller.signal.aborted) setResult(response)
      })
      .catch((e: Error) => {
        if (!controller.signal.aborted) setError(e.message)
      })
    return () => controller.abort()
  }, [dir])
  const folder = result?.ok ? result : null
  const files = useMemo(
    () =>
      device
        ? device.files.map(({ file, folderPath }) => ({ rel: folderPath ?? file.name, size: file.size }))
        : (folder?.files ?? []),
    [device, folder],
  )
  const { folders, selected, bytes } = useMemo(() => scanGroups(files, excluded), [files, excluded])
  const modes = useMemo(
    () =>
      (['folder', 'loose'] as const).flatMap((type) => {
        const directory = type === 'folder'
        const indices = selected.filter((i) => (!device || !!device.files[i].folderPath) === directory)
        if (!indices.length) return []
        const available = !device || indices.every((i) => paths?.[i])
        const external = available && (choices[type] ?? storagePreference(directory))
        return [
          { type, directory, indices, available, external, size: indices.reduce((sum, i) => sum + files[i].size, 0) },
        ]
      }),
    [choices, device, files, paths, selected],
  )
  const external = modes.some((mode) => mode.external)
  const skipped = device?.skipped ?? folder?.skipped ?? []
  const count = ids?.length ?? selected.length
  const run = async (action: () => Promise<void>) => {
    setError('')
    setBusy(true)
    try {
      await action()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const submit = () =>
    run(async () => {
      if (target && embedded && !ids && !(await fetchDestinations()).some((p) => p.id === target))
        throw new Error(copy.failed)
      if (ids) {
        if (!target || !(await associateAssets(ids, target, options.follow)).ok) throw new Error(copy.failed)
        toastManager.add({ type: 'success', title: copy.linked, description: current?.name ?? copy.current })
        onClose()
        return
      }
      const managed = modes.flatMap((m) => (m.external ? [] : m.indices))
      if (managed.length) {
        if (device)
          await uploadClient.submit(
            managed.map((i) => device.files[i]),
            { kind: 'library', projectId: target, availableOnly: true },
          )
        else if (folder) {
          const reply = await startImport(
            folder.dir,
            target,
            managed.map((i) => files[i].rel),
          )
          if (!reply.ok) throw new Error(reply.error)
        }
      }
      if (external) {
        const selectedForLink = new Set(modes.flatMap((m) => (m.external ? m.indices : [])))
        const locations = files.map(({ rel }, i) =>
          folder ? { root: folder.dir, rel, loose: false } : (paths?.[i] ?? { root: '', rel, loose: true }),
        )
        await sourceAction({
          action: 'link',
          projectId: target,
          selections: sourceSelections(locations, selectedForLink),
        })
      }
      for (const mode of modes)
        if (mode.available && choices[mode.type] !== undefined) storagePreference(mode.directory, mode.external)
      if (external || folder) onStarted()
      else onClose()
    })
  const chooseHost = () =>
    run(async () => {
      const path = await pickDirectoryInHost({ purpose: 'read', title: copy.folder, confirmLabel: dialog.next })
      if (path) setDir(path)
    })
  const title = ids ? copy.associate : copy.title
  const choosing = !device && !dir && !ids
  return (
    <>
      <PaletteHeader title={title} description={dir ? <PathText path={dir} /> : undefined} />
      <PalettePanel panelClassName="max-h-[min(65svh,35rem)]" className="flex flex-col gap-3 p-4">
        {choosing ? (
          <div className="flex flex-col gap-1">
            <div className="text-muted-foreground text-xs">{copy.device}</div>
            {'webkitdirectory' in document.createElement('input') ? (
              <Button className="justify-start" variant="ghost" onClick={() => onPick(true)} data-open-upload-folder>
                <Folder />
                {copy.folder}
              </Button>
            ) : null}
            <Button className="justify-start" variant="ghost" onClick={() => onPick(false)} data-open-upload>
              <FilePlus />
              {copy.files}
            </Button>
            {importing ? null : (
              <>
                <div className="mt-2 border-t pt-3 text-muted-foreground text-xs">{copy.host}</div>
                {embedded ? (
                  <Button
                    className="justify-start"
                    variant="ghost"
                    loading={busy}
                    onClick={chooseHost}
                    data-open-import
                  >
                    <FolderInput />
                    {copy.folder}
                  </Button>
                ) : (
                  <form
                    className="flex items-center gap-2"
                    onSubmit={(e) => {
                      e.preventDefault()
                      if (typed.trim()) setDir(typed.trim())
                    }}
                  >
                    <Input
                      aria-label={dialog.folderPath}
                      placeholder={dialog.placeholder}
                      value={typed}
                      onChange={(e) => setTyped(e.currentTarget.value)}
                    />
                    <Button type="submit" variant="outline" disabled={!typed.trim()}>
                      {dialog.next}
                    </Button>
                  </form>
                )}
              </>
            )}
            {machines.length ? (
              <>
                <div className="mt-2 border-t pt-3 text-muted-foreground text-xs">{copy.remote}</div>
                {machines.map((m) => (
                  <Button className="justify-start" key={m.machine} variant="ghost" onClick={() => onRemote(m.machine)}>
                    <Monitor />
                    {remoteWho(m, machines).label}
                  </Button>
                ))}
              </>
            ) : null}
          </div>
        ) : (
          <>
            {dir && !result && !error ? (
              <div className="flex gap-2">
                <Spinner />
                {dialog.reading}
              </div>
            ) : null}
            {result && !result.ok ? <p role="alert">{result.error}</p> : null}
            {folder?.more ? <p role="alert">{scan.limit}</p> : null}
            {folder || device ? (
              <div className="flex flex-col gap-1">
                {files.length === 1 ? <PathText path={files[0].rel} /> : null}
                {!files.length ? <p>{copy.empty}</p> : null}
                {folders.map(([path, group]) => (
                  <label
                    htmlFor={`pick-${path}`}
                    key={path}
                    className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted"
                    style={{ paddingInlineStart: 8 + Math.min(path.split('/').length - 1, 6) * 16 }}
                  >
                    <Checkbox
                      id={`pick-${path}`}
                      checked={group.selected === group.indices.length}
                      indeterminate={group.selected > 0 && group.selected < group.indices.length}
                      onCheckedChange={(checked) =>
                        setExcluded((prev) => {
                          const next = new Set(prev)
                          for (const index of group.indices)
                            if (checked) next.delete(index)
                            else next.add(index)
                          return next
                        })
                      }
                      aria-label={path || copy.loose}
                    />
                    {path ? <Folder className="size-4 shrink-0 text-muted-foreground" /> : null}
                    <span className="min-w-0 flex-1 truncate" title={path}>
                      {path.split('/').at(-1) || copy.loose}
                    </span>
                    <span className="shrink-0 text-muted-foreground text-xs tabular-nums">
                      {group.indices.length} · {formatBytes(group.bytes)}
                    </span>
                  </label>
                ))}
                {skipped.length ? (
                  <details className="text-muted-foreground text-xs">
                    <summary className="cursor-pointer py-2">
                      {copy.skipped} · {skipped.length}
                    </summary>
                    {skipped.map((item) => (
                      <div className="break-all py-0.5" key={`${item.reason}:${item.path}`}>
                        {item.path} · {item.reason}
                      </div>
                    ))}
                  </details>
                ) : null}
              </div>
            ) : null}
            {ids || folder || device ? (
              <div className="flex flex-col gap-2 border-t pt-3">
                {ids ? (
                  options.follow ? (
                    <p className="text-muted-foreground text-xs">{words.follow}</p>
                  ) : null
                ) : (
                  modes.map(({ type, external, available, size, indices }) => (
                    <div key={type} className="flex flex-col gap-1">
                      {paths && available
                        ? [...new Set(indices.map((i) => paths[i]?.root))].map(
                            (root) =>
                              root && (
                                <div key={root} className="break-all text-muted-foreground text-xs">
                                  <PathText path={root} />
                                </div>
                              ),
                          )
                        : null}
                      {available ? (
                        <div className="flex flex-wrap items-center gap-2" data-storage-mode>
                          <span className="me-auto text-muted-foreground text-xs">
                            {modes.length > 1 ? copy[type] : words.storage}
                          </span>
                          {[true, false].map((mode) => (
                            <Button
                              key={String(mode)}
                              size="sm"
                              variant={external === mode ? 'default' : 'outline'}
                              aria-pressed={external === mode}
                              onClick={() => setChoices((prev) => ({ ...prev, [type]: mode }))}
                            >
                              {mode ? words.external : words.managed}
                            </Button>
                          ))}
                        </div>
                      ) : (
                        <p className="text-muted-foreground text-xs">{words.limited}</p>
                      )}
                      <p className="text-muted-foreground text-xs">
                        {external ? words.read : words.copy(formatBytes(size))}
                      </p>
                    </div>
                  ))
                )}
                {embedded ? (
                  <div className="flex items-center gap-2">
                    <Select value={target ?? ''} onValueChange={(v) => setTarget(v || null)}>
                      <SelectTrigger aria-label={copy.project} className="min-w-0 flex-1">
                        <SelectValue>
                          {current?.name ?? (target ? copy.current : ids ? copy.choose : copy.only)}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectPopup>
                        {!ids ? <SelectItem value="">{copy.only}</SelectItem> : null}
                        {destinations.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.name}
                            {p.dir ? ` · ${p.dir}` : ''}
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          const project = await createProjectInHost()
                          if (project) {
                            setDestinations((prev) => [project, ...prev.filter((p) => p.id !== project.id)])
                            setTarget(project.id)
                          }
                        })
                      }
                    >
                      <Plus />
                      {copy.newProject}
                    </Button>
                  </div>
                ) : null}
                {target || ids ? <p className="text-muted-foreground text-xs">{copy.available}</p> : null}
              </div>
            ) : null}
          </>
        )}
        {error ? (
          <p role="alert" className="break-words text-destructive-foreground">
            {error}
          </p>
        ) : null}
      </PalettePanel>
      {!choosing ? (
        <CommandFooter className="flex-wrap gap-2">
          <span className="me-auto text-muted-foreground text-xs tabular-nums" data-scan-count>
            {copy.count(count)}
            {ids ? null : ` · ${formatBytes(bytes)}`}
          </span>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => {
              if (ids || device) return onClose()
              setDir(null)
              setResult(null)
              setError('')
              setExcluded(new Set())
            }}
          >
            {device || ids ? copy.cancel : copy.back}
          </Button>
          <Button
            disabled={!count || folder?.more || (!!ids && !target)}
            loading={busy}
            onClick={submit}
            data-start-import
          >
            {ids ? copy.project : external ? copy.add : words.managed}
          </Button>
        </CommandFooter>
      ) : null}
    </>
  )
}
