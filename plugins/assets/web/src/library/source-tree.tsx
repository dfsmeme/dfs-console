import { IconAction } from '@dfs/ui/components/icon-action'
import { LibraryNavFold, LibraryNavGroup, LibraryNavItem } from '@dfs/ui/components/library-nav'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { ChevronDown, ChevronRight, FolderUp, HardDrive, Unplug } from 'lucide-react'
import { useMemo, useState } from 'react'
import { KeptTail } from '@/components/kept-tail'
import type { ViewState } from '@/lib/view-state'
import type { SourceFolder } from '../../../shared/api'
import { addCopy } from '../copy/library/add'
import { sourcesCopy } from '../copy/library/sources'
import { diskPath } from './folder-view'
import { splitFolderName } from './kept-tail'

const FOLDER_ROW =
  'flex h-8 w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg ps-1.5 pe-2.5 text-start text-sm outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring max-sm:h-11'

function FolderRow({
  label,
  title,
  count,
  active,
  path,
  onSelect,
}: {
  label: string
  title: string
  count: number
  active: boolean
  path: string
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      title={title}
      onClick={onSelect}
      className={cn(FOLDER_ROW, active && 'bg-accent font-medium hover:bg-accent')}
      data-source-folder={path}
    >
      <KeptTail parts={splitFolderName(label)} title={title} className="flex-1" />
      <span className="shrink-0 font-normal text-muted-foreground text-xs tabular-nums">{count}</span>
    </button>
  )
}

export function SourceTree({
  folders,
  offline,
  state,
  onChange,
}: {
  folders: readonly SourceFolder[]
  offline: ReadonlySet<string>
  state: ViewState
  onChange: (patch: Partial<ViewState>) => void
}) {
  const copy = useCopy(addCopy)
  const words = useCopy(sourcesCopy)
  const [expanded, setExpanded] = useState(new Map<string, boolean>())
  const tree = useMemo(() => {
    const branches = new Map<string, SourceFolder[]>()
    for (const entry of folders) {
      const slash = entry.path.lastIndexOf('/')
      const parent = slash < 0 ? '' : `${entry.source}/${entry.path.slice(0, slash)}`
      const children = branches.get(parent)
      if (children) children.push(entry)
      else branches.set(parent, [entry])
    }
    return branches
  }, [folders])
  const holds = ({ source, path }: SourceFolder) => source === state.source && `${state.folder}/`.startsWith(`${path}/`)
  const render = (entry: SourceFolder): React.ReactNode => {
    const { source, path, root, count } = entry
    const key = `${source}/${path}`
    const label = path.split('/').at(-1) ?? path
    const children = tree.get(key)
    const active = source === state.source && path === state.folder
    const open = expanded.get(key) ?? holds(entry)
    const top = !path.includes('/')
    const gone = top && offline.has(source)
    const title = [root ? diskPath(entry) : `${copy.device} · ${path}`, gone ? words.offline : null]
      .filter(Boolean)
      .join(' · ')
    const select = () => {
      if (children) setExpanded((prev) => new Map(prev).set(key, true))
      onChange({ source: active ? null : source, folder: active ? null : path, asset: null })
    }
    return (
      <div key={key}>
        <div className="flex min-w-0 items-center">
          {children ? (
            <IconAction
              size="icon-xs"
              label={`${copy.expand} ${label}`}
              aria-expanded={open}
              onClick={() => setExpanded((prev) => new Map(prev).set(key, !open))}
            >
              {open ? <ChevronDown /> : <ChevronRight />}
            </IconAction>
          ) : (
            <span className="w-6 shrink-0 max-sm:w-7" />
          )}
          <div className="min-w-0 flex-1">
            {top ? (
              <LibraryNavItem
                label={label}
                icon={gone ? Unplug : root ? HardDrive : FolderUp}
                title={title}
                count={count}
                active={active}
                attrs={{ 'data-source-folder': path }}
                onSelect={select}
              />
            ) : (
              <FolderRow label={label} title={title} count={count} active={active} path={path} onSelect={select} />
            )}
          </div>
        </div>
        {children && open ? (
          <div className={cn('border-s', top ? 'ms-3' : 'ms-2')}>
            <LibraryNavFold items={children} limit={8} isActive={holds}>
              {render}
            </LibraryNavFold>
          </div>
        ) : null}
      </div>
    )
  }
  return (
    <LibraryNavGroup title={copy.sources} testId="sources">
      <LibraryNavFold items={tree.get('') ?? []} limit={6} isActive={holds}>
        {render}
      </LibraryNavFold>
    </LibraryNavGroup>
  )
}
