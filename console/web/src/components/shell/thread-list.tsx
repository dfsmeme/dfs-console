import { copyOf } from '@dfs/contracts'
import { ErrorText } from '@dfs/ui/components/error-text'
import { type StatusKind, StatusMark } from '@dfs/ui/components/status-mark'
import { Button } from '@dfs/ui/components/ui/button'
import { Input } from '@dfs/ui/components/ui/input'
import {
  Menu,
  MenuGroup,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from '@dfs/ui/components/ui/menu'
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@dfs/ui/components/ui/sidebar'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { Tooltip, TooltipPopup, TooltipTrigger } from '@dfs/ui/components/ui/tooltip'
import { cn } from '@dfs/ui/lib/utils'
import { Archive, Check, ChevronDown, ChevronRight, Ellipsis, MessageSquare, RotateCw, X } from 'lucide-react'
import { type ReactNode, useCallback, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { PROVIDER_NAMES } from '@/components/chat/provider-icons'
import { MENU_ROW_CLASS } from '@/components/item-menu'
import { useAttentionNow } from '@/lib/attention-clock'
import { keptDrafts, useDeck } from '@/lib/deck'
import { useListedDrafts } from '@/lib/draft-content'
import { formatListTime } from '@/lib/format'
import { useHeldOrder } from '@/lib/held-order'
import { readPref, SIDEBAR_CHILDREN_OPEN_KEY, subscribePrefs, writePref } from '@/lib/layout-prefs'
import { labelBesideBadge } from '@/lib/project-badge'
import { refreshProjectList, useCachedProjectList, useProjectListError } from '@/lib/projects'
import { Link, navigate } from '@/lib/router'
import { draftPath, threadPath } from '@/lib/routes'
import { renameThread } from '@/lib/thread-actions'
import { useThreadFilter } from '@/lib/thread-filter'
import {
  descendantsOf,
  heldActedAt,
  isEmptyList,
  type ListedDraft,
  nodeAttention,
  parseIdSet,
  statusOf,
  type ThreadNode,
  threadListModel,
  toggleIdSet,
} from '@/lib/thread-list'
import { MENU_ATTR, menuTargetValue, type ThreadMenuTarget } from '@/lib/thread-menu'
import { beginRename } from '@/lib/thread-title'
import { reloadThreads, useThreads } from '@/lib/threads'
import { type ProjectSummary, THREAD_TITLE_MAX, type ThreadSummary } from '../../../../shared/api'
import { projectHint, projectLabel } from '../../../../shared/project-title'
import { mostUrgent } from '../../../../shared/thread-attention'
import { sidebarCopy } from '../../copy/components/shell/sidebar'
import { threadListCopy } from '../../copy/components/shell/thread-list'
import { useCopy } from '../../lib/language'
import { NeedsYouSection, RailNeedsYou, useNeedsRows } from './needs-you'
import { ProjectBadge } from './project-badge'
import { useShell } from './shell-context'
import type { SidebarActive } from './sidebar'
import { menuRow, type ThreadConfirm, ThreadConfirmDialog, ThreadMenu, useThreadMenu } from './thread-menu'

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

export function SmallBadge({ project, className }: { project: ProjectSummary | null; className?: string }) {
  return (
    <ProjectBadge
      project={project}
      className={cn('h-3.5 w-4 shrink-0 rounded-[4px] font-semibold text-[7.5px] [&_svg]:size-2.5', className)}
    />
  )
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
  'flex h-11 w-full min-w-0 items-center gap-2 rounded-lg px-2 text-start text-sidebar-foreground outline-hidden ring-sidebar-ring transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 data-[active=true]:bg-sidebar-accent data-[menu-open=true]:bg-sidebar-accent',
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

export function MoreButton({ target, label }: { target: string; label: string }) {
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={label}
      {...{ [MENU_ATTR]: target }}
      data-thread-more
      onClick={(event) => openMenuFrom(event.currentTarget)}
      className="absolute end-1 bottom-1 grid size-6 cursor-pointer place-items-center rounded-md text-muted-foreground opacity-0 outline-hidden transition-colors pointer-coarse:hidden hover:bg-sidebar-border/60 hover:text-sidebar-accent-foreground group-hover/row:opacity-100"
    >
      <Ellipsis aria-hidden="true" className="size-4" />
    </button>
  )
}

export function RowLines({
  project,
  time,
  title,
  titleClassName,
  topClassName,
}: {
  project: ProjectSummary | null
  time: string | null
  title: ReactNode
  titleClassName?: string
  topClassName?: string
}) {
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className={cn('flex min-w-0 items-center gap-1.5 text-muted-foreground text-xs leading-4', topClassName)}>
        <SmallBadge project={project} />
        <span className="min-w-0 truncate">{project ? labelBesideBadge(projectLabel(project)) : null}</span>
        {time ? (
          <>
            <span aria-hidden="true">·</span>
            <span className="shrink-0">{time}</span>
          </>
        ) : null}
      </span>
      <span className={cn('min-w-0 truncate text-sm leading-5', titleClassName)}>{title}</span>
    </span>
  )
}

interface RowContext {
  projects: ReadonlyMap<string, ProjectSummary>
  now: number
  currentThread: string | null
  renaming: string | null
  onRenamed: () => void
  openChildren: ReadonlySet<string>
  onToggleChildren: (threadId: string) => void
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
  const target = menuTargetValue({ kind: 'thread', threadId: thread.id })
  const hint = [
    thread.title,
    project ? projectHint(project) : null,
    tx.hintModel(PROVIDER_NAMES[thread.provider], thread.model),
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
          className={LIST_ROW}
          data-active={current ? 'true' : undefined}
          aria-current={current ? 'page' : undefined}
          data-thread-item={thread.id}
          data-thread-pinned={thread.pinned ? 'true' : undefined}
          data-thread-status={status ?? undefined}
          {...{ [MENU_ATTR]: target }}
        >
          <RowLines
            project={project}
            time={formatListTime(thread.actedAt, ctx.now)}
            title={thread.title}
            titleClassName={current ? 'font-semibold' : undefined}
            topClassName={lead ? 'pe-3' : undefined}
          />
          <span className="mt-auto mb-[5px] grid size-4 shrink-0 place-items-center pointer-fine:group-hover/row:invisible">
            <ThreadStatus kind={status} />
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
      <MoreButton target={target} label={tx.more} />
    </li>
  )
}

function ThreadNodeRow({ node, ctx }: { node: ThreadNode; ctx: RowContext }) {
  const tx = useCopy(threadListCopy)
  const { thread, children } = node
  if (!children.length) {
    return <ThreadRow thread={thread} status={statusOf(nodeAttention(node, ctx.now, true), thread.pinned)} ctx={ctx} />
  }
  const below = descendantsOf(node)
  const open = ctx.openChildren.has(thread.id) || below.some((each) => each.id === ctx.currentThread)
  const listId = `thread-children-${thread.id}`
  const status = statusOf(nodeAttention(node, ctx.now, open), thread.pinned)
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
            className="absolute end-1.5 top-1 z-10 flex h-4 cursor-pointer items-center gap-0.5 rounded-sm px-0.5 text-[11px] text-muted-foreground tabular-nums leading-none outline-hidden ring-sidebar-ring transition-colors hover:bg-sidebar-border/60 hover:text-sidebar-accent-foreground focus-visible:ring-2"
          >
            {below.length}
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

function DraftRow({ draft, ctx, current }: { draft: ListedDraft; ctx: RowContext; current: boolean }) {
  const tx = useCopy(threadListCopy)
  const { showChat, closeDrawer } = useShell()
  const project = ctx.projects.get(draft.projectId) ?? null
  const target = menuTargetValue({ kind: 'draft', projectId: draft.projectId })
  return (
    <li className="group/row relative min-w-0" data-thread-row="draft">
      <Link
        to={draftPath(draft.projectId)}
        onClick={() => {
          showChat(true)
          closeDrawer()
        }}
        className={LIST_ROW}
        title={draftText(draft.snippet)}
        data-active={current ? 'true' : undefined}
        aria-current={current ? 'page' : undefined}
        data-thread-item="draft"
        data-thread-draft={draft.projectId}
        {...{ [MENU_ATTR]: target }}
      >
        <RowLines
          project={project}
          time={null}
          title={draftText(draft.snippet)}
          titleClassName="text-muted-foreground italic"
        />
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

function FilterMenu({
  projects,
  filter,
  onFilter,
}: {
  projects: readonly ProjectSummary[]
  filter: string | null
  onFilter: (projectId: string | null) => void
}) {
  const tx = useCopy(threadListCopy)
  const chosen = filter ? (projects.find((project) => project.id === filter) ?? null) : null
  return (
    <div className="flex min-w-0 items-center gap-0.5">
      <Menu>
        <MenuTrigger
          aria-label={tx.filterLabel}
          data-thread-filter={filter ?? ''}
          className="flex h-6 min-w-0 cursor-pointer items-center gap-1 rounded-md px-1.5 text-muted-foreground text-xs outline-hidden ring-sidebar-ring transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 data-popup-open:bg-sidebar-accent"
        >
          {chosen ? <SmallBadge project={chosen} /> : null}
          <span className="min-w-0 truncate">{chosen ? labelBesideBadge(projectLabel(chosen)) : tx.allProjects}</span>
          <ChevronDown aria-hidden="true" className="size-3 shrink-0" />
        </MenuTrigger>
        <MenuPopup align="end" className="w-[min(16rem,calc(100vw-2rem))]">
          <FilterItems projects={projects} filter={filter} onFilter={onFilter} />
        </MenuPopup>
      </Menu>
      {chosen ? (
        <button
          type="button"
          aria-label={tx.clearFilter}
          title={tx.clearFilter}
          data-thread-filter-clear
          onClick={() => onFilter(null)}
          className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground outline-hidden ring-sidebar-ring transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2"
        >
          <X aria-hidden="true" className="size-3.5" />
        </button>
      ) : null}
    </div>
  )
}

function FilterItems({
  projects,
  filter,
  onFilter,
}: {
  projects: readonly ProjectSummary[]
  filter: string | null
  onFilter: (projectId: string | null) => void
}) {
  const tx = useCopy(threadListCopy)
  return (
    <MenuRadioGroup value={filter ?? ''} onValueChange={(value: string) => onFilter(value || null)}>
      <MenuRadioItem value="" data-thread-filter-item="">
        {tx.allProjects}
      </MenuRadioItem>
      {projects.map((project) => (
        <MenuRadioItem
          key={project.id}
          value={project.id}
          title={projectHint(project)}
          data-thread-filter-item={project.id}
        >
          <span className="flex min-w-0 items-center gap-2">
            <SmallBadge project={project} />
            <span className="min-w-0 truncate">{labelBesideBadge(projectLabel(project))}</span>
          </span>
        </MenuRadioItem>
      ))}
    </MenuRadioGroup>
  )
}

function useOpenChildren() {
  const raw = useSyncExternalStore(subscribePrefs, () => readPref(SIDEBAR_CHILDREN_OPEN_KEY))
  const open = useMemo(() => parseIdSet(raw), [raw])
  const toggle = useCallback((id: string) => writePref(SIDEBAR_CHILDREN_OPEN_KEY, toggleIdSet(open, id)), [open])
  return { open, toggle }
}

function RailThreads({
  nodes,
  drafts,
  projects,
  filter,
  onFilter,
  now,
  currentThread,
  failure,
  loading,
}: {
  nodes: ThreadNode[]
  drafts: ListedDraft[]
  projects: readonly ProjectSummary[]
  filter: string | null
  onFilter: (projectId: string | null) => void
  now: number
  currentThread: string | null
  failure: string | null
  loading: boolean
}) {
  const tx = useCopy(threadListCopy)
  const sx = useCopy(sidebarCopy)
  const { showChat, closeDrawer } = useShell()
  const byId = new Map(projects.map((project) => [project.id, project] as const))
  const urgent = mostUrgent(nodes.map((node) => nodeAttention(node, now)))
  const chosen = filter ? (byId.get(filter) ?? null) : null
  const go = (path: string) => {
    closeDrawer()
    showChat(true)
    navigate(path)
  }
  return (
    <SidebarMenuItem>
      <Menu>
        <MenuTrigger
          render={
            <SidebarMenuButton
              tooltip={urgent ? tx.threadsWith(statusLabel(urgent)) : tx.threads}
              aria-label={urgent ? tx.threadsWith(statusLabel(urgent)) : tx.threads}
              data-sidebar-threads
              className="relative overflow-visible data-popup-open:bg-sidebar-accent"
            />
          }
        >
          <MessageSquare aria-hidden="true" />
          {urgent ? (
            <span className="-top-0.5 -right-0.5 absolute grid size-3 place-items-center rounded-full bg-sidebar">
              <StatusMark kind={urgent} label={statusLabel(urgent)} dot className="size-2" />
            </span>
          ) : null}
        </MenuTrigger>
        <MenuPopup align="start" side="right" className="w-[min(20rem,calc(100vw-2rem))]">
          <MenuSub>
            <MenuSubTrigger data-thread-filter={filter ?? ''}>
              <span className="min-w-0 flex-1 truncate text-muted-foreground">
                {tx.filterIs(chosen ? projectLabel(chosen) : tx.allProjects)}
              </span>
            </MenuSubTrigger>
            <MenuSubPopup>
              <FilterItems projects={projects} filter={filter} onFilter={onFilter} />
            </MenuSubPopup>
          </MenuSub>
          <MenuSeparator />
          {loading ? <p className="px-2 py-1.5 text-muted-foreground text-sm">{sx.loading}</p> : null}
          {failure ? (
            <>
              <p className="px-2 py-1.5 text-muted-foreground text-sm" data-thread-list-failed>
                {THREAD_LIST_FAILED()}
                <ErrorText text={failure} />
              </p>
              <MenuItem closeOnClick={false} onClick={retryThreadList}>
                <RotateCw aria-hidden="true" />
                {sx.retry}
              </MenuItem>
            </>
          ) : null}
          {!loading && !failure && !nodes.length && !drafts.length ? (
            <p className="px-2 py-1.5 text-muted-foreground text-sm">{filter ? tx.noProjectThreads : tx.noThreads}</p>
          ) : null}
          <MenuGroup>
            {drafts.map((draft) => (
              <MenuItem key={draft.key} onClick={() => go(draftPath(draft.projectId))} className="gap-2 py-1.5">
                <RowLines
                  project={byId.get(draft.projectId) ?? null}
                  time={null}
                  title={draftText(draft.snippet)}
                  titleClassName="text-muted-foreground italic"
                />
              </MenuItem>
            ))}
            {nodes.map((node) => {
              const { thread } = node
              const selected = thread.id === currentThread
              const status = statusOf(nodeAttention(node, now), thread.pinned)
              return (
                <MenuItem
                  key={thread.id}
                  onClick={() => go(threadPath(thread.id))}
                  aria-current={selected ? 'true' : undefined}
                  data-thread-menu-item={thread.id}
                  className={cn('gap-2 py-1.5', selected && 'bg-accent')}
                >
                  <RowLines
                    project={byId.get(thread.projectId) ?? null}
                    time={formatListTime(thread.actedAt, now)}
                    title={thread.title}
                    titleClassName={selected ? 'font-semibold' : undefined}
                  />
                  <span className="grid size-4 shrink-0 place-items-center">
                    {selected ? <Check className="size-3.5" /> : <ThreadStatus kind={status} />}
                  </span>
                </MenuItem>
              )
            })}
          </MenuGroup>
        </MenuPopup>
      </Menu>
    </SidebarMenuItem>
  )
}

export function useSidebarThreads(active: SidebarActive) {
  const { threads, error: threadsError } = useThreads()
  const list = useCachedProjectList()
  const listError = useProjectListError()
  const [filter, setFilter] = useThreadFilter(list?.projects ?? null)
  const deck = useDeck()
  const listed = useListedDrafts()
  const drafts = useMemo(() => keptDrafts(deck), [deck])
  const listedDrafts = useMemo(
    () =>
      drafts.flatMap((draft) => {
        const content = listed.get(draft.key)
        return content ? [{ ...draft, snippet: content.snippet }] : []
      }),
    [drafts, listed],
  )
  const currentThread = active?.kind === 'conversation' ? active.threadId : null
  const currentDraft = active?.kind === 'conversation' && active.threadId === null ? active.projectId : null
  return {
    threads,
    threadsError,
    list,
    listError,
    filter,
    setFilter,
    drafts,
    listedDrafts,
    currentThread,
    currentDraft,
  }
}

export function ThreadsSection({ active, pointerInside }: { active: SidebarActive; pointerInside: boolean }) {
  const tx = useCopy(threadListCopy)
  const sx = useCopy(sidebarCopy)
  const {
    threads,
    threadsError,
    list,
    listError,
    filter,
    setFilter,
    drafts,
    listedDrafts,
    currentThread,
    currentDraft,
  } = useSidebarThreads(active)
  const { state, isMobile } = useSidebar()
  const railed = state === 'collapsed' && !isMobile
  const now = useAttentionNow(threads)
  const held = useHeldOrder(threads, pointerInside)
  const needs = useNeedsRows(threads, now, currentThread)
  const children = useOpenChildren()
  const [olderOpen, setOlderOpen] = useState(false)
  const [archivedOpen, setArchivedOpen] = useState(false)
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
            threads,
            drafts: listedDrafts,
            filter,
            currentThreadId: currentThread,
            now,
            actedOf: heldActedAt(held),
          })
        : null,
    [threads, listedDrafts, filter, currentThread, now, held],
  )
  const everything = useMemo(
    () => (threads ? threadListModel({ threads, drafts: listedDrafts, now }) : null),
    [threads, listedDrafts, now],
  )
  const loaded = model !== null && projects !== null
  const failure = loaded ? null : ((projects ? null : listError) ?? (threads ? null : threadsError))

  if (loaded && everything && isEmptyList(everything)) return null

  if (railed) {
    return (
      <SidebarGroup aria-label={tx.threads} className="py-1 group-data-[collapsible=icon]:px-3">
        <SidebarGroupContent>
          <SidebarMenu className="items-center">
            <RailNeedsYou rows={needs} projects={projectMap} currentThread={currentThread} />
            <RailThreads
              nodes={model ? [...model.pinned, ...model.recent, ...model.older] : []}
              drafts={model?.drafts ?? []}
              projects={projects ?? []}
              filter={filter}
              onFilter={setFilter}
              now={now}
              currentThread={currentThread}
              failure={failure}
              loading={!loaded && !failure}
            />
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
    )
  }

  const ctx: RowContext = {
    projects: projectMap,
    now,
    currentThread,
    renaming,
    onRenamed: stopRenaming,
    openChildren: children.open,
    onToggleChildren: children.toggle,
  }
  const listEmpty = loaded && model && !model.pinned.length && !model.drafts.length && !model.recent.length
  return (
    <>
      <NeedsYouSection rows={needs} projects={projectMap} currentThread={currentThread} />
      <SidebarGroup aria-labelledby="thread-list-label" className="py-1">
        <div className="flex h-8 min-w-0 items-center justify-between gap-1 ps-2 pe-0.5">
          <h2 id="thread-list-label" className="shrink-0 font-medium text-sidebar-foreground/70 text-xs">
            {tx.threads}
          </h2>
          {projects?.length ? <FilterMenu projects={projects} filter={filter} onFilter={setFilter} /> : null}
        </div>
        <SidebarGroupContent>
          <ul className="flex flex-col gap-0.5" data-thread-list>
            {!loaded ? failure ? <ThreadListFailure text={failure} /> : <NavNote>{sx.loading}</NavNote> : null}
            {model?.pinned.map((node) => (
              <ThreadNodeRow key={node.thread.id} node={node} ctx={ctx} />
            ))}
            {model?.pinned.length && (model.drafts.length || model.recent.length) ? (
              <li aria-hidden="true" className="mx-2 my-1 h-px bg-sidebar-border" />
            ) : null}
            {model?.drafts.map((draft) => (
              <DraftRow key={draft.key} draft={draft} ctx={ctx} current={currentDraft === draft.projectId} />
            ))}
            {model?.recent.map((node) => (
              <ThreadNodeRow key={node.thread.id} node={node} ctx={ctx} />
            ))}
            {listEmpty ? <NavNote>{filter ? tx.noProjectThreads : tx.noThreads}</NavNote> : null}
            {model?.older.length ? (
              <FoldRow
                open={olderOpen}
                onToggle={() => setOlderOpen((open) => !open)}
                label={tx.older(model.older.length)}
                controls="thread-older"
                data-thread-older={String(model.older.length)}
              />
            ) : null}
            {model?.older.length && olderOpen ? (
              <li className="min-w-0">
                <ul id="thread-older" className="flex flex-col gap-0.5">
                  {model.older.map((node) => (
                    <ThreadNodeRow key={node.thread.id} node={node} ctx={ctx} />
                  ))}
                </ul>
              </li>
            ) : null}
            {model?.archived.length ? (
              <FoldRow
                open={archivedOpen}
                onToggle={() => setArchivedOpen((open) => !open)}
                label={tx.archived(model.archived.length)}
                icon={<Archive aria-hidden="true" className="size-3.5 shrink-0" />}
                controls="thread-archived"
                data-thread-archived={String(model.archived.length)}
              />
            ) : null}
            {model?.archived.length && archivedOpen ? (
              <li className="min-w-0">
                <ul id="thread-archived" className="flex flex-col gap-0.5">
                  {model.archived.map((thread) => (
                    <ThreadRow key={thread.id} thread={thread} status={null} ctx={ctx} />
                  ))}
                </ul>
              </li>
            ) : null}
          </ul>
        </SidebarGroupContent>
      </SidebarGroup>
      <ThreadMenu
        menu={menu}
        close={close}
        deps={{
          threads,
          drafts,
          filter,
          currentThread,
          currentDraft,
          onRename: setRenaming,
          onConfirm: setConfirm,
          onFilter: setFilter,
        }}
      />
      <ThreadConfirmDialog confirm={confirm} onClose={() => setConfirm(null)} currentThread={currentThread} />
    </>
  )
}

export function isDraftListed(drafts: readonly ListedDraft[], projectId: string | null) {
  return projectId !== null && drafts.some((draft) => draft.projectId === projectId)
}
