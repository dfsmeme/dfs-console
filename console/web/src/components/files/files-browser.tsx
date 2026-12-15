import { FILE_KINDS, fileKindOf, PROJECT_FILE_DRAG_TYPE, projectFileDragData, sourceKey } from '@dfs/contracts'
import { FileKindIcon } from '@dfs/ui/components/file-kind-icon'
import { Button } from '@dfs/ui/components/ui/button'
import { Input } from '@dfs/ui/components/ui/input'
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from '@dfs/ui/components/ui/menu'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { formatBytes } from '@dfs/ui/lib/byte-size'
import { cn } from '@dfs/ui/lib/utils'
import {
  Bookmark,
  ChevronRight,
  CircleDot,
  Copy,
  Download,
  Ellipsis,
  ExternalLink,
  Eye,
  Link2,
  ListFilter,
  type LucideIcon,
  MessageSquarePlus,
  Pencil,
  RotateCw,
  Search,
  SquareArrowOutUpRight,
  Trash2,
  X,
} from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  copyWithToast,
  ItemMenu,
  ItemMenuGroups,
  type ItemMenuState,
  ItemMenuTitle,
  MENU_ROW_CLASS,
  useItemMenu,
} from '@/components/item-menu'
import { BookmarkToggle } from '@/components/items/bookmark-toggle'
import { pluginIcon } from '@/components/plugin-icon'
import { useShell } from '@/components/shell/shell-context'
import { type MenuGroups, menuEntry } from '@/lib/context-menu'
import { formatDate, formatRelative } from '@/lib/format'
import { runFileAction, usePluginFileActions } from '@/lib/plugin-file-actions'
import { downloadUrl, fetchList, markAllSeen, rawUrl, searchFiles } from '@/lib/project-files/api'
import { useFilesLive } from '@/lib/project-files/live'
import { openProjectFile, projectFileOpenRequest } from '@/lib/project-files/open'
import {
  ancestorDirs,
  type DirState,
  entryMark,
  type FileSort,
  type KindFilter,
  readExpanded,
  rowKey,
  type TreeRow,
  totalMarks,
  treeRows,
  writeExpanded,
} from '@/lib/project-files/tree'
import { fileSource, setBookmarkWithToast, useBookmarked } from '@/lib/project-items'
import { useProjectEntry } from '@/lib/project-plugins'
import { useThreads } from '@/lib/threads'
import type { ViewDelivery } from '@/lib/work-panel'
import type { FileEntry, FileMark } from '../../../../shared/project-files'
import { FILES_DIR_PARAM, FILES_PATH_PARAM, SCAN_LIMIT } from '../../../../shared/project-files'
import { rawFileType } from '../../../../shared/raw-files'
import { fileActionsCopy } from '../../copy/components/files/file-actions'
import { filesBrowserCopy } from '../../copy/components/files/files-browser'
import { itemsCopy } from '../../copy/components/items/items'
import { useFileActions } from './file-actions'

type FilesBrowserCopy = (typeof filesBrowserCopy)['zh']

import { useCopy } from '../../lib/language'

export const FILE_MENU_ATTR = 'data-file-menu'
const RELOAD_GAP_MS = 2000
const POLLING_RELIST_MS = 30_000
const PREVIEW_MIN_WIDTH = 720

type Mode = 'page' | 'panel'
type FileAction =
  | 'open'
  | 'copy-path'
  | 'download'
  | 'open-raw'
  | 'mark-seen'
  | 'rename'
  | 'delete'
  | 'refer'
  | 'bookmark'

export interface PickMods {
  toggle: boolean
  range: boolean
}

const NO_MODS: PickMods = { toggle: false, range: false }

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

function useWidth(ref: React.RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const element = ref.current
    if (!element) return
    const observer = new ResizeObserver(() => setWidth(element.clientWidth))
    observer.observe(element)
    setWidth(element.clientWidth)
    return () => observer.disconnect()
  }, [ref])
  return width
}

function paramsOf(delivery: ViewDelivery | null | undefined) {
  if (!delivery?.params) return null
  const params = new URLSearchParams(delivery.params)
  const dir = params.get(FILES_DIR_PARAM)
  const path = params.get(FILES_PATH_PARAM)
  return dir === null && path === null ? null : { dir, path, nonce: delivery.nonce }
}

function useDirs(projectId: string) {
  const [dirs, setDirs] = useState<ReadonlyMap<string, DirState>>(new Map())
  const loadedAt = useRef(new Map<string, number>())
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  const load = useCallback(
    (dir: string, quiet = false, force = false) => {
      const now = Date.now()
      const last = loadedAt.current.get(dir) ?? 0
      if (quiet && !force && now - last < RELOAD_GAP_MS) {
        if (!timers.current.has(dir))
          timers.current.set(
            dir,
            setTimeout(
              () => {
                timers.current.delete(dir)
                load(dir, true)
              },
              RELOAD_GAP_MS - (now - last),
            ),
          )
        return
      }
      loadedAt.current.set(dir, now)
      if (!quiet) setDirs((current) => new Map(current).set(dir, { kind: 'loading' }))
      fetchList(projectId, dir).then(
        (list) => setDirs((current) => new Map(current).set(dir, { kind: 'ready', list })),
        (error) => {
          if (quiet) return
          setDirs((current) => new Map(current).set(dir, { kind: 'failed', error: errorText(error) }))
        },
      )
    },
    [projectId],
  )
  useEffect(() => {
    const pending = timers.current
    return () => {
      for (const timer of pending.values()) clearTimeout(timer)
      pending.clear()
    }
  }, [])
  return { dirs, load }
}

