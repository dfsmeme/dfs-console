import { copyOf } from '@dfs/contracts'
import { ErrorText } from '@dfs/ui/components/error-text'
import { type StatusKind, StatusMark } from '@dfs/ui/components/status-mark'
import { Button } from '@dfs/ui/components/ui/button'
import { Input } from '@dfs/ui/components/ui/input'
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from '@dfs/ui/components/ui/menu'
import { Popover, PopoverPopup, PopoverTrigger } from '@dfs/ui/components/ui/popover'
import { SidebarGroup, SidebarGroupContent } from '@dfs/ui/components/ui/sidebar'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { Tooltip, TooltipPopup, TooltipTrigger } from '@dfs/ui/components/ui/tooltip'
import { cn } from '@dfs/ui/lib/utils'
import { ChevronDown, ChevronRight, Ellipsis, Plus, RotateCw, Search, X } from 'lucide-react'
import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { PROVIDER_NAMES } from '@/components/chat/provider-icons'
import { MENU_ROW_CLASS } from '@/components/item-menu'
import { useAttentionNow } from '@/lib/attention-clock'
import { keptDrafts, useDeck } from '@/lib/deck'
import { useListedDrafts } from '@/lib/draft-content'
import { formatListTime } from '@/lib/format'
import { useHeldOrder } from '@/lib/held-order'
import { readPref, SIDEBAR_CHILDREN_OPEN_KEY, subscribePrefs, writePref } from '@/lib/layout-prefs'
import { refreshProjectList, useCachedProjectList, useDraftAccess, useProjectListError } from '@/lib/projects'
import { Link, navigate, navigationCount } from '@/lib/router'
import { draftPath, projectPath, threadPath } from '@/lib/routes'
import { renameThread } from '@/lib/thread-actions'
import {
  heldActedAt,
  isEmptyList,
  type ListedDraft,
  parseIdSet,
  scopeThreads,
  statusOf,
  type ThreadNode,
  type ThreadScope,
  threadListModel,
  toggleIdSet,
} from '@/lib/thread-list'
import {
  busyChildrenByParent,
  canCloseThread,
  MENU_ATTR,
  menuTargetValue,
  type ThreadMenuTarget,
} from '@/lib/thread-menu'
import { beginRename } from '@/lib/thread-title'
import { reloadThreads, useThreads } from '@/lib/threads'
import { AGY_DEFAULT_MODEL, type ProjectSummary, THREAD_TITLE_MAX, type ThreadSummary } from '../../../../shared/api'
import { projectHint, projectLabel } from '../../../../shared/project-title'
import { providerModelPickerCopy } from '../../copy/components/chat/provider-model-picker'
import { sidebarCopy } from '../../copy/components/shell/sidebar'
import { threadListCopy } from '../../copy/components/shell/thread-list'
import { useCopy } from '../../lib/language'
import { RailNeedsYou, useNeedsRows } from './needs-you'
import { NEW_THREAD_LABEL } from './new-thread-menu'
import { useShowProjectThreads } from './project-menu'
import { useShell } from './shell-context'
import type { SidebarActive } from './sidebar'
import {
  menuRow,
  type ThreadConfirm,
  ThreadConfirmDialog,
  ThreadMenu,
  useArchiveThread,
  useThreadMenu,
} from './thread-menu'

export const THREAD_LIST_FAILED = (): string => copyOf(threadListCopy).listFailed

export function retryThreadList() {
  void reloadThreads()
  refreshProjectList().catch(() => {})
}

export function statusLabel(kind: StatusKind) {
  return copyOf(threadListCopy)[kind]
}

export function ThreadStatus({ kind, className }: { kind: StatusKind | null; className?: string }) {
  if (!kind) return null
  return <StatusMark kind={kind} label={statusLabel(kind)} className={className} />
}

function NavNote({ children }: { children: ReactNode }) {
  return <li className="px-2 py-1.5 text-muted-foreground text-xs">{children}</li>
}

function ThreadListFailure({ text }: { text: string }) {
  const tx = useCopy(sidebarCopy)
  return (
    <li className="flex flex-col items-start gap-2 px-2 py-1.5 text-muted-foreground text-xs" data-thread-list-failed>
      <p className="break-keep wrap-break-word">
        {THREAD_LIST_FAILED()}
        <ErrorText text={text} />
      </p>
      <Button variant="outline" size="xs" onClick={retryThreadList}>
        <RotateCw aria-hidden="true" />
        {tx.retry}
      </Button>
    </li>
  )
}

