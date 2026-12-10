import { bothOf, colon, copyOf, type LocalizedText, localized } from '@dfs/contracts'
import {
  Archive,
  ArchiveRestore,
  Check,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  CircleAlert,
  CircleSlash,
  Copy,
  ExternalLink,
  FolderKanban,
  FolderOpen,
  LayoutList,
  Link2,
  type LucideIcon,
  MessageSquare,
  MessageSquareDashed,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  RotateCw,
  Settings,
  SquarePen,
  Trash2,
  X,
} from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { ProviderIcon } from '@/components/chat/provider-icons'
import { GroupedThreadMenu, THREAD_LIST_FAILED } from '@/components/chat/thread-switcher'
import { ErrorText } from '@/components/error-text'
import {
  copyWithToast,
  ItemMenu,
  ItemMenuGroups,
  type ItemMenuState,
  ItemMenuTitle,
  MENU_ROW_CLASS,
  useItemMenu,
} from '@/components/item-menu'
import { pluginIcon } from '@/components/plugin-icon'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  Sidebar as SidebarRoot,
  SidebarSeparator,
  useSidebar,
} from '@/components/ui/sidebar'
import { Spinner } from '@/components/ui/spinner'
import { toastManager } from '@/components/ui/toast'
import { TooltipProvider } from '@/components/ui/tooltip'
import { type KeptDraft, keptDrafts, useDeck } from '@/lib/deck'
import { useGlobalPlugins } from '@/lib/global-plugins'
import { readPref, SIDEBAR_CHILDREN_KEY, SIDEBAR_GROUPS_KEY, subscribePrefs, writePref } from '@/lib/layout-prefs'
import { PLUGIN_MENU_ATTR, type PluginMenuAction, pluginMenuModel } from '@/lib/plugin-menu'
import { openDeleteProject } from '@/lib/project-delete'
import { GROUP_MENU_ATTR, type GroupMenuAction, groupMenuModel } from '@/lib/project-menu'
import { knowProjectPlugins, useProjectEntry } from '@/lib/project-plugins'
import { refreshProjectList, useCachedProjectList, useProjectListError } from '@/lib/projects'
import { Link, navigate } from '@/lib/router'
import { conversationPath, draftPath, pagePath, panelUrl, projectPath, threadPath } from '@/lib/routes'
import { useSettings } from '@/lib/settings'
import { settingsPath } from '@/lib/settings-sections'
import { renameThread } from '@/lib/thread-actions'
import {
  descendantsOf,
  groupThreads,
  parseCollapsedGroups,
  type ThreadGroup,
  type ThreadNode,
  threadTree,
  toggleCollapsedGroup,
} from '@/lib/thread-groups'
import { DRAFT_LABEL, MENU_ATTR, menuTargetValue, type ThreadMenuTarget } from '@/lib/thread-menu'
import { attentionLabel, threadsAttention } from '@/lib/thread-switcher'
import { beginRename, shortTitle } from '@/lib/thread-title'
import { reloadThreads, threadsActivity, useThreads } from '@/lib/threads'
import { cn } from '@/lib/utils'
import {
  type PluginStatus,
  type SubtaskStatus,
  THREAD_TITLE_MAX,
  type ThreadState,
  type ThreadSummary,
} from '../../../../shared/api'
import { pluginSectionId } from '../../../../shared/plugin-sections'
import { projectHint, projectLabel } from '../../../../shared/project-title'
import { sidebarCopy } from '../../copy/components/shell/sidebar'
import { useCopy } from '../../lib/language'
import { NewThreadMenu } from './new-thread-menu'
import { ProjectBadge } from './project-badge'
import { useShell } from './shell-context'
import { menuRow, type ThreadConfirm, ThreadConfirmDialog, ThreadMenu, useThreadMenu } from './thread-menu'

export interface SidebarConversation {
  projectId: string
  threadId: string | null
}