function useTurnEnded(projectId: string, onEnded: () => void) {
  const { threads } = useThreads()
  const running = threads?.some((thread) => thread.projectId === projectId && thread.state === 'running') ?? false
  const before = useRef(running)
  const latest = useRef(onEnded)
  latest.current = onEnded
  useEffect(() => {
    if (before.current && !running) latest.current()
    before.current = running
  }, [running])
}

export function FilesBrowser({
  projectId,
  mode,
  owner,
  visible,
  delivery,
  leading,
  threadId = null,
}: {
  projectId: string
  mode: Mode
  owner: string
  visible: boolean
  delivery?: ViewDelivery | null
  leading?: ReactNode
  threadId?: string | null
}) {
  const tx = useCopy(filesBrowserCopy)
  const ax = useCopy(fileActionsCopy)
  const { plugins } = useProjectEntry(projectId)
  const { showPanel } = useShell()
  const { dirs, load } = useDirs(projectId)
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set(readExpanded(projectId)))
  const [showHidden, setShowHidden] = useState<ReadonlySet<string>>(new Set())
  const [sort, setSort] = useState<FileSort>('name')
  const [filter, setFilter] = useState<KindFilter>('all')
  const [query, setQuery] = useState('')
  const [onlyChanges, setOnlyChanges] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [renaming, setRenaming] = useState<string | null>(null)
  const [changed, setChanged] = useState(0)
  const [results, setResults] = useState<
    { kind: 'loading' } | { kind: 'ready'; entries: FileEntry[]; scanned: number; complete: boolean } | null
  >(null)
  const root = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const width = useWidth(root)
  const twoPane = width >= PREVIEW_MIN_WIDTH
  const searching = query.trim() !== '' || onlyChanges

  const expandedRef = useRef(expanded)
  expandedRef.current = expanded
  const reloadOpen = useCallback(
    (quiet: boolean) => {
      load('', quiet)
      for (const dir of expandedRef.current) load(dir, quiet)
    },
    [load],
  )

  useEffect(() => {
    reloadOpen(false)
  }, [reloadOpen])

  const live = useFilesLive(projectId, visible, {
    onDirs: (changed) => {
      for (const dir of changed) if (dir === '' || expandedRef.current.has(dir)) load(dir, true)
    },
    onSnapshot: () => reloadOpen(true),
  })
  useTurnEnded(projectId, () => reloadOpen(true))

  const polling = live.live === false && visible
  useEffect(() => {
    if (!polling) return
    const timer = setInterval(() => reloadOpen(true), POLLING_RELIST_MS)
    return () => clearInterval(timer)
  }, [polling, reloadOpen])

  const persist = useCallback((next: ReadonlySet<string>) => writeExpanded(projectId, [...next]), [projectId])
  const toggle = useCallback(
    (dir: string) => {
      setExpanded((current) => {
        const next = new Set(current)
        if (next.has(dir)) next.delete(dir)
        else {
          next.add(dir)
          load(dir)
        }
        persist(next)
        return next
      })
    },
    [load, persist],
  )

  const scrollTo = useRef<string | null>(null)
  const reveal = useCallback(
    (path: string, isDir: boolean) => {
      const wanted = [...ancestorDirs(path), ...(isDir ? [path] : [])]
      setExpanded((current) => {
        const next = new Set(current)
        for (const dir of wanted) {
          if (!next.has(dir)) {
            next.add(dir)
            load(dir)
          }
        }
        persist(next)
        return next
      })
      setSelected(path)
      setPicked(new Set([path]))
      scrollTo.current = path
      setQuery('')
      setOnlyChanges(false)
    },
    [load, persist],
  )

  const located = paramsOf(delivery)
  const handledNonce = useRef<number | null>(null)
  useEffect(() => {
    if (!located || handledNonce.current === located.nonce) return
    handledNonce.current = located.nonce
    if (located.path) reveal(located.path, false)
    else if (located.dir) reveal(located.dir, true)
  }, [located, reveal])

  useEffect(() => {
    if (!searching) {
      setResults(null)
      return
    }
    let live = true
    setResults((current) => (changed > 0 && current?.kind === 'ready' ? current : { kind: 'loading' }))
    const timer = setTimeout(() => {
      searchFiles(projectId, query, filter === 'all' ? null : filter, onlyChanges).then(
        (found) => {
          if (live) setResults({ kind: 'ready', ...found })
        },
        () => {
          if (live) setResults({ kind: 'ready', entries: [], scanned: 0, complete: true })
        },
      )
    }, 200)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [searching, projectId, query, filter, onlyChanges, changed])

  const rows = useMemo(
    () =>
      treeRows({
        dirs,
        expanded,
        showHidden,
        sort,
        filter,
        marks: live.marks,
        writing: live.writing,
      }),
    [dirs, expanded, showHidden, sort, filter, live.marks, live.writing],
  )

  const order = useMemo(
    () =>
      searching
        ? results?.kind === 'ready'
          ? results.entries.map((entry) => entry.path)
          : []
        : rows.flatMap((row) => (row.kind === 'entry' ? [row.entry.path] : [])),
    [searching, results, rows],
  )

  const pick = useCallback(
    (path: string, mods: PickMods = NO_MODS) => {
      if (mods.range && selected) {
        const from = order.indexOf(selected)
        const to = order.indexOf(path)
        if (from >= 0 && to >= 0) {
          const [start, end] = from < to ? [from, to] : [to, from]
          setPicked(new Set(order.slice(start, end + 1)))
          return
        }
      }
      if (mods.toggle) {
        setPicked((current) => {
          const next = new Set(current.size ? current : selected ? [selected] : [])
          if (next.has(path)) next.delete(path)
          else next.add(path)
          return next
        })
        setSelected(path)
        return
      }
      setPicked(new Set([path]))
      setSelected(path)
    },
    [order, selected],
  )

  const actions = useFileActions({
    projectId,
    owner,
    threadId,
    inPanel: mode === 'panel',
    onChanged: (dirs) => {
      for (const dir of new Set(dirs)) load(dir, true, true)
      setChanged((count) => count + 1)
      setPicked(new Set())
    },
  })

  const targetsOf = useCallback(
    (path: string) => (picked.has(path) && picked.size > 1 ? order.filter((item) => picked.has(item)) : [path]),
    [picked, order],
  )

  const dragOn = mode === 'panel' && typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches

  useEffect(() => {
    const target = scrollTo.current
    if (!target || !rows.length) return
    const row = listRef.current?.querySelector<HTMLElement>(`[data-file-row="${CSS.escape(target)}"]`)
    if (!row) return
    scrollTo.current = null
    row.scrollIntoView({ block: 'center' })
  }, [rows])

  const open = useCallback(
    (entry: FileEntry) => {
      if (entry.kind === 'dir') return toggle(entry.path)
      if (entry.outside) return setSelected(entry.path)
      const request = projectFileOpenRequest(plugins, projectId, { state: 'file', path: entry.path })
      if (!request) return setSelected(entry.path)
      if (request.window === 'files') {
        setSelected(entry.path)
        return
      }
      if (mode === 'page') showPanel()
      const problem = openProjectFile(owner, projectId, request, entry.path)
      if (problem) toastManager.add({ type: 'error', title: tx.openFailed, description: problem })
    },
    [plugins, projectId, owner, toggle, tx.openFailed, mode, showPanel],
  )

  const entriesByPath = useMemo(() => {
    const map = new Map<string, FileEntry>()
    for (const state of dirs.values())
      if (state.kind === 'ready') for (const entry of state.list.entries) map.set(entry.path, entry)
    if (results?.kind === 'ready') for (const entry of results.entries) map.set(entry.path, entry)
    return map
  }, [dirs, results])
  const selectedEntry = selected ? (entriesByPath.get(selected) ?? null) : null

  const markDirSeen = useCallback(
    (dir: string) => {
      void markAllSeen(projectId, dir).then(
        () => reloadOpen(true),
        () => {},
      )
    },
    [projectId, reloadOpen],
  )

  const menu = useItemMenu(FILE_MENU_ATTR, (value) => value || null, root)
  const rowProps: RowProps = {
    picked,
    renaming,
    busy: actions.busy,
    onPick: pick,
    onRenameDone: (path, name) => {
      setRenaming(null)
      if (name !== null) void actions.rename(path, name)
    },
    onStartRename: (path) => setRenaming(path),
    onDelete: (path) => void actions.remove(targetsOf(path)),
    dragData: dragOn ? (path) => projectFileDragData(projectId, targetsOf(path)) : null,
  }
  const total = totalMarks(live.marks)

  return (
    <div ref={root} className="flex min-h-0 flex-1 flex-col bg-background" data-files-browser={mode}>
      <ItemMenu menu={menu.menu} close={menu.close} attr={FILE_MENU_ATTR} root={root}>
        {(shown) => (
          <FileMenuContent
            menu={shown}
            entry={entriesByPath.get(shown.target) ?? null}
            targets={targetsOf(shown.target)}
            entriesByPath={entriesByPath}
            projectId={projectId}
            inPanel={mode === 'panel'}
            busy={actions.busy}
            onOpen={open}
            onMarkSeen={markDirSeen}
            onRename={(path) => setRenaming(path)}
            onDelete={(paths) => void actions.remove(paths)}
            onRefer={(paths) => void actions.refer(paths)}
          />
        )}
      </ItemMenu>
      <Toolbar
        leading={leading}
        query={query}
        onQuery={setQuery}
        filter={filter}
        onFilter={setFilter}
        sort={sort}
        onSort={setSort}
        changes={total}
        onlyChanges={onlyChanges}
        onOnlyChanges={setOnlyChanges}
        onRefresh={() => reloadOpen(false)}
        onMarkAllSeen={() => markDirSeen('')}
        onTrash={actions.openTrash}
      />
      {actions.dialogs}
      {actions.checking ? (
        <p className="flex items-center gap-2 border-b px-4 py-1.5 text-muted-foreground text-xs" data-files-checking>
          <Spinner className="size-3" />
          {ax.checking}
        </p>
      ) : null}
      {live.live === false || !live.complete ? (
        <p
          className="border-b px-4 py-1.5 text-muted-foreground text-xs"
          data-files-notice
          title={live.liveError ?? undefined}
        >
          {live.live === false ? tx.polling : tx.partial(SCAN_LIMIT)}
        </p>
      ) : null}
      <div className="flex min-h-0 flex-1">
        <div
          ref={listRef}
          role="tree"
          aria-label={tx.files}
          className={cn('min-h-0 flex-1 overflow-y-auto py-1', twoPane && 'border-e')}
          data-file-tree
        >
          {searching ? (
            <SearchRows
              results={results}
              writing={live.writing}
              selected={selected}
              rowProps={rowProps}
              onOpen={open}
              onReveal={(entry) => reveal(entry.path, entry.kind === 'dir')}
            />
          ) : (
            rows.map((row) => (
              <Row
                key={rowKey(row)}
                row={row}
                writing={live.writing}
                selected={selected}
                rowProps={rowProps}
                onOpen={open}
                onShowHidden={(dir) => setShowHidden((current) => new Set(current).add(dir))}
                onRetry={(dir) => load(dir)}
              />
            ))
          )}
        </div>
        {twoPane ? (
          <aside className="w-[min(20rem,40%)] shrink-0 overflow-y-auto" data-file-preview>
            <Preview entry={selectedEntry} projectId={projectId} writing={live.writing} onOpen={open} />
          </aside>
        ) : null}
      </div>
    </div>
  )
}