function focusRow(target: ThreadMenuTarget) {
  requestAnimationFrame(() => menuRow(target)?.focus({ preventScroll: true }))
}

function RenameRow({ thread, onDone }: { thread: ThreadSummary; onDone: () => void }) {
  const tx = useCopy(sidebarCopy)
  const [value, setValue] = useState(thread.title)
  const settled = useRef(false)
  const inputRef = useCallback((element: HTMLInputElement | null) => {
    if (element) beginRename(element)
  }, [])
  const finish = (save: boolean, refocus: boolean) => {
    if (settled.current) return
    settled.current = true
    const next = value.trim()
    onDone()
    if (refocus) focusRow({ kind: 'thread', threadId: thread.id })
    if (!save || !next || next === thread.title) return
    void renameThread(thread.id, next).then((result) => {
      if (!result.ok) toastManager.add({ title: tx.renameFailed, description: result.error, type: 'error' })
    })
  }
  return (
    <li className="flex h-11 min-w-0 items-center">
      <Input
        size="sm"
        ref={inputRef}
        value={value}
        maxLength={THREAD_TITLE_MAX}
        aria-label={tx.threadTitle}
        data-thread-rename={thread.id}
        onChange={(event) => setValue(event.target.value)}
        onBlur={() => finish(true, false)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter') finish(true, true)
          if (event.key === 'Escape') {
            event.stopPropagation()
            finish(false, true)
          }
        }}
        className="font-medium"
      />
    </li>
  )
}

export const LIST_ROW = cn(
  MENU_ROW_CLASS,
  'flex h-11 w-full min-w-0 items-center gap-2 rounded-lg px-2 text-start text-foreground/90 outline-hidden ring-sidebar-ring transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 data-[active=true]:bg-sidebar-accent data-[menu-open=true]:bg-sidebar-accent',
)

function openMenuFrom(button: HTMLElement) {
  const rect = button.getBoundingClientRect()
  button.dispatchEvent(
    new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: Math.max(1, rect.left),
      clientY: Math.max(1, rect.bottom),
    }),
  )
}

export function MoreButton({ target, label, className }: { target: string; label: string; className?: string }) {
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={label}
      {...{ [MENU_ATTR]: target }}
      data-thread-more
      onClick={(event) => openMenuFrom(event.currentTarget)}
      className={cn(
        'absolute end-1 bottom-1 grid size-6 cursor-pointer place-items-center rounded-md text-muted-foreground opacity-0 outline-hidden transition-colors pointer-coarse:hidden hover:bg-sidebar-border/60 hover:text-sidebar-accent-foreground group-hover/row:opacity-100',
        className,
      )}
    >
      <Ellipsis aria-hidden="true" className="size-4" />
    </button>
  )
}

interface RowContext {
  projects: ReadonlyMap<string, ProjectSummary>
  now: number
  currentThread: string | null
  renaming: string | null
  onRenamed: () => void
  searching: boolean
  openChildren: ReadonlySet<string>
  onToggleChildren: (threadId: string) => void
  canClose: (thread: ThreadSummary) => boolean
  onClose: (thread: ThreadSummary, keyboard: boolean) => void
}