export type SidebarActive =
  | { kind: 'projects' }
  | { kind: 'settings' }
  | { kind: 'page'; pluginId: string }
  | { kind: 'conversation'; projectId: string; threadId: string | null; tab: string | null }
  | null

export const SIDEBAR_WIDTH = '15rem'
export const SIDEBAR_WIDTH_ICON = '3.5rem'
export const NO_THREADS_HINT = (): string => copyOf(sidebarCopy).noThreads
const HINT_DELAY_MS = 300

function NavGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <SidebarSeparator className="mx-auto my-1 hidden w-8 bg-border first:hidden group-data-[collapsible=icon]:block" />
      <SidebarGroup aria-label={label} className="py-1 group-data-[collapsible=icon]:px-3">
        <SidebarGroupLabel>
          <h2 className="truncate">{label}</h2>
        </SidebarGroupLabel>
        <SidebarGroupContent>
          <SidebarMenu className="gap-0.5 group-data-[collapsible=icon]:items-center">{children}</SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
    </>
  )
}

function NavNote({ children }: { children: ReactNode }) {
  return <li className="px-2 py-1.5 text-muted-foreground text-xs group-data-[collapsible=icon]:hidden">{children}</li>
}

export function retryThreadList() {
  void reloadThreads()
  refreshProjectList().catch(() => {})
}

function ThreadListFailure({ text }: { text: string }) {
  const tx = useCopy(sidebarCopy)

  return (
    <li
      className="flex flex-col items-start gap-2 px-2 py-1.5 text-muted-foreground text-xs group-data-[collapsible=icon]:hidden"
      data-thread-list-failed
    >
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

function NavLink({
  to,
  label,
  hint,
  icon: Icon,
  leading,
  current,
  trailing,
  badge,
  onSelect,
  className,
  ...rest
}: {
  to: string
  label: string
  hint?: string
  icon?: LucideIcon
  leading?: ReactNode
  current: boolean
  trailing?: ReactNode
  badge?: ReactNode
  onSelect?: () => void
  className?: string
} & { [key: `data-${string}`]: string | undefined }) {
  const { closeDrawer } = useShell()
  const { state, isMobile } = useSidebar()
  const collapsed = state === 'collapsed' && !isMobile
  return (
    <SidebarMenuItem className="min-w-0">
      <SidebarMenuButton
        {...rest}
        isActive={current}
        tooltip={hint ?? label}
        className={cn(trailing ? 'pe-8' : undefined, className)}
        aria-current={current ? 'page' : undefined}
        aria-label={collapsed ? (hint ?? label) : undefined}
        title={collapsed ? undefined : (hint ?? label)}
        onClick={() => {
          onSelect?.()
          closeDrawer()
        }}
        render={<Link to={to} />}
      >
        {leading ?? (Icon ? <Icon aria-hidden="true" /> : null)}
        <span className={cn('min-w-0 truncate', !badge && 'flex-1')}>{label}</span>
        {badge}
      </SidebarMenuButton>
      {trailing ? <SidebarMenuBadge>{trailing}</SidebarMenuBadge> : null}
    </SidebarMenuItem>
  )
}

export function ActivityMark({ state, className }: { state: ThreadState; className?: string }) {
  const tx = useCopy(sidebarCopy)

  if (state === 'running') {
    return <Spinner data-thread-activity="running" aria-label={tx.running} className={cn('size-3.5', className)} />
  }
  if (state === 'waiting') {
    return (
      <span
        data-thread-activity="waiting"
        role="img"
        aria-label={tx.waiting}
        className={cn('size-2 shrink-0 rounded-full bg-warning', className)}
      />
    )
  }
  return null
}

const SUBTASK_MARKS: Partial<Record<SubtaskStatus, { icon: LucideIcon; label: LocalizedText; className: string }>> = {
  completed: { icon: Check, label: bothOf(sidebarCopy, 'completed'), className: 'text-success' },
  failed: { icon: CircleAlert, label: bothOf(sidebarCopy, 'failed'), className: 'text-destructive' },
  interrupted: { icon: CircleSlash, label: bothOf(sidebarCopy, 'interrupted'), className: 'text-muted-foreground' },
  cancelled: { icon: CircleSlash, label: bothOf(sidebarCopy, 'cancelled'), className: 'text-muted-foreground' },
}

export function SubtaskMark({ status, className }: { status: SubtaskStatus; className?: string }) {
  const mark = SUBTASK_MARKS[status]
  if (!mark) return null
  const Icon = mark.icon
  return (
    <Icon
      role="img"
      aria-label={localized(mark.label)}
      data-subtask-status={status}
      className={cn('size-3.5 shrink-0', mark.className, className)}
    />
  )
}

function useCollapsedSet(key: string) {
  const raw = useSyncExternalStore(subscribePrefs, () => readPref(key))
  const collapsed = useMemo(() => parseCollapsedGroups(raw), [raw])
  const toggle = useCallback((id: string) => writePref(key, toggleCollapsedGroup(collapsed, id)), [collapsed, key])
  return { collapsed, toggle }
}

const THREAD_ROW = cn(MENU_ROW_CLASS, 'data-[menu-open=true]:bg-sidebar-accent')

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
    <SidebarMenuItem className="min-w-0">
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
    </SidebarMenuItem>
  )
}