function Toolbar({
  leading,
  query,
  onQuery,
  filter,
  onFilter,
  sort,
  onSort,
  changes,
  onlyChanges,
  onOnlyChanges,
  onRefresh,
  onMarkAllSeen,
  onTrash,
}: {
  leading?: ReactNode
  query: string
  onQuery: (query: string) => void
  filter: KindFilter
  onFilter: (filter: KindFilter) => void
  sort: FileSort
  onSort: (sort: FileSort) => void
  changes: number
  onlyChanges: boolean
  onOnlyChanges: (only: boolean) => void
  onRefresh: () => void
  onMarkAllSeen: () => void
  onTrash: () => void
}) {
  const tx = useCopy(filesBrowserCopy)
  const ax = useCopy(fileActionsCopy)
  const filtered = filter !== 'all' || sort !== 'name'
  return (
    <div className="@container flex h-12 shrink-0 items-center gap-1.5 border-b px-3" data-files-toolbar>
      {leading}
      <div className="relative min-w-0 flex-1">
        <Search
          aria-hidden="true"
          className="-translate-y-1/2 pointer-events-none absolute start-2.5 top-1/2 z-10 size-4 text-muted-foreground"
        />
        <Input
          value={query}
          onChange={(event) => onQuery(event.currentTarget.value)}
          placeholder={tx.search}
          aria-label={tx.searchLabel}
          className="min-w-0 *:ps-8"
          data-files-search
          onKeyDown={(event) => {
            if (event.key === 'Escape') onQuery('')
          }}
        />
      </div>
      {query ? (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={tx.clearSearch}
          title={tx.clearSearch}
          onClick={() => onQuery('')}
        >
          <X />
        </Button>
      ) : null}
      <Menu>
        <MenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={tx.kind}
              title={`${tx.kind} · ${tx.sort}`}
              className={cn('relative shrink-0 text-muted-foreground', filtered && 'text-foreground')}
              data-files-filter
            />
          }
        >
          <ListFilter />
          {filtered ? <span className="absolute end-1 top-1 size-1.5 rounded-full bg-info" aria-hidden="true" /> : null}
        </MenuTrigger>
        <MenuPopup align="end" className="w-48">
          <MenuGroup>
            <MenuGroupLabel>{tx.kind}</MenuGroupLabel>
            <MenuRadioGroup value={filter} onValueChange={(value) => onFilter(value as KindFilter)}>
              {(['all', ...FILE_KINDS] as const).map((kind) => (
                <MenuRadioItem key={kind} value={kind}>
                  {tx.kinds[kind]}
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          </MenuGroup>
          <MenuSeparator />
          <MenuGroup>
            <MenuGroupLabel>{tx.sort}</MenuGroupLabel>
            <MenuRadioGroup value={sort} onValueChange={(value) => onSort(value as FileSort)}>
              {(['name', 'mtime', 'size'] as const).map((value) => (
                <MenuRadioItem key={value} value={value}>
                  {tx.sorts[value]}
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          </MenuGroup>
        </MenuPopup>
      </Menu>
      {changes > 0 || onlyChanges ? (
        <Button
          variant={onlyChanges ? 'secondary' : 'ghost'}
          size="sm"
          className="shrink-0 gap-1.5 px-2 text-info-foreground"
          aria-pressed={onlyChanges}
          title={onlyChanges ? tx.showAll : tx.onlyChanges}
          onClick={() => onOnlyChanges(!onlyChanges)}
          data-files-changes
        >
          <CircleDot className="size-3.5" />
          <span className="hidden @[28rem]:inline">{tx.changes(changes)}</span>
          <span className="@[28rem]:hidden">{changes}</span>
        </Button>
      ) : null}
      <Button
        variant="ghost"
        size="icon-sm"
        className="shrink-0 text-muted-foreground"
        aria-label={tx.refresh}
        title={tx.refresh}
        onClick={onRefresh}
        data-files-refresh
      >
        <RotateCw />
      </Button>
      <Menu>
        <MenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={tx.more}
              title={tx.more}
              className="shrink-0 text-muted-foreground"
            />
          }
        >
          <Ellipsis />
        </MenuTrigger>
        <MenuPopup align="end" className="w-48">
          <MenuItem disabled={changes === 0} onClick={onMarkAllSeen}>
            <Eye />
            {tx.markAllSeen}
          </MenuItem>
          <MenuItem onClick={onTrash} data-files-trash-open>
            <Trash2 />
            {ax.trash}
          </MenuItem>
        </MenuPopup>
      </Menu>
    </div>
  )
}

function MarkText({ mark }: { mark: FileMark | null }) {
  const tx = useCopy(filesBrowserCopy)
  if (!mark) return null
  return (
    <span
      data-file-mark={mark}
      className={cn('shrink-0 text-xs', mark === 'writing' ? 'text-muted-foreground' : 'text-info-foreground')}
    >
      {mark === 'writing' ? <Spinner className="me-1 inline size-3 align-[-0.125em]" /> : null}
      {tx.marks[mark]}
    </span>
  )
}

const ROW =
  'flex h-8 w-full cursor-default items-center gap-1.5 pe-3 text-start text-sm outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-[selected=true]:bg-primary/8 max-md:h-11'

function indent(depth: number) {
  return { paddingInlineStart: `${12 + depth * 16}px` }
}

export interface RowProps {
  picked: ReadonlySet<string>
  renaming: string | null
  busy: string | null
  onPick: (path: string, mods?: PickMods) => void
  onRenameDone: (path: string, name: string | null) => void
  onStartRename: (path: string) => void
  onDelete: (path: string) => void
  dragData: ((path: string) => string) | null
}

function stemLength(name: string, isDir: boolean) {
  const dot = name.lastIndexOf('.')
  return isDir || dot <= 0 ? name.length : dot
}

function RenameInput({ entry, onDone }: { entry: FileEntry; onDone: (name: string | null) => void }) {
  const ax = useCopy(fileActionsCopy)
  const [value, setValue] = useState(entry.name)
  const done = useRef(false)
  const finish = (name: string | null) => {
    if (done.current) return
    done.current = true
    onDone(name)
  }
  return (
    <Input
      size="sm"
      autoFocus
      value={value}
      aria-label={ax.renameLabel(entry.name)}
      className="min-w-0 flex-1"
      data-file-rename-input
      onFocus={(event) => event.currentTarget.setSelectionRange(0, stemLength(entry.name, entry.kind === 'dir'))}
      onChange={(event) => setValue(event.currentTarget.value)}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key === 'Enter') finish(value)
        else if (event.key === 'Escape') finish(null)
      }}
      onBlur={() => finish(value === entry.name ? null : value)}
    />
  )
}

function EntryRow({
  entry,
  depth,
  open,
  count,
  writing,
  selected,
  rowProps,
  onOpen,
  showPath = false,
}: {
  entry: FileEntry
  depth: number
  open: boolean
  count: number
  writing: ReadonlySet<string>
  selected: string | null
  rowProps: RowProps
  onOpen: (entry: FileEntry) => void
  showPath?: boolean
}) {
  const tx = useCopy(filesBrowserCopy)
  const isDir = entry.kind === 'dir'
  const mark = entryMark(entry, writing)
  const isPicked = rowProps.picked.has(entry.path) || (rowProps.picked.size === 0 && selected === entry.path)
  const writable = !entry.outside && entry.kind !== 'link'
  if (rowProps.renaming === entry.path)
    return (
      <div className={cn(ROW, 'gap-1.5')} style={indent(depth)} data-file-row={entry.path} data-selected>
        <ChevronRight aria-hidden="true" className="invisible size-3.5 shrink-0" />
        <FileKindIcon
          kind={isDir ? 'dir' : (entry.type ?? fileKindOf(entry.name))}
          className="size-4 shrink-0 text-muted-foreground"
        />
        <RenameInput entry={entry} onDone={(name) => rowProps.onRenameDone(entry.path, name)} />
      </div>
    )
  const drag = rowProps.dragData && writable ? rowProps.dragData : null
  return (
    <button
      type="button"
      role="treeitem"
      aria-expanded={isDir ? open : undefined}
      aria-selected={isPicked}
      data-selected={isPicked}
      data-file-row={entry.path}
      {...{ [FILE_MENU_ATTR]: entry.path }}
      title={entry.outside ? tx.outside : entry.path}
      className={cn(ROW, MENU_ROW_CLASS, (entry.hidden || entry.outside) && 'text-muted-foreground')}
      style={indent(depth)}
      draggable={drag !== null}
      onDragStart={
        drag
          ? (event) => {
              if (!rowProps.picked.has(entry.path)) rowProps.onPick(entry.path)
              event.dataTransfer.setData(PROJECT_FILE_DRAG_TYPE, drag(entry.path))
              event.dataTransfer.effectAllowed = 'copy'
            }
          : undefined
      }
      onClick={(event) => {
        const mods = { toggle: event.ctrlKey || event.metaKey, range: event.shiftKey }
        rowProps.onPick(entry.path, mods)
        if (mods.toggle || mods.range) return
        if (isDir || window.matchMedia('(max-width: 767px)').matches) onOpen(entry)
      }}
      onDoubleClick={() => {
        if (!isDir) onOpen(entry)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') onOpen(entry)
        else if (!writable || rowProps.busy) return
        else if (event.key === 'F2') {
          event.preventDefault()
          rowProps.onStartRename(entry.path)
        } else if (event.key === 'Delete') {
          event.preventDefault()
          rowProps.onDelete(entry.path)
        }
      }}
    >
      <ChevronRight
        aria-hidden="true"
        className={cn(
          'size-3.5 shrink-0 text-muted-foreground transition-transform',
          !isDir && 'invisible',
          open && 'rotate-90',
        )}
      />
      {entry.kind === 'link' ? (
        <Link2 aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      ) : (
        <FileKindIcon
          kind={isDir ? 'dir' : (entry.type ?? fileKindOf(entry.name))}
          open={open}
          className="size-4 shrink-0 text-muted-foreground"
        />
      )}
      <span className="min-w-0 flex-1 truncate">
        {entry.name}
        {showPath && entry.path.includes('/') ? (
          <span className="ms-2 text-muted-foreground text-xs">{entry.path.slice(0, entry.path.lastIndexOf('/'))}</span>
        ) : null}
      </span>
      {count > 0 ? (
        <span
          className="shrink-0 rounded-full bg-info/16 px-1.5 text-info-foreground text-xs tabular-nums"
          title={tx.countHint(count)}
          data-file-count={count}
        >
          {count}
        </span>
      ) : null}
      <MarkText mark={mark} />
      {!isDir && entry.kind !== 'link' ? (
        <span className="w-16 shrink-0 text-end text-muted-foreground text-xs tabular-nums max-sm:hidden">
          {formatBytes(entry.size)}
        </span>
      ) : null}
    </button>
  )
}

function Row({
  row,
  writing,
  selected,
  rowProps,
  onOpen,
  onShowHidden,
  onRetry,
}: {
  row: TreeRow
  writing: ReadonlySet<string>
  selected: string | null
  rowProps: RowProps
  onOpen: (entry: FileEntry) => void
  onShowHidden: (dir: string) => void
  onRetry: (dir: string) => void
}) {
  const tx = useCopy(filesBrowserCopy)
  const note = 'flex h-8 items-center gap-2 pe-3 text-muted-foreground text-xs max-md:h-11'
  switch (row.kind) {
    case 'entry':
      return (
        <EntryRow
          entry={row.entry}
          depth={row.depth}
          open={row.open}
          count={row.count}
          writing={writing}
          selected={selected}
          rowProps={rowProps}
          onOpen={onOpen}
        />
      )
    case 'loading':
      return (
        <div className={note} style={indent(row.depth + 1)}>
          <Spinner className="size-3.5" />
          {tx.loading}
        </div>
      )
    case 'failed':
      return (
        <div className={note} style={indent(row.depth + 1)} title={row.error}>
          <span className="text-destructive-foreground">{tx.failed}</span>
          <Button variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => onRetry(row.dir)}>
            {tx.retry}
          </Button>
        </div>
      )
    case 'hidden':
      return (
        <div className={note} style={indent(row.depth + 1)} data-files-hidden={row.dir}>
          <span className="min-w-0 truncate" title={row.names.join(' ')}>
            {tx.hidden(row.names.length, `${row.names.slice(0, 3).join(' ')}${row.names.length > 3 ? ' …' : ''}`)}
          </span>
          <Button
            variant="link"
            size="sm"
            className="h-auto shrink-0 p-0 text-xs"
            onClick={() => onShowHidden(row.dir)}
          >
            {tx.show}
          </Button>
        </div>
      )
    case 'more':
      return (
        <div className={note} style={indent(row.depth + 1)}>
          {tx.rest(row.rest)}
        </div>
      )
    case 'empty':
      return (
        <div className={note} style={indent(row.depth + 1)}>
          {tx.empty}
        </div>
      )
  }
}