function ThreadRow({
  thread,
  status,
  ctx,
  lead,
}: {
  thread: ThreadSummary
  status: StatusKind | null
  ctx: RowContext
  lead?: ReactNode
}) {
  const tx = useCopy(threadListCopy)
  const { showChat, closeDrawer } = useShell()
  if (ctx.renaming === thread.id) return <RenameRow thread={thread} onDone={ctx.onRenamed} />
  const project = ctx.projects.get(thread.projectId) ?? null
  const current = ctx.currentThread === thread.id
  const closable = ctx.canClose(thread)
  const target = menuTargetValue({ kind: 'thread', threadId: thread.id })
  const hint = [
    thread.title,
    project ? projectHint(project) : null,
    tx.hintModel(
      PROVIDER_NAMES[thread.provider],
      thread.provider === 'antigravity' && thread.model === AGY_DEFAULT_MODEL
        ? copyOf(providerModelPickerCopy).agyDefault
        : thread.model,
    ),
    status ? statusLabel(status) : null,
  ].filter(Boolean)
  return (
    <li className="group/row relative min-w-0" data-thread-row={thread.id}>
      {lead}
      <Tooltip>
        <TooltipTrigger
          delay={300}
          render={
            <Link
              to={threadPath(thread.id)}
              onClick={() => {
                showChat(true)
                closeDrawer()
              }}
            />
          }
          className={cn(
            LIST_ROW,
            'h-9 gap-1.5 group-hover/row:bg-sidebar-accent sm:h-[34px] max-[1199px]:sm:h-8',
            lead && 'ps-9',
            closable && 'pointer-coarse:pe-10',
          )}
          data-active={current ? 'true' : undefined}
          aria-current={current ? 'page' : undefined}
          data-thread-item={thread.id}
          data-thread-pinned={thread.pinned ? 'true' : undefined}
          data-thread-status={status ?? undefined}
          {...{ [MENU_ATTR]: target }}
        >
          <span className={cn('min-w-0 flex-1 truncate text-sm', current && 'font-semibold text-foreground')}>
            {thread.title}
          </span>
          <ThreadStatus kind={status} />
          <span
            className={cn(
              'shrink-0 text-end text-muted-foreground text-xs tabular-nums pointer-fine:group-hover/row:invisible',
              closable && 'pointer-fine:min-w-11 pointer-fine:group-focus-within/row:invisible',
            )}
          >
            {formatListTime(thread.actedAt, ctx.now)}
          </span>
        </TooltipTrigger>
        <TooltipPopup side="right" align="start" className="max-w-72">
          <span className="flex flex-col gap-0.5 break-words">
            {hint.map((line, index) => (
              <span key={line} className={index ? 'text-muted-foreground' : 'font-medium'}>
                {line}
              </span>
            ))}
          </span>
        </TooltipPopup>
      </Tooltip>
      <MoreButton
        target={target}
        label={tx.more}
        className={closable ? 'end-7 top-1/2 -translate-y-1/2 group-focus-within/row:opacity-100' : undefined}
      />
      {closable ? (
        <Tooltip>
          <TooltipTrigger
            render={<Button variant="ghost" size="icon-xs" />}
            aria-label={tx.close(thread.title)}
            aria-description={tx.closeHint}
            data-thread-close={thread.id}
            {...{ [MENU_ATTR]: target }}
            onClick={(event) => ctx.onClose(thread, event.detail === 0)}
            className="absolute end-1 top-1/2 -translate-y-1/2 text-muted-foreground pointer-fine:opacity-0 pointer-coarse:size-8 pointer-coarse:after:hidden hover:bg-sidebar-border/60 hover:text-sidebar-accent-foreground group-hover/row:opacity-100 group-focus-within/row:opacity-100"
          >
            <X aria-hidden="true" className="size-3.5 opacity-100" />
          </TooltipTrigger>
          <TooltipPopup side="right">{tx.closeHint}</TooltipPopup>
        </Tooltip>
      ) : null}
    </li>
  )
}

function ThreadNodeRow({ node, ctx }: { node: ThreadNode; ctx: RowContext }) {
  const tx = useCopy(threadListCopy)
  const { thread, children } = node
  if (!children.length) {
    return <ThreadRow thread={thread} status={statusOf(node.attention, thread.pinned)} ctx={ctx} />
  }
  const open =
    ctx.searching || ctx.openChildren.has(thread.id) || (thread.id !== ctx.currentThread && node.containsCurrent)
  const listId = `thread-children-${thread.id}`
  const status = statusOf(open ? node.attention : node.collapsedAttention, thread.pinned)
  return (
    <>
      <ThreadRow
        thread={thread}
        status={status}
        ctx={ctx}
        lead={
          <button
            type="button"
            aria-expanded={open}
            aria-controls={listId}
            aria-label={(open ? tx.collapseChildren : tx.expandChildren)(thread.title)}
            data-thread-children-toggle={thread.id}
            onClick={() => ctx.onToggleChildren(thread.id)}
            className="absolute start-1.5 top-2 z-10 flex h-4 cursor-pointer items-center gap-0.5 rounded-sm px-0.5 text-xs text-muted-foreground tabular-nums leading-none outline-hidden ring-sidebar-ring transition-colors hover:bg-sidebar-border/60 hover:text-sidebar-accent-foreground focus-visible:ring-2"
          >
            {node.descendantCount}
            <ChevronRight aria-hidden="true" className={cn('size-3 transition-transform', open && 'rotate-90')} />
          </button>
        }
      />
      {open ? (
        <li className="min-w-0">
          <ul id={listId} className="flex flex-col gap-0.5 ps-3" data-thread-children={thread.id}>
            {children.map((child) => (
              <ThreadNodeRow key={child.thread.id} node={child} ctx={ctx} />
            ))}
          </ul>
        </li>
      ) : null}
    </>
  )
}

