import { ASSET_API, type ProjectAssetChoice, type ProjectAssetOptions } from '@dfs/contracts'
import { AssetScan, useAssetScan } from '@dfs/ui/components/asset-scan'
import { Button } from '@dfs/ui/components/ui/button'
import { Checkbox } from '@dfs/ui/components/ui/checkbox'
import { Input } from '@dfs/ui/components/ui/input'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { assetIntakeCopy } from '@dfs/ui/copy/components/asset-intake'
import { type DeviceSelection, droppedAssets } from '@dfs/ui/lib/asset-scan'
import { formatBytes } from '@dfs/ui/lib/byte-size'
import { isFileDrag } from '@dfs/ui/lib/file-drop-guard'
import { File, Folder, FolderInput, Images, X } from 'lucide-react'
import { type DragEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { api } from '@/lib/api'
import { uploadCenter } from '@/lib/uploads/center'
import { ensureLibraryRunning, libraryUrl } from '@/lib/uploads/library'
import { tildePath } from '../../../../shared/home-path'
import { projectAssetsCopy } from '../../copy/components/projects/project-assets'
import { useCopy } from '../../lib/language'

export function ProjectDrop({
  children,
  onDrop,
  page = false,
}: {
  children: ReactNode
  onDrop?: (scan: Promise<DeviceSelection>) => void
  page?: boolean
}) {
  const copy = useCopy(projectAssetsCopy)
  const [active, setActive] = useState(false)
  const over = (e: DragEvent) => {
    if (!onDrop || !isFileDrag(e.dataTransfer.types)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
    setActive(true)
  }
  const handlers = {
    onDragOver: over,
    onDragEnter: over,
    onDragLeave(e: DragEvent) {
      if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setActive(false)
    },
    onDrop(e: DragEvent) {
      setActive(false)
      if (!onDrop || !isFileDrag(e.dataTransfer.types)) return
      e.preventDefault()
      onDrop(droppedAssets(e.dataTransfer))
    },
  }
  return (
    <div className={page ? 'relative h-full' : 'contents'} {...handlers}>
      {children}
      {active ? (
        <div className="pointer-events-none absolute inset-2 z-40 flex items-center justify-center rounded-xl border-2 border-foreground/24 border-dashed bg-background/90 text-sm">
          {page ? copy.create : copy.drop}
        </div>
      ) : null}
    </div>
  )
}

function keyOf(item: ProjectAssetChoice) {
  return 'id' in item ? item.id : JSON.stringify([item.source, item.folder])
}

function Choice({ item, home }: { item: ProjectAssetChoice; home: string | null }) {
  const copy = useCopy(projectAssetsCopy)
  const directory = 'folder' in item
  const Icon = directory ? Folder : File
  return (
    <>
      <Icon className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 break-all">
        {directory ? item.folder : item.name}
        <span className="block text-muted-foreground text-xs">
          {directory ? tildePath(item.root, home) : item.folderPath === item.name ? null : item.folderPath}
        </span>
      </span>
      {directory ? (
        <span className="max-w-24 text-end text-muted-foreground text-xs">
          {item.follow ? `${copy.following} · ` : null}
          {item.count}
        </span>
      ) : null}
    </>
  )
}

function LibraryChoices({
  selected,
  home,
  toggle,
}: {
  home: string | null
  selected: Map<string, ProjectAssetChoice>
  toggle: (item: ProjectAssetChoice) => void
}) {
  const copy = useCopy(projectAssetsCopy)
  const [query, setQuery] = useState('')
  const [offset, setOffset] = useState(0)
  const [rows, setRows] = useState<ProjectAssetChoice[]>([])
  const [busy, setBusy] = useState(true)
  const [more, setMore] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    setBusy(true)
    setError('')
    const timer = setTimeout(async () => {
      try {
        await ensureLibraryRunning()
        if (!active) return
        const params = new URLSearchParams({ q: query, offset: String(offset) })
        const result = await api<ProjectAssetOptions>(libraryUrl(`${ASSET_API.projectOptions}?${params}`))
        if (!active) return
        setRows((prev) => (offset ? [...prev, ...result.choices] : result.choices))
        setMore(result.more)
      } catch (e) {
        if (active) setError((e as Error).message)
      } finally {
        if (active) setBusy(false)
      }
    }, 150)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [query, offset])
  return (
    <div className="space-y-2">
      <Input
        type="search"
        value={query}
        aria-label={copy.search}
        placeholder={copy.search}
        onChange={(e) => {
          setRows([])
          setOffset(0)
          setQuery(e.target.value)
        }}
      />
      <div className="max-h-48 overflow-y-auto overscroll-contain">
        {rows.map((item) => (
          <label
            key={keyOf(item)}
            htmlFor={`library-${keyOf(item)}`}
            className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted"
          >
            <Checkbox
              id={`library-${keyOf(item)}`}
              checked={selected.has(keyOf(item))}
              onCheckedChange={() => toggle(item)}
            />
            <Choice home={home} item={item} />
          </label>
        ))}
        {error ? (
          <p role="alert" className="text-destructive-foreground">
            {error}
          </p>
        ) : busy ? (
          <p>{copy.reading}</p>
        ) : more ? (
          <Button size="sm" variant="ghost" onClick={() => setOffset(rows.length)}>
            {copy.more}
          </Button>
        ) : !rows.length ? (
          <p>{copy.none}</p>
        ) : null}
      </div>
    </div>
  )
}

export function useProjectAssets(
  home: string | null,
  initial: Promise<DeviceSelection> | undefined,
  suggest: (folder: string) => void,
) {
  const copy = useCopy(projectAssetsCopy)
  const intake = useCopy(assetIntakeCopy)
  const [reading, setReading] = useState(!!initial)
  const [failure, setFailure] = useState('')
  const [device, setDevice] = useState<DeviceSelection | null>(null)
  const [picked, setPicked] = useState(new Map<string, ProjectAssetChoice>())
  const [open, setOpen] = useState(false)
  const scan = useAssetScan(device)
  const pending = useRef<Array<() => Promise<void>> | null>(null)
  const section = useRef<HTMLDivElement>(null)
  const read = async (task: Promise<DeviceSelection>) => {
    setReading(true)
    setFailure('')
    try {
      const next = await task
      const folder = next.files.find((f) => f.folderPath)?.folderPath?.split('/')[0]
      if (folder) suggest(folder)
      setDevice((prev) =>
        prev ? { files: [...prev.files, ...next.files], skipped: [...prev.skipped, ...next.skipped] } : next,
      )
    } catch (e) {
      setFailure((e as Error).message)
    } finally {
      setReading(false)
    }
  }
  const start = useRef<typeof read | null>(read)
  useEffect(() => {
    if (initial && start.current) {
      void start.current(initial)
      start.current = null
    }
  }, [initial])
  useEffect(() => {
    if ((device && !initial) || open) section.current?.scrollIntoView({ block: 'nearest' })
  }, [device, open, initial])
  const toggle = (item: ProjectAssetChoice) => {
    const next = new Map(picked)
    const key = keyOf(item)
    if (!next.delete(key)) {
      next.set(key, item)
      if ('folder' in item) suggest(item.folder.split('/').at(-1) ?? '')
    }
    setPicked(next)
  }
  const submit = async (projectId: string) => {
    if (!picked.size && !device) return
    await ensureLibraryRunning()
    if (!pending.current) {
      const tasks: Array<() => Promise<void>> = []
      const post = async (path: string, body: object) => {
        const result = await api<{ ok: boolean; error?: string }>(libraryUrl(path), {
          method: 'POST',
          body: { ...body, projectId },
        })
        if (!result?.ok) throw new Error(result?.error || copy.changed)
      }
      const ids: string[] = []
      for (const item of picked.values()) {
        if ('id' in item) ids.push(item.id)
        else tasks.push(() => post(ASSET_API.associate, { directory: item }))
      }
      if (ids.length) tasks.push(() => post(ASSET_API.associate, { ids }))
      const { managed, selections } = scan.plan()
      if (device && managed.length)
        tasks.push(async () => {
          await uploadCenter.submit(
            managed.map((i) => device.files[i]),
            { kind: 'library', projectId, availableOnly: true },
          )
        })
      if (selections.length)
        tasks.push(async () => {
          await post(ASSET_API.sources, { action: 'link', selections })
          toastManager.add({ type: 'success', title: copy.started })
        })
      pending.current = tasks
    }
    while (pending.current.length) {
      await pending.current[0]()
      pending.current.shift()
    }
    scan.remember()
  }
  const clear = () => {
    setDevice(null)
    setFailure('')
    scan.setExcluded(new Set())
    scan.setChoices({})
  }
  const content = (
    <div ref={section} className="flex min-w-0 flex-col gap-2 text-sm" data-project-assets>
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed p-2">
        <FolderInput className="size-4 text-muted-foreground" />
        <span className="me-auto text-muted-foreground">{reading ? copy.reading : copy.drop}</span>
        <Button variant="outline" size="sm" aria-expanded={open} onClick={() => setOpen(!open)} data-pick-library>
          <Images />
          {open ? copy.done : copy.library}
          {picked.size ? ` · ${picked.size}` : null}
        </Button>
      </div>
      {open ? <LibraryChoices home={home} selected={picked} toggle={toggle} /> : null}
      {!open
        ? [...picked.values()].map((item) => (
            <div key={keyOf(item)} className="flex items-center gap-2">
              <Choice home={home} item={item} />
              <Button size="icon-xs" variant="ghost" aria-label={copy.remove} onClick={() => toggle(item)}>
                <X />
              </Button>
            </div>
          ))
        : null}
      {failure ? (
        <p role="alert" className="break-all text-destructive-foreground">
          {failure}
        </p>
      ) : null}
      {device || failure ? (
        <div className="flex flex-wrap items-center justify-between gap-1">
          <span>
            {intake.count(scan.selected.length)} · {formatBytes(scan.bytes)}
          </span>
          <Button variant="ghost" size="sm" onClick={clear} disabled={reading}>
            <X />
            {copy.clear}
          </Button>
        </div>
      ) : null}
      {device ? <AssetScan scan={scan} showRoot={(root) => tildePath(root, home)} /> : null}
      {picked.size || device ? <p className="text-muted-foreground text-xs">{intake.available}</p> : null}
    </div>
  )
  return {
    content,
    submit,
    read,
    reading,
    blocked: reading || !!failure || scan.more || (!!device && !scan.selected.length),
  }
}