function SearchRows({
  results,
  writing,
  selected,
  rowProps,
  onOpen,
  onReveal,
}: {
  results: { kind: 'loading' } | { kind: 'ready'; entries: FileEntry[]; scanned: number; complete: boolean } | null
  writing: ReadonlySet<string>
  selected: string | null
  rowProps: RowProps
  onOpen: (entry: FileEntry) => void
  onReveal: (entry: FileEntry) => void
}) {
  const tx = useCopy(filesBrowserCopy)
  const note = 'flex h-8 items-center gap-2 px-3 text-muted-foreground text-xs'
  if (!results || results.kind === 'loading')
    return (
      <div className={note}>
        <Spinner className="size-3.5" />
        {tx.loading}
      </div>
    )
  return (
    <>
      {results.entries.map((entry) => (
        <EntryRow
          key={entry.path}
          entry={entry}
          depth={0}
          open={false}
          count={0}
          writing={writing}
          selected={selected}
          rowProps={rowProps}
          onOpen={(found) => (found.kind === 'dir' ? onReveal(found) : onOpen(found))}
          showPath
        />
      ))}
      {results.entries.length === 0 ? <div className={note}>{tx.noResults}</div> : null}
      {!results.complete ? <div className={note}>{tx.searchPartial(results.scanned)}</div> : null}
    </>
  )
}