interface ThreadRowsProps {
  active: SidebarActive
  renaming: string | null
  onRenamed: () => void
  collapsedChildren: ReadonlySet<string>
  onToggleChildren: (threadId: string) => void
}

function threadMark(thread: ThreadSummary, hidden: ThreadState) {
  if (thread.state !== 'idle') return <ActivityMark state={thread.state} />
  if (thread.subtask) return <SubtaskMark status={thread.subtask.status} />
  return hidden === 'idle' ? null : <ActivityMark state={hidden} />
}

function ThreadRow({
  thread,
  active,
  renaming,
  onRenamed,
  hidden = 'idle',
}: ThreadRowsProps & { thread: ThreadSummary; hidden?: ThreadState }) {
  const tx = useCopy(sidebarCopy)

  const { showChat } = useShell()
  const conversation = active?.kind === 'conversation' ? active : null
  if (renaming === thread.id) return <RenameRow thread={thread} onDone={onRenamed} />
  const target = menuTargetValue({ kind: 'thread', threadId: thread.id })
  return (
    <NavLink
      to={threadPath(thread.id)}
      label={shortTitle(thread.title)}
      hint={thread.title}
      leading={<ProviderIcon provider={thread.provider} className="opacity-80" />}
      current={conversation?.threadId === thread.id}
      onSelect={() => showChat(true)}
      trailing={threadMark(thread, hidden)}
      badge={
        thread.pinned ? (
          <Pin role="img" aria-label={tx.pinned} className="size-3 shrink-0 text-muted-foreground" data-thread-pin />
        ) : null
      }
      className={THREAD_ROW}
      data-thread-item={thread.id}
      data-thread-pinned={thread.pinned ? 'true' : undefined}
      {...{ [MENU_ATTR]: target }}
    />
  )
}