export function draftText(snippet: string) {
  return snippet ? copyOf(threadListCopy).draft(snippet) : copyOf(threadListCopy).draftEmpty
}

function DraftRow({ draft, current }: { draft: ListedDraft; current: boolean }) {
  const tx = useCopy(threadListCopy)
  const { showChat, closeDrawer } = useShell()

  const target = menuTargetValue({ kind: 'draft', projectId: draft.projectId })
  return (
    <li className="group/row relative min-w-0" data-thread-row="draft">
      <Link
        to={draftPath(draft.projectId)}
        onClick={() => {
          showChat(true)
          closeDrawer()
        }}
        className={cn(LIST_ROW, 'h-9 sm:h-[34px]')}
        title={draftText(draft.snippet)}
        data-active={current ? 'true' : undefined}
        aria-current={current ? 'page' : undefined}
        data-thread-item="draft"
        data-thread-draft={draft.projectId}
        {...{ [MENU_ATTR]: target }}
      >
        <span className="min-w-0 flex-1 truncate text-muted-foreground text-sm">{draftText(draft.snippet)}</span>
        <span className="size-4 shrink-0" />
      </Link>
      <MoreButton target={target} label={tx.more} />
    </li>
  )
}

function FoldRow({
  open,
  onToggle,
  label,
  icon,
  controls,
  ...rest
}: {
  open: boolean
  onToggle: () => void
  label: string
  icon?: ReactNode
  controls: string
} & { [key: `data-${string}`]: string }) {
  return (
    <li className="min-w-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={controls}
        onClick={onToggle}
        {...rest}
        className="flex h-8 w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg px-2 text-start text-muted-foreground text-xs outline-hidden ring-sidebar-ring transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2"
      >
        {icon}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <ChevronRight
          aria-hidden="true"
          className={cn('size-3.5 shrink-0 transition-transform', open && 'rotate-90')}
        />
      </button>
    </li>
  )
}

function useOpenChildren() {
  const raw = useSyncExternalStore(subscribePrefs, () => readPref(SIDEBAR_CHILDREN_OPEN_KEY))
  const open = useMemo(() => parseIdSet(raw), [raw])
  const toggle = useCallback((id: string) => writePref(SIDEBAR_CHILDREN_OPEN_KEY, toggleIdSet(open, id)), [open])
  return { open, toggle }
}

export function useSidebarThreads(active: SidebarActive) {
  const { threads, error: threadsError } = useThreads()
  const list = useCachedProjectList()
  const listError = useProjectListError()

  const deck = useDeck()
  const mounted = useMemo(() => keptDrafts(deck), [deck])
  const currentThread = active?.kind === 'conversation' ? active.threadId : null
  const currentDraft = active?.kind === 'conversation' && active.threadId === null ? active.projectId : null
  const listedDrafts = useListedDrafts(list?.projects, mounted, currentDraft)
  return {
    threads,
    threadsError,
    list,
    listError,
    listedDrafts,
    currentThread,
    currentDraft,
  }
}

type SidebarThreads = ReturnType<typeof useSidebarThreads>
export function ThreadRail({ data }: { data: SidebarThreads }) {
  const tx = useCopy(sidebarCopy)
  const { threads, list, currentThread, listedDrafts } = data
  const { closeDrawer, showChat } = useShell()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const now = useAttentionNow(threads)
  const needs = useNeedsRows(threads, now, currentThread)
  const projects = new Map(list?.projects.map((p) => [p.id, p]))
  const results = [
    ...[...projects.values()]
      .filter((p) => !p.problem)
      .map((p) => ({ projectId: p.id, title: projectLabel(p), path: projectPath(p.id) })),
    ...listedDrafts.map((d) => ({ projectId: d.projectId, title: draftText(d.snippet), path: draftPath(d.projectId) })),
    ...(threads ?? []).map((t) => ({ projectId: t.projectId, title: t.title, path: threadPath(t.id) })),
  ]
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen(true)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <Button
              size="icon"
              variant="ghost"
              title={tx.find}
              aria-label={tx.find}
              data-find-threads
              className="text-muted-foreground"
            />
          }
        >
          <Search />
        </PopoverTrigger>
        <PopoverPopup side="right" align="end" className="w-[min(22rem,calc(100vw-2rem))]">
          <Input placeholder={tx.find} aria-label={tx.find} value={query} onChange={(e) => setQuery(e.target.value)} />
          <div className="mt-2 max-h-[55svh] overflow-y-auto">
            {results.map((result) => {
              const project = projects.get(result.projectId)
              if (
                !project ||
                ![result.title, projectLabel(project), project.name]
                  .join(' ')
                  .toLowerCase()
                  .includes(query.trim().toLowerCase())
              )
                return null
              return (
                <Link
                  to={result.path}
                  key={result.path}
                  onClick={() => {
                    setOpen(false)
                    showChat(true)
                    closeDrawer()
                  }}
                  className="block rounded-lg p-2 text-sm hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset"
                  title={result.title}
                >
                  {result.path === projectPath(project.id) ? null : (
                    <span className="block truncate text-muted-foreground text-xs">{projectLabel(project)}</span>
                  )}
                  <span className="block truncate">{result.title}</span>
                </Link>
              )
            })}
            <p className="hidden px-2 py-4 text-muted-foreground text-sm only:block">{copyOf(threadListCopy).empty}</p>
          </div>
        </PopoverPopup>
      </Popover>
      <RailNeedsYou rows={needs} projects={projects} currentThread={currentThread} />
    </>
  )
}

