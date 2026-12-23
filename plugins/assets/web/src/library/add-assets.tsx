import { AssetScan, useAssetScan } from '@dfs/ui/components/asset-scan'
import { Button } from '@dfs/ui/components/ui/button'
import { CommandFooter } from '@dfs/ui/components/ui/command'
import { Input } from '@dfs/ui/components/ui/input'
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from '@dfs/ui/components/ui/select'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { assetIntakeCopy } from '@dfs/ui/copy/components/asset-intake'
import type { DeviceSelection } from '@dfs/ui/lib/asset-scan'
import { useCopy } from '@dfs/ui/lib/language'
import { FilePlus, Folder, FolderInput, Monitor, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { PathText } from '@/components/path-text'
import { associateAssets, browse, fetchDestinations, sourceAction, startImport } from '@/lib/api'
import { formatBytes } from '@/lib/format'
import { createProjectInHost, embedded, pickDirectoryInHost } from '@/lib/host'
import { uploadClient } from '@/lib/upload-client'
import type { BrowseResponse, ProjectRefName, RemoteMachineAssets } from '../../../shared/api'
import { addCopy } from '../copy/library/add'
import { importDialogCopy } from '../copy/library/import-dialog'
import { sourcesCopy } from '../copy/library/sources'
import { PaletteHeader, PalettePanel } from './palette'
import { remoteWho } from './remote-assets'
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
  const intake = useCopy(assetIntakeCopy)
  const [dir, setDir] = useState<string | null>(retryDir ?? null)
  const [typed, setTyped] = useState('')
  const [result, setResult] = useState<BrowseResponse | null>(null)
  const [target, setTarget] = useState(projectId)
  const [destinations, setDestinations] = useState<ProjectRefName[]>([])
  const [asked, setAsked] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    void asked
    if (!embedded || (!dir && !device && !ids)) return
    const controller = new AbortController()
    fetchDestinations(controller.signal)
      .then(setDestinations)
      .catch((e: Error) => {
        if (!controller.signal.aborted) setError(e.message)
      })
    return () => controller.abort()
  }, [dir, device, ids, asked])
  const words = useCopy(sourcesCopy)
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
  const scan = useAssetScan(device, folder)
  const { files, selected, bytes, external, setExcluded } = scan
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
      const { managed, selections } = scan.plan()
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
        await sourceAction({ action: 'link', projectId: target, selections })
      }
      scan.remember()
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
            {folder || device ? <AssetScan scan={scan} showRoot={(root) => <PathText path={root} />} /> : null}
            {ids || folder || device ? (
              <div className="flex flex-col gap-2">
                {ids && options.follow ? <p className="text-muted-foreground text-xs">{words.follow}</p> : null}
                {embedded ? (
                  <div className="flex items-center gap-2">
                    <Select
                      value={target ?? ''}
                      onValueChange={(v) => setTarget(v || null)}
                      onOpenChange={(open) => {
                        if (!open || destinations.length) return
                        setError('')
                        setAsked((n) => n + 1)
                      }}
                    >
                      <SelectTrigger aria-label={copy.target} className="min-w-0 flex-1">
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
                {target || ids ? <p className="text-muted-foreground text-xs">{intake.available}</p> : null}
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
            {intake.count(count)}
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
            disabled={!count || scan.more || (!!ids && !target)}
            loading={busy}
            onClick={submit}
            data-start-import
          >
            {ids ? copy.project : external ? copy.add : intake.managed}
          </Button>
        </CommandFooter>
      ) : null}
    </>
  )
}