function ThreadNodeRow({ node, ...rows }: ThreadRowsProps & { node: ThreadNode }) {
  const { thread, children } = node
  if (!children.length) return <ThreadRow thread={thread} {...rows} />
  const below = descendantsOf(node)
  const current = rows.active?.kind === 'conversation' ? rows.active.threadId : null
  const open = !rows.collapsedChildren.has(thread.id) || below.some((each) => each.id === current)
  const listId = `thread-children-${thread.id}`
  return (
    <li className="relative min-w-0" data-thread-node={thread.id}>
      <SidebarMenu className="gap-0.5">
        <ThreadRow thread={thread} hidden={open ? 'idle' : threadsActivity(below)} {...rows} />
      </SidebarMenu>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={(open ? copyOf(sidebarCopy).collapseChildren : copyOf(sidebarCopy).expandChildren)(
          shortTitle(thread.title),
        )}
        data-thread-children-toggle={thread.id}
        onClick={() => rows.onToggleChildren(thread.id)}
        className="-start-3 absolute top-0 grid h-8 w-3 cursor-pointer place-items-center rounded-sm text-muted-foreground outline-hidden ring-sidebar-ring transition-colors hover:text-sidebar-accent-foreground focus-visible:ring-2"
      >
        <ChevronRight aria-hidden="true" className={cn('size-3 transition-transform', open && 'rotate-90')} />
      </button>
      {open ? (
        <SidebarMenu id={listId} className="mt-0.5 gap-0.5 ps-3" data-thread-children={thread.id}>
          {children.map((child) => (
            <ThreadNodeRow key={child.thread.id} node={child} {...rows} />
          ))}
        </SidebarMenu>
      ) : null}
    </li>
  )
}

function DraftRow({ group, ...rows }: ThreadRowsProps & { group: ThreadGroup }) {
  const { showChat } = useShell()
  const { project, draft } = group
  if (!draft) return null
  const conversation = rows.active?.kind === 'conversation' ? rows.active : null
  const target = menuTargetValue({ kind: 'draft', projectId: project.id })
  return (
    <NavLink
      to={draftPath(project.id)}
      label={DRAFT_LABEL()}
      icon={MessageSquareDashed}
      current={conversation?.projectId === project.id && conversation.threadId === null}
      onSelect={() => showChat(true)}
      className={THREAD_ROW}
      data-thread-item="new"
      {...{ [MENU_ATTR]: target }}
    />
  )
}

function ArchivedRows({
  group,
  open,
  onToggle,
  ...rows
}: ThreadRowsProps & { group: ThreadGroup; open: boolean; onToggle: () => void }) {
  const listId = `thread-archived-${group.project.id}`
  return (
    <li className="min-w-0" data-thread-archived={group.project.id}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={onToggle}
        className="flex h-8 w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg px-2 text-left text-muted-foreground text-xs outline-hidden ring-sidebar-ring transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2"
      >
        <Archive aria-hidden="true" className="mx-px size-3.5 shrink-0" />
        <span className="min-w-0 flex-1 truncate">{copyOf(sidebarCopy).archivedCount(group.archived.length)}</span>
        <ChevronRight
          aria-hidden="true"
          className={cn('size-3.5 shrink-0 transition-transform', open && 'rotate-90')}
        />
      </button>
      {open ? (
        <SidebarMenu id={listId} className="mt-0.5 gap-0.5">
          {group.archived.map((thread) => (
            <ThreadRow key={thread.id} thread={thread} {...rows} />
          ))}
        </SidebarMenu>
      ) : null}
    </li>
  )
}