export function ThreadsSection({
  data,
  pointerInside,
  projectId: filter,
}: {
  data: SidebarThreads
  pointerInside: boolean
  projectId: string | null
}) {
  const tx = useCopy(threadListCopy)
  const sx = useCopy(sidebarCopy)
  const { threads, threadsError, list, listError, listedDrafts, currentThread, currentDraft } = data
  const { showChat, closeDrawer } = useShell()
  const showProjectThreads = useShowProjectThreads()
  const [scope, setScope] = useState<ThreadScope>('all')
  const [search, setSearch] = useState(false)
  const [query, setQuery] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (currentDraft) setScope('all')
  }, [currentDraft])
  const now = useAttentionNow(threads)
  const held = useHeldOrder(threads, pointerInside)
  const children = useOpenChildren()
  const [olderOpen, setOlderOpen] = useState(false)

  const { menu, close } = useThreadMenu()
  const [renaming, setRenaming] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<ThreadConfirm | null>(null)
  const stopRenaming = useCallback(() => setRenaming(null), [])
  const projects = list?.projects ?? null
  const projectMap = useMemo(
    () => new Map((projects ?? []).map((project) => [project.id, project] as const)),
    [projects],
  )
  const model = useMemo(
    () =>
      threads
        ? threadListModel({
            threads: filter ? threads : [],
            drafts: filter ? listedDrafts : [],
            filter,
            currentThreadId: currentThread,
            now,
            actedOf: heldActedAt(held),
          })
        : null,
    [threads, listedDrafts, filter, currentThread, now, held],
  )
  const loaded = model !== null && projects !== null
  const failure = loaded ? null : ((projects ? null : listError) ?? (threads ? null : threadsError))

  const access = useDraftAccess(filter)
  const archive = useArchiveThread()
  const busy = useMemo(() => busyChildrenByParent(threads), [threads])
  const section = useRef<HTMLDivElement>(null)
  const closingIndex = useRef<number | null>(null)
  useLayoutEffect(() => {
    const index = closingIndex.current
    closingIndex.current = null
    if (index === null || !section.current || document.activeElement !== document.body) return
    const rows = section.current.querySelectorAll<HTMLElement>('[data-thread-item]')
    const next =
      rows[Math.min(index, rows.length - 1)] ?? section.current.querySelector<HTMLElement>('[data-thread-filter]')
    next?.focus()
  })
  const ctx: RowContext = {
    searching: !!query.trim(),
    projects: projectMap,
    now,
    currentThread,
    renaming,
    onRenamed: stopRenaming,
    openChildren: children.open,
    onToggleChildren: children.toggle,
    canClose: (thread) =>
      (thread.id !== currentThread || !!access.grant) && canCloseThread(thread, busy.get(thread.id)),
    onClose: async (thread, keyboard) => {
      const current = thread.id === currentThread
      if (current && !access.current()) return
      if (keyboard && section.current) {
        const rows = section.current.querySelectorAll<HTMLElement>('[data-thread-item]')
        closingIndex.current = [...rows].findIndex((row) => row.dataset.threadItem === thread.id)
      }
      const page = navigationCount()
      const closed = await archive(thread.id, true)
      if (!closed || !current || navigationCount() !== page || !access.current()) return
      showChat(true)
      navigate(draftPath(thread.projectId))
    },
  }
  const keyword = query.trim()
  const all = scope === 'all'
  const visible = model ? scopeThreads(model, scope, query) : null
  const { pinned, recent, older, drafts, archived } = visible ?? {}
  const listEmpty = loaded && visible && isEmptyList(visible)
  const start = () => {
    if (filter && !access.current()) return
    setScope('all')
    setQuery('')
    closeDrawer()
    showChat(true)
    navigate(filter ? draftPath(filter) : '/')
  }
  return (
    <>
      <SidebarGroup ref={section} aria-label={tx.threads} className="py-1">
        <div className="mb-1 flex h-8 min-w-0 items-center gap-0.5 text-muted-foreground">
          <Menu>
            <MenuTrigger
              className="flex h-7 min-w-0 items-center gap-1 rounded-md px-2 text-xs hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring"
              data-thread-filter={scope}
            >
              <span className="truncate">{all ? tx.threads : tx[scope]}</span>
              <ChevronDown className="size-3 shrink-0" />
            </MenuTrigger>
            <MenuPopup align="start">
              <MenuRadioGroup value={scope} onValueChange={(v) => setScope(v as ThreadScope)}>
                {(['all', 'pinned', 'archivedOnly'] as const).map((key) => (
                  <MenuRadioItem closeOnClick key={key} value={key} data-scope={key}>
                    {tx[key]}
                  </MenuRadioItem>
                ))}
              </MenuRadioGroup>
            </MenuPopup>
          </Menu>
          <Button
            variant="ghost"
            size="icon-sm"
            className="ms-auto shrink-0"
            aria-label={tx.search}
            title={tx.search}
            data-thread-search
            aria-expanded={search}
            onClick={() => {
              setSearch(!search)
              setQuery('')
              if (!search) requestAnimationFrame(() => searchRef.current?.focus())
            }}
          >
            <Search />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="shrink-0 focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={NEW_THREAD_LABEL()}
            title={NEW_THREAD_LABEL()}
            data-new-thread
            disabled={filter !== null && !access.grant}
            onClick={start}
          >
            <Plus />
          </Button>
        </div>
        {search ? (
          <Input
            ref={searchRef}
            aria-label={tx.search}
            placeholder={tx.search}
            className="mb-2"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation()
                setSearch(false)
                setQuery('')
              }
            }}
          />
        ) : null}
        <SidebarGroupContent>
          <ul className="flex flex-col gap-0.5" data-thread-list>
            {!loaded ? failure ? <ThreadListFailure text={failure} /> : <NavNote>{sx.loading}</NavNote> : null}
            {pinned?.map((node) => (
              <ThreadNodeRow key={node.thread.id} node={node} ctx={ctx} />
            ))}
            {drafts?.map((draft) => (
              <DraftRow key={draft.key} draft={draft} current={currentDraft === draft.projectId} />
            ))}
            {recent?.map((node) => (
              <ThreadNodeRow key={node.thread.id} node={node} ctx={ctx} />
            ))}
            {listEmpty ? <NavNote>{keyword || !all ? tx.empty : tx.noProjectThreads}</NavNote> : null}
            {older?.length && !keyword ? (
              <FoldRow
                open={olderOpen}
                onToggle={() => setOlderOpen(!olderOpen)}
                label={tx.older(older.length)}
                controls="thread-older"
                data-thread-older={String(older.length)}
              />
            ) : null}
            {older?.length && (olderOpen || keyword) ? (
              <li className="min-w-0">
                <ul id="thread-older">
                  {older.map((node) => (
                    <ThreadNodeRow key={node.thread.id} node={node} ctx={ctx} />
                  ))}
                </ul>
              </li>
            ) : null}
            {archived?.map((thread) => (
              <ThreadRow key={thread.id} thread={thread} status={null} ctx={ctx} />
            ))}
          </ul>
        </SidebarGroupContent>
      </SidebarGroup>
      <ThreadMenu
        menu={menu}
        close={close}
        deps={{
          threads,
          drafts: listedDrafts,
          filter,
          currentThread,
          currentDraft,
          onRename: setRenaming,
          onConfirm: setConfirm,
          onFilter: (id) => {
            if (!id) return
            if (id !== filter) navigate(projectPath(id))
            showProjectThreads(id)
          },
        }}
      />
      <ThreadConfirmDialog confirm={confirm} onClose={() => setConfirm(null)} currentThread={currentThread} />
    </>
  )
}