function kindLabel(entry: FileEntry, tx: FilesBrowserCopy) {
  if (entry.kind === 'dir') return tx.folder
  if (entry.kind === 'link') return tx.link
  return tx.kinds[entry.type ?? 'other']
}

function Preview({
  entry,
  projectId,
  writing,
  onOpen,
}: {
  entry: FileEntry | null
  projectId: string
  writing: ReadonlySet<string>
  onOpen: (entry: FileEntry) => void
}) {
  const tx = useCopy(filesBrowserCopy)
  const bookmarked = useBookmarked(projectId)
  if (!entry) return <p className="px-4 py-6 text-center text-muted-foreground text-sm">{tx.pickHint}</p>
  const mark = entryMark(entry, writing)
  const source = fileSource(entry.path)
  const marked = bookmarked.has(sourceKey(source))
  const isFile = entry.kind !== 'dir' && !entry.outside
  const browsable = isFile && rawFileType(entry.path) !== null
  return (
    <div className="flex flex-col gap-3 p-4" data-file-preview-entry={entry.path}>
      <div className="flex items-start gap-2">
        <FileKindIcon
          kind={entry.kind === 'dir' ? 'dir' : (entry.type ?? 'other')}
          className="mt-0.5 size-4 shrink-0 text-muted-foreground"
        />
        <h3 className="min-w-0 flex-1 break-all font-medium text-sm">{entry.name}</h3>
        <MarkText mark={mark} />
        {entry.outside ? null : (
          <span className="-me-1.5 -mt-1.5 shrink-0">
            <BookmarkToggle
              on={marked}
              name={entry.name}
              onToggle={() => void setBookmarkWithToast(projectId, source, !marked)}
            />
          </span>
        )}
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
        <dt className="text-muted-foreground">{tx.kind}</dt>
        <dd>{kindLabel(entry, tx)}</dd>
        {isFile ? (
          <>
            <dt className="text-muted-foreground">{tx.size}</dt>
            <dd className="tabular-nums">{formatBytes(entry.size)}</dd>
          </>
        ) : null}
        <dt className="text-muted-foreground">{tx.modified}</dt>
        <dd className="tabular-nums" title={formatDate(entry.mtimeMs)}>
          {formatRelative(entry.mtimeMs)}
        </dd>
        <dt className="text-muted-foreground">{tx.path}</dt>
        <dd className="break-all">{entry.path}</dd>
      </dl>
      {entry.outside ? <p className="text-muted-foreground text-xs">{tx.outside}</p> : null}
      <div className="flex flex-wrap gap-2">
        {entry.kind === 'dir' || isFile ? (
          <Button size="sm" onClick={() => onOpen(entry)} data-file-preview-open>
            <SquareArrowOutUpRight />
            {tx.open}
          </Button>
        ) : null}
        {isFile ? (
          <Button size="sm" variant="outline" render={<a href={downloadUrl(projectId, entry.path)} download />}>
            <Download />
            {tx.download}
          </Button>
        ) : null}
        <Button size="sm" variant="outline" onClick={() => copyWithToast(entry.path, tx.path)}>
          <Copy />
          {tx.copyPath}
        </Button>
        {browsable ? (
          <Button
            size="sm"
            variant="outline"
            render={<a href={rawUrl(projectId, entry.path)} target="_blank" rel="noreferrer" />}
          >
            <ExternalLink />
            {tx.openRaw}
          </Button>
        ) : null}
      </div>
    </div>
  )
}