function ThreadGroupBlock({
  group,
  expanded,
  onToggle,
  archivesOpen,
  onToggleArchives,
  ...rows
}: ThreadRowsProps & {
  group: ThreadGroup
  expanded: boolean
  onToggle: () => void
  archivesOpen: boolean
  onToggleArchives: () => void
}) {
  const tx = useCopy(sidebarCopy)

  const { showChat, closeDrawer } = useShell()
  const { project } = group
  const listId = `thread-group-${project.id}`
  return (
    <li className="min-w-0" data-thread-group={project.id}>
      <div className="group/thread-group relative flex items-center">
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={listId}
          title={projectHint(project)}
          onClick={onToggle}
          {...{ [GROUP_MENU_ATTR]: project.id }}
          className={cn(
            'flex h-8 w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg ps-2 pe-8 text-left text-sidebar-foreground text-xs outline-hidden ring-sidebar-ring transition-colors hover:bg-sidebar-accent focus-visible:ring-2',
            THREAD_ROW,
          )}
        >
          <ChevronRight
            aria-hidden="true"
            className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', expanded && 'rotate-90')}
          />
          <ProjectBadge project={project} className="size-5 rounded-md text-[9px]" />
          <span className="min-w-0 flex-1 truncate font-medium">{projectLabel(project)}</span>
        </button>
        <button
          type="button"
          aria-label={tx.newThreadIn(projectLabel(project))}
          title={tx.newThreadHere}
          data-new-thread={project.id}
          onClick={() => {
            closeDrawer()
            showChat(true)
            navigate(draftPath(project.id))
          }}
          className="absolute end-1 grid size-6 cursor-pointer place-items-center rounded-md text-muted-foreground outline-hidden ring-sidebar-ring transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2"
        >
          <SquarePen className="size-3.5" aria-hidden="true" />
        </button>
      </div>
      {expanded ? (
        <SidebarMenu id={listId} className="mt-0.5 gap-0.5 ps-3">
          <DraftRow group={group} {...rows} />
          {threadTree(group.threads).map((node) => (
            <ThreadNodeRow key={node.thread.id} node={node} {...rows} />
          ))}
          {group.archived.length ? (
            <ArchivedRows group={group} open={archivesOpen} onToggle={onToggleArchives} {...rows} />
          ) : null}
        </SidebarMenu>
      ) : null}
    </li>
  )
}

function useOpenArchives() {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const toggle = useCallback(
    (projectId: string) =>
      setOpen((current) => {
        const next = new Set(current)
        if (next.has(projectId)) next.delete(projectId)
        else next.add(projectId)
        return next
      }),
    [],
  )
  return { open, toggle }
}

const GROUP_MENU_ICONS: Record<GroupMenuAction, LucideIcon> = {
  'new-thread': SquarePen,
  enter: FolderOpen,
  expand: ChevronsUpDown,
  collapse: ChevronsDownUp,
  'show-archived': Archive,
  'hide-archived': ArchiveRestore,
  'copy-path': Copy,
  delete: Trash2,
}

const GROUP_DESTRUCTIVE: ReadonlySet<GroupMenuAction> = new Set(['delete'])

function parseId(value: string) {
  return value || null
}

function GroupMenuContent({
  menu,
  groups,
  collapsed,
  currentDraft,
  archivesOpen,
  onToggle,
  onToggleArchives,
}: {
  menu: ItemMenuState<string>
  groups: readonly ThreadGroup[] | null
  collapsed: ReadonlySet<string>
  currentDraft: string | null
  archivesOpen: ReadonlySet<string>
  onToggle: (projectId: string) => void
  onToggleArchives: (projectId: string) => void
}) {
  const tx = useCopy(sidebarCopy)

  const { showChat, closeDrawer } = useShell()
  const group = groups?.find((candidate) => candidate.project.id === menu.target)
  if (!group) return null
  const { project } = group
  const pinnedOpen = project.id === currentDraft
  const expanded = !collapsed.has(project.id) || pinnedOpen
  const opened = archivesOpen.has(project.id)
  const run = (action: GroupMenuAction) => {
    switch (action) {
      case 'new-thread':
      case 'enter':
        closeDrawer()
        showChat(true)
        navigate(action === 'enter' ? projectPath(project.id) : draftPath(project.id))
        return
      case 'expand':
      case 'collapse':
        onToggle(project.id)
        return
      case 'show-archived':
        if (!expanded) onToggle(project.id)
        if (!opened) onToggleArchives(project.id)
        return
      case 'hide-archived':
        onToggleArchives(project.id)
        return
      case 'copy-path':
        copyWithToast(project.dir, tx.projectPath)
        return
      case 'delete':
        openDeleteProject(project.id)
        return
    }
  }
  return (
    <>
      <ItemMenuTitle title={projectLabel(project)} full={projectHint(project)} />
      <ItemMenuGroups
        groups={groupMenuModel({ expanded, pinnedOpen, archived: group.archived.length, archivesOpen: opened })}
        openedBy={menu.openedBy}
        icons={GROUP_MENU_ICONS}
        destructive={GROUP_DESTRUCTIVE}
        onRun={run}
      />
    </>
  )
}

