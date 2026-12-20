import { assetScanCopy, IMPORT_SCAN_LIMIT, type ImportSkip, type ScanFile } from '@dfs/contracts'
import { Folder } from 'lucide-react'
import { type ReactNode, useMemo, useState } from 'react'
import { assetIntakeCopy } from '../copy/components/asset-intake'
import { type DeviceSelection, scanGroups } from '../lib/asset-scan'
import { formatBytes } from '../lib/byte-size'
import { useCopy } from '../lib/language'
import { desktopPaths, sourceSelections, storagePreference } from '../lib/source-selection'
import { PathText } from './path-text'
import { Button } from './ui/button'
import { Checkbox } from './ui/checkbox'

type FolderScan = { files: ScanFile[]; dir: string; skipped: ImportSkip[]; more: boolean }

export function useAssetScan(device: DeviceSelection | null, folder: FolderScan | null = null) {
  const [excluded, setExcluded] = useState(new Set<number>())
  const paths = useMemo(() => (device ? desktopPaths(device) : null), [device])
  const [choices, setChoices] = useState<Partial<Record<'folder' | 'loose', boolean>>>({})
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

  function plan() {
    const managed = modes.flatMap((m) => (m.external ? [] : m.indices))
    const selectedForLink = new Set(modes.flatMap((m) => (m.external ? m.indices : [])))
    const locations = files.map(({ rel }, i) =>
      folder ? { root: folder.dir, rel, loose: false } : (paths?.[i] ?? { root: '', rel, loose: true }),
    )

    return { managed, selections: sourceSelections(locations, selectedForLink) }
  }
  function remember() {
    for (const mode of modes)
      if (mode.available && choices[mode.type] !== undefined) storagePreference(mode.directory, mode.external)
  }
  return {
    files,
    paths,
    folders,
    selected,
    bytes,
    modes,
    external,
    skipped,
    plan,
    remember,
    setChoices,
    setExcluded,
    more: !!folder?.more || (external && selected.length > IMPORT_SCAN_LIMIT),
  }
}
export function AssetScan({
  scan,
  showRoot,
}: {
  scan: ReturnType<typeof useAssetScan>
  showRoot: (path: string) => ReactNode
}) {
  const { files, folders, setExcluded, modes, paths, setChoices, skipped } = scan
  const copy = useCopy(assetIntakeCopy)
  const messages = useCopy(assetScanCopy)
  return (
    <>
      {scan.more ? <p role="alert">{messages.limit}</p> : null}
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

      <div className="flex flex-col gap-2 border-t pt-3">
        {modes.map(({ type, external, available, size, indices }) => (
          <div key={type} className="flex flex-col gap-1">
            {paths && available
              ? [...new Set(indices.map((i) => paths[i]?.root))].map(
                  (root) =>
                    root && (
                      <div key={root} className="break-all text-muted-foreground text-xs">
                        {showRoot(root)}
                      </div>
                    ),
                )
              : null}
            {available ? (
              <div className="flex flex-wrap items-center gap-2" data-storage-mode>
                <span className="me-auto text-muted-foreground text-xs">
                  {modes.length > 1 ? copy[type] : copy.storage}
                </span>
                {[true, false].map((mode) => (
                  <Button
                    key={String(mode)}
                    size="sm"
                    variant={external === mode ? 'default' : 'outline'}
                    aria-pressed={external === mode}
                    onClick={() => setChoices((prev) => ({ ...prev, [type]: mode }))}
                  >
                    {mode ? copy.external : copy.managed}
                  </Button>
                ))}
              </div>
            ) : (
              <p className="text-muted-foreground text-xs">{copy.limited}</p>
            )}
            <p className="text-muted-foreground text-xs">{external ? copy.read : copy.copy(formatBytes(size))}</p>
          </div>
        ))}
      </div>
    </>
  )
}
