import { libraryShellCopy } from '@dfs/ui/copy/components/library'
import { useCopy } from '@dfs/ui/lib/language'
import { useWidth } from '@dfs/ui/lib/use-width'
import { cn } from '@dfs/ui/lib/utils'
import { Folder, FolderUp, HardDrive, Unplug } from 'lucide-react'
import { useRef, useState } from 'react'
import { KeptTail } from '@/components/kept-tail'
import type { SourceFolder } from '../../../shared/api'
import { folderListCopy } from '../copy/library/folder-list'
import { sourcesCopy } from '../copy/library/sources'
import { stripShown } from './folder-view'
import { splitFolderName } from './kept-tail'

const TILE_MIN = 168
const GAP = 8
const TILE =
  'relative flex h-9 min-w-0 cursor-pointer items-center gap-2 rounded-lg border px-2.5 text-start text-sm outline-none transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none max-sm:h-11'

export function FolderStrip({
  folders,
  offline,
  onOpen,
}: {
  folders: readonly SourceFolder[]
  offline: ReadonlySet<string>
  onOpen: (source: string, folder: string) => void
}) {
  const copy = useCopy(folderListCopy)
  const shell = useCopy(libraryShellCopy)
  const words = useCopy(sourcesCopy)
  const box = useRef<HTMLElement>(null)
  const [open, setOpen] = useState(false)
  const columns = Math.max(1, Math.floor((useWidth(box) + GAP) / (TILE_MIN + GAP)))
  const shown = stripShown(folders, columns, open)
  const rest = folders.length - shown.length
  return (
    <nav
      ref={box}
      aria-label={copy.folders}
      className="mx-4 mt-3 grid"
      style={{ gap: GAP, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      data-folder-strip
    >
      {shown.map(({ source, path, root, count }) => {
        const top = !path.includes('/')
        const name = path.slice(path.lastIndexOf('/') + 1)
        const gone = top && offline.has(source)
        const Icon = gone ? Unplug : top ? (root ? HardDrive : FolderUp) : Folder
        return (
          <button
            key={`${source}/${path}`}
            type="button"
            className={TILE}
            title={gone ? `${path} · ${words.offline}` : path}
            onClick={() => onOpen(source, path)}
            data-open-folder={path}
          >
            <Icon
              className={cn('size-4 shrink-0', gone ? 'text-warning-foreground' : 'text-muted-foreground')}
              aria-hidden="true"
            />
            <KeptTail parts={splitFolderName(name)} title={path} className="flex-1" />
            {gone ? <span className="sr-only">{words.offline}</span> : null}
            <span className="shrink-0 text-muted-foreground text-xs tabular-nums">{count}</span>
          </button>
        )
      })}
      {rest > 0 || open ? (
        <button
          type="button"
          aria-expanded={open}
          className={cn(TILE, 'justify-center border-transparent text-muted-foreground text-xs')}
          onClick={() => setOpen(!open)}
          data-more-folders
        >
          {open ? shell.less : shell.rest(rest)}
        </button>
      ) : null}
    </nav>
  )
}