function ThreadsSection({ active }: { active: SidebarActive }) {
  const tx = useCopy(sidebarCopy)

  const { threads, error: threadsError } = useThreads()
  const list = useCachedProjectList()
  const listError = useProjectListError()
  const { showChat, closeDrawer } = useShell()
  const { state, isMobile } = useSidebar()
  const { collapsed, toggle } = useCollapsedSet(SIDEBAR_GROUPS_KEY)
  const childrenCollapse = useCollapsedSet(SIDEBAR_CHILDREN_KEY)
  const archives = useOpenArchives()
  const railed = state === 'collapsed' && !isMobile
  const deck = useDeck()
  const drafts: KeptDraft[] = useMemo(() => keptDrafts(deck), [deck])
  const groups = useMemo(
    () => (threads && list ? groupThreads(threads, list.projects, drafts) : null),
    [threads, list, drafts],
  )
  const failure = groups === null ? ((list ? null : listError) ?? (threads ? null : threadsError)) : null
  const currentThread = active?.kind === 'conversation' ? active.threadId : null
  const currentDraft = active?.kind === 'conversation' && active.threadId === null ? active.projectId : null
  const { menu, close } = useThreadMenu()
  const groupMenu = useItemMenu(GROUP_MENU_ATTR, parseId)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<ThreadConfirm | null>(null)
  const stopRenaming = useCallback(() => setRenaming(null), [])

  if (groups?.length === 0) return null

  if (railed) {
    const activity = threadsActivity(threads)
    const attention = attentionLabel(threadsAttention(threads))
    return (
      <NavGroup label={tx.threads}>
        <SidebarMenuItem>
          <GroupedThreadMenu
            groups={groups}
            failure={failure}
            onRetry={retryThreadList}
            currentId={currentThread}
            currentDraft={currentDraft}
            emptyHint={NO_THREADS_HINT()}
            onSelect={(threadId) => {
              closeDrawer()
              showChat(true)
              navigate(threadPath(threadId))
            }}
            onSelectDraft={(projectId) => {
              closeDrawer()
              showChat(true)
              navigate(draftPath(projectId))
            }}
            side="right"
            trigger={
              <SidebarMenuButton
                tooltip={attention ? tx.threadsAttention(attention) : tx.threads}
                aria-label={tx.threadsLabel(attention ? colon() + attention : '')}
                data-sidebar-threads
                className="relative overflow-visible data-popup-open:bg-sidebar-accent"
              >
                <MessageSquare aria-hidden="true" />
                <ActivityMark state={activity} className="-top-0.5 -right-0.5 absolute" />
              </SidebarMenuButton>
            }
          />
        </SidebarMenuItem>
      </NavGroup>
    )
  }

  const rows: ThreadRowsProps = {
    active,
    renaming,
    onRenamed: stopRenaming,
    collapsedChildren: childrenCollapse.collapsed,
    onToggleChildren: childrenCollapse.toggle,
  }
  return (
    <>
      <NavGroup label={tx.threads}>
        {groups === null ? failure ? <ThreadListFailure text={failure} /> : <NavNote>{tx.loading}</NavNote> : null}
        {groups?.map((group) => (
          <ThreadGroupBlock
            key={group.project.id}
            group={group}
            expanded={!collapsed.has(group.project.id) || group.project.id === currentDraft}
            onToggle={() => toggle(group.project.id)}
            archivesOpen={archives.open.has(group.project.id)}
            onToggleArchives={() => archives.toggle(group.project.id)}
            {...rows}
          />
        ))}
      </NavGroup>
      <ThreadMenu
        menu={menu}
        close={close}
        deps={{ threads, drafts, currentThread, currentDraft, onRename: setRenaming, onConfirm: setConfirm }}
      />
      <ItemMenu menu={groupMenu.menu} close={groupMenu.close} attr={GROUP_MENU_ATTR}>
        {(shown) => (
          <GroupMenuContent
            menu={shown}
            groups={groups}
            collapsed={collapsed}
            currentDraft={currentDraft}
            archivesOpen={archives.open}
            onToggle={toggle}
            onToggleArchives={archives.toggle}
          />
        )}
      </ItemMenu>
      <ThreadConfirmDialog confirm={confirm} onClose={() => setConfirm(null)} currentThread={currentThread} />
    </>
  )
}