const FILE_MENU_ICONS: Record<FileAction, LucideIcon> = {
  open: SquareArrowOutUpRight,
  'copy-path': Copy,
  download: Download,
  'open-raw': ExternalLink,
  'mark-seen': Eye,
  rename: Pencil,
  delete: Trash2,
  refer: MessageSquarePlus,
  bookmark: Bookmark,
}

function FileMenuContent({
  menu,
  entry,
  targets,
  entriesByPath,
  projectId,
  inPanel,
  busy,
  onOpen,
  onMarkSeen,
  onRename,
  onDelete,
  onRefer,
}: {
  menu: ItemMenuState<string>
  entry: FileEntry | null
  targets: string[]
  entriesByPath: ReadonlyMap<string, FileEntry>
  projectId: string
  inPanel: boolean
  busy: string | null
  onOpen: (entry: FileEntry) => void
  onMarkSeen: (dir: string) => void
  onRename: (path: string) => void
  onDelete: (paths: string[]) => void
  onRefer: (paths: string[]) => void
}) {
  const tx = useCopy(filesBrowserCopy)
  const ax = useCopy(fileActionsCopy)
  const ix = useCopy(itemsCopy)
  const bookmarked = useBookmarked(projectId)
  const pluginActions = usePluginFileActions(
    projectId,
    targets.flatMap((path) => entriesByPath.get(path) ?? []),
    targets,
  )
  if (!entry) return null
  const fromPlugins = pluginActions.length
    ? [pluginActions.map(({ target, label, disabled }) => menuEntry<string>(target.key, label, disabled))]
    : []
  const icons: Record<string, LucideIcon> = { ...FILE_MENU_ICONS }
  for (const { target } of pluginActions) icons[target.key] = pluginIcon(target.icon)
  const runPluginAction = (action: string) => {
    const picked = pluginActions.find(({ target }) => target.key === action)
    if (picked) void runFileAction(projectId, picked.target, targets, picked.job)
  }
  const source = fileSource(entry.path)
  const marked = bookmarked.has(sourceKey(source))
  const writable = !entry.outside && entry.kind !== 'link'
  const changes = writable
    ? [
        ...(inPanel
          ? [menuEntry<FileAction>('refer', targets.length > 1 ? ax.referMany(targets.length) : ax.refer)]
          : []),
        ...(targets.length === 1 ? [menuEntry<FileAction>('rename', ax.rename, busy)] : []),
        menuEntry<FileAction>('delete', targets.length > 1 ? ax.deleteMany(targets.length) : ax.delete, busy),
      ]
    : []
  if (targets.length > 1)
    return (
      <>
        <ItemMenuTitle title={ax.selected(targets.length)} full={targets.join('\n')} />
        <ItemMenuGroups
          groups={[...fromPlugins, ...(changes.length ? [changes] : [])]}
          openedBy={menu.openedBy}
          icons={icons}
          hrefOf={() => null}
          onRun={(action) => {
            if (action === 'delete') onDelete(targets)
            else if (action === 'refer') onRefer(targets)
            else runPluginAction(action)
          }}
        />
      </>
    )
  const isFile = entry.kind !== 'dir' && !entry.outside
  const groups: MenuGroups<string> = [
    [menuEntry<FileAction>('open', tx.open, entry.outside ? tx.outside : null)],
    [
      menuEntry<FileAction>('copy-path', tx.copyPath),
      ...(isFile ? [menuEntry<FileAction>('download', tx.download)] : []),
      ...(isFile && rawFileType(entry.path) ? [menuEntry<FileAction>('open-raw', tx.openRaw)] : []),
    ],
    ...(entry.outside ? [] : [[menuEntry<FileAction>('bookmark', marked ? ix.unbookmark : ix.bookmark)]]),
    ...(entry.kind === 'dir' ? [[menuEntry<FileAction>('mark-seen', tx.markAllSeen)]] : []),
    ...fromPlugins,
    ...(changes.length ? [changes] : []),
  ]
  return (
    <>
      <ItemMenuTitle title={entry.name} full={entry.path} />
      <ItemMenuGroups
        groups={groups}
        openedBy={menu.openedBy}
        icons={icons}
        hrefOf={(action) =>
          action === 'download'
            ? downloadUrl(projectId, entry.path)
            : action === 'open-raw'
              ? rawUrl(projectId, entry.path)
              : null
        }
        onRun={(action) => {
          if (action === 'open') onOpen(entry)
          else if (action === 'copy-path') copyWithToast(entry.path, tx.path)
          else if (action === 'mark-seen') onMarkSeen(entry.path)
          else if (action === 'rename') onRename(entry.path)
          else if (action === 'delete') onDelete([entry.path])
          else if (action === 'refer') onRefer([entry.path])
          else if (action === 'bookmark') void setBookmarkWithToast(projectId, source, !marked)
          else runPluginAction(action)
        }}
      />
    </>
  )
}