function CollapseToggle() {
  const tx = useCopy(sidebarCopy)

  const { state, toggleSidebar, isMobile } = useSidebar()
  if (isMobile) return null
  const collapsed = state === 'collapsed'
  return (
    <SidebarMenu className="group-data-[collapsible=icon]:items-center">
      <SidebarMenuItem>
        <SidebarMenuButton
          tooltip={tx.expandSidebar}
          aria-label={collapsed ? tx.expandSidebar : tx.collapseSidebar}
          title={collapsed ? undefined : tx.collapseSidebar}
          data-sidebar-toggle
          className="text-muted-foreground"
          onClick={toggleSidebar}
        >
          {collapsed ? <PanelLeftOpen aria-hidden="true" /> : <PanelLeftClose aria-hidden="true" />}
          <span>{tx.collapse}</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

export function sidebarEntries(plugins: readonly PluginStatus[] | null) {
  return (plugins ?? []).filter((plugin) => plugin.sidebar === 'page' || (plugin.sidebar === 'panel' && plugin.panel))
}

function pluginLink(plugin: PluginStatus, conversation: SidebarConversation | null) {
  if (plugin.sidebar === 'page') return pagePath(plugin.pluginId, conversation?.projectId ?? null)
  if (!conversation) return null
  return panelUrl(conversationPath(conversation.projectId, conversation.threadId), '', {
    tab: plugin.pluginId,
    view: null,
  })
}

const PLUGIN_ROW = cn(MENU_ROW_CLASS, 'data-[menu-open=true]:bg-sidebar-accent')

function PluginItem({
  plugin,
  active,
  conversation,
}: {
  plugin: PluginStatus
  active: SidebarActive
  conversation: SidebarConversation | null
}) {
  const { showPanel } = useShell()
  const to = pluginLink(plugin, conversation)
  if (!to) return null
  const page = plugin.sidebar === 'page'
  return (
    <NavLink
      to={to}
      label={localized(plugin.name)}
      icon={pluginIcon(plugin.icon)}
      current={
        page
          ? active?.kind === 'page' && active.pluginId === plugin.pluginId
          : active?.kind === 'conversation' && active.tab === plugin.pluginId
      }
      onSelect={page ? undefined : showPanel}
      className={PLUGIN_ROW}
      data-sidebar-item={`plugin:${plugin.pluginId}`}
      {...{ [PLUGIN_MENU_ATTR]: plugin.pluginId }}
    />
  )
}

const PLUGIN_MENU_ICONS: Record<PluginMenuAction, LucideIcon> = {
  open: LayoutList,
  'open-tab': ExternalLink,
  'copy-link': Link2,
  settings: Settings,
}

function PluginMenuContent({
  menu,
  plugins,
  conversation,
}: {
  menu: ItemMenuState<string>
  plugins: readonly PluginStatus[]
  conversation: SidebarConversation | null
}) {
  const tx = useCopy(sidebarCopy)

  const { showPanel, closeDrawer } = useShell()
  const { snapshot } = useSettings()
  const plugin = plugins.find((candidate) => candidate.pluginId === menu.target)
  const to = plugin ? pluginLink(plugin, conversation) : null
  if (!plugin || !to) return null
  const section = pluginSectionId(plugin.pluginId)
  const hasSettings = snapshot ? snapshot.sections.some((candidate) => candidate.id === section) : null
  const Icon = pluginIcon(plugin.icon)
  const run = (action: PluginMenuAction) => {
    switch (action) {
      case 'open':
        if (plugin.sidebar !== 'page') showPanel()
        closeDrawer()
        navigate(to)
        return
      case 'copy-link':
        copyWithToast(new URL(to, location.origin).href, tx.link)
        return
      case 'settings':
        closeDrawer()
        navigate(settingsPath(section))
        return
    }
  }
  return (
    <>
      <ItemMenuTitle title={localized(plugin.name)} />
      <ItemMenuGroups
        groups={pluginMenuModel(hasSettings)}
        openedBy={menu.openedBy}
        icons={{ ...PLUGIN_MENU_ICONS, open: Icon }}
        hrefOf={(action) => (action === 'open-tab' ? to : null)}
        onRun={run}
      />
    </>
  )
}

export function Sidebar({ active, conversation }: { active: SidebarActive; conversation: SidebarConversation | null }) {
  const tx = useCopy(sidebarCopy)

  const globals = useGlobalPlugins()
  const { state, isMobile, setOpenMobile } = useSidebar()
  const projectId = conversation?.projectId ?? null
  const { plugins } = useProjectEntry(projectId)
  useEffect(() => {
    if (projectId) knowProjectPlugins(projectId)
  }, [projectId])
  const projectItems = conversation ? sidebarEntries(plugins) : []
  const globalItems = sidebarEntries(globals).filter((plugin) => plugin.sidebar === 'page' || conversation)
  const pluginMenu = useItemMenu(PLUGIN_MENU_ATTR, parseId)
  return (
    <TooltipProvider delay={HINT_DELAY_MS}>
      <SidebarRoot collapsible="icon" aria-label={tx.sidebar} data-sidebar-state={isMobile ? 'expanded' : state}>
        <SidebarHeader className="h-12 shrink-0 flex-row items-center gap-1 py-0 group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:px-3">
          <SidebarMenu className="min-w-0 flex-1">
            <SidebarMenuItem>
              <NewThreadMenu />
            </SidebarMenuItem>
          </SidebarMenu>
          {isMobile ? (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={tx.closeMenu}
              title={tx.close}
              onClick={() => setOpenMobile(false)}
            >
              <X />
            </Button>
          ) : null}
        </SidebarHeader>
        <SidebarContent className="gap-0 pb-2">
          {projectItems.length ? (
            <NavGroup label={tx.projects}>
              {projectItems.map((plugin) => (
                <PluginItem key={plugin.pluginId} plugin={plugin} active={active} conversation={conversation} />
              ))}
            </NavGroup>
          ) : null}
          <NavGroup label={tx.console}>
            <NavLink
              to="/"
              label={tx.allProjects}
              icon={FolderKanban}
              current={active?.kind === 'projects'}
              data-sidebar-item="projects"
            />
            {globalItems.map((plugin) => (
              <PluginItem key={plugin.pluginId} plugin={plugin} active={active} conversation={conversation} />
            ))}
            <NavLink
              to="/settings"
              label={tx.settings}
              icon={Settings}
              current={active?.kind === 'settings'}
              data-sidebar-item="settings"
            />
          </NavGroup>
          <ThreadsSection active={active} />
        </SidebarContent>
        <SidebarFooter className="pb-3 group-data-[collapsible=icon]:px-3">
          <CollapseToggle />
        </SidebarFooter>
        <ItemMenu menu={pluginMenu.menu} close={pluginMenu.close} attr={PLUGIN_MENU_ATTR}>
          {(shown) => (
            <PluginMenuContent menu={shown} plugins={[...projectItems, ...globalItems]} conversation={conversation} />
          )}
        </ItemMenu>
      </SidebarRoot>
    </TooltipProvider>
  )
}
