import { copyOf } from '@dfs/contracts'
import { StatusMark } from '@dfs/ui/components/status-mark'
import { Menu, MenuGroup, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from '@dfs/ui/components/ui/menu'
import { SidebarGroup, SidebarGroupContent, SidebarMenuButton, SidebarMenuItem } from '@dfs/ui/components/ui/sidebar'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { cn } from '@dfs/ui/lib/utils'
import { ChevronRight, Ellipsis, Inbox, MailCheck, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useAttentionNow } from '@/lib/attention-clock'
import { NEEDS_YOU_COLLAPSED_KEY, useBooleanPref } from '@/lib/layout-prefs'
import { useNeedsReason } from '@/lib/needs-reason'
import {
  EMPTY_NEEDS,
  liveRows,
  NEEDS_SHOWN,
  type NeedsKind,
  type NeedsRow,
  needsRows,
  needsSummary,
  needsUrgent,
  stepNeeds,
} from '@/lib/needs-you'
import { Link, navigate } from '@/lib/router'
import { threadPath } from '@/lib/routes'
import { dismissAttention } from '@/lib/thread-actions'
import { MENU_ATTR, menuTargetValue } from '@/lib/thread-menu'
import { markSeen } from '@/lib/thread-seen'
import { useThreads } from '@/lib/threads'
import type { ProjectSummary, ThreadSummary } from '../../../../shared/api'
import { needsYouCopy } from '../../copy/components/shell/needs-you'
import { useCopy } from '../../lib/language'
import { useShell } from './shell-context'
import { LIST_ROW, MoreButton, SmallBadge, statusLabel } from './thread-list'

export const NEEDS_TONE: Record<NeedsKind, string> = {
  waiting: 'bg-warning text-black',
  failed: 'bg-destructive text-white',
  unseen: 'bg-info text-white',
}

let needsState = EMPTY_NEEDS
let shownAll = false

export function useNeedsRows(threads: readonly ThreadSummary[] | null, now: number, currentThread: string | null) {
  return useMemo(() => {
    const list = threads ?? []
    needsState = stepNeeds(needsState, list, now, currentThread)
    return needsRows(needsState, list)
  }, [threads, now, currentThread])
}

function CountBadge({ count, kind, className }: { count: number; kind: NeedsKind | null; className?: string }) {
  if (!count || !kind) return null
  return (
    <span
      data-needs-you-count={kind}
      className={cn(
        'inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 font-medium text-[10px] tabular-nums leading-none',
        NEEDS_TONE[kind],
        className,
      )}
    >
      {count}
    </span>
  )
}

function ReasonLine({ row }: { row: NeedsRow }) {
  const reason = useNeedsReason(row.thread, row.kind)
  return <span className="min-w-0 truncate text-muted-foreground text-xs leading-4">{reason || ' '}</span>
}

function RowBody({ row, project }: { row: NeedsRow; project: ProjectSummary | null }) {
  const tx = useCopy(needsYouCopy)
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="flex min-w-0 items-center gap-1.5 text-sm leading-5">
        <SmallBadge project={project} />
        <span className="min-w-0 truncate">
          {row.thread.parentId ? <span className="text-muted-foreground">{tx.child}</span> : null}
          {row.thread.title}
        </span>
      </span>
      <ReasonLine row={row} />
    </span>
  )
}

function dismiss(threadId: string) {
  void dismissAttention(threadId).then((result) => {
    if (!result.ok)
      toastManager.add({ title: copyOf(needsYouCopy).dismissFailed, description: result.error, type: 'error' })
  })
}

function NeedsYouRow({ row, project, current }: { row: NeedsRow; project: ProjectSummary | null; current: boolean }) {
  const tx = useCopy(needsYouCopy)
  const { showChat, closeDrawer } = useShell()
  const target = menuTargetValue({ kind: 'thread', threadId: row.thread.id })
  const canDismiss = row.kind === 'failed' && !row.fading
  return (
    <li
      className={cn('group/row relative min-w-0 transition-opacity', row.fading && 'opacity-45')}
      data-needs-you-row={row.thread.id}
      data-needs-you-kind={row.kind}
      data-needs-you-fading={row.fading ? 'true' : undefined}
    >
      <Link
        to={threadPath(row.thread.id)}
        onClick={() => {
          showChat(true)
          closeDrawer()
        }}
        className={LIST_ROW}
        title={row.thread.title}
        data-active={current ? 'true' : undefined}
        aria-current={current ? 'page' : undefined}
        {...{ [MENU_ATTR]: target }}
      >
        <RowBody row={row} project={project} />
        <span className="mt-auto mb-[5px] grid size-4 shrink-0 place-items-center pointer-fine:group-hover/row:invisible">
          <StatusMark kind={row.kind} label={statusLabel(row.kind)} />
        </span>
      </Link>
      {canDismiss ? (
        <button
          type="button"
          tabIndex={-1}
          aria-label={tx.dismiss}
          title={tx.dismiss}
          data-needs-you-dismiss={row.thread.id}
          onClick={() => dismiss(row.thread.id)}
          className="absolute end-8 bottom-1 grid size-6 cursor-pointer place-items-center rounded-md text-muted-foreground opacity-0 outline-hidden transition-colors pointer-coarse:hidden hover:bg-sidebar-border/60 hover:text-sidebar-accent-foreground group-hover/row:opacity-100"
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      ) : null}
      <MoreButton target={target} label={tx.rowMore} />
    </li>
  )
}

function markAllSeen(rows: readonly NeedsRow[]) {
  for (const row of rows) if (row.kind === 'unseen' && !row.fading) void markSeen(row.thread.id)
}

function HeaderMenu({ rows }: { rows: readonly NeedsRow[] }) {
  const tx = useCopy(needsYouCopy)
  const unseen = rows.some((row) => row.kind === 'unseen' && !row.fading)
  return (
    <Menu>
      <MenuTrigger
        aria-label={tx.more}
        data-needs-you-more
        className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground outline-hidden ring-sidebar-ring transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 data-popup-open:bg-sidebar-accent"
      >
        <Ellipsis aria-hidden="true" className="size-3.5" />
      </MenuTrigger>
      <MenuPopup align="end">
        <MenuItem disabled={!unseen} onClick={() => markAllSeen(rows)} data-needs-you-all-seen>
          <MailCheck aria-hidden="true" />
          {tx.allSeen}
        </MenuItem>
      </MenuPopup>
    </Menu>
  )
}

export function NeedsYouSection({
  rows,
  projects,
  currentThread,
}: {
  rows: readonly NeedsRow[]
  projects: ReadonlyMap<string, ProjectSummary>
  currentThread: string | null
}) {
  const tx = useCopy(needsYouCopy)
  const [collapsed, setCollapsed] = useBooleanPref(NEEDS_YOU_COLLAPSED_KEY, false)
  const [all, setAll] = useState(shownAll)
  if (!rows.length) return null
  const live = liveRows(rows)
  const urgent = needsUrgent(live.map((row) => row.kind))
  const shown = all ? rows : rows.slice(0, NEEDS_SHOWN)
  const hidden = rows.length - shown.length
  return (
    <SidebarGroup aria-labelledby="needs-you-label" className="py-1" data-needs-you>
      <div className="flex h-8 min-w-0 items-center gap-1 ps-2 pe-0.5">
        <button
          type="button"
          aria-expanded={!collapsed}
          aria-controls="needs-you-list"
          data-needs-you-toggle
          onClick={() => setCollapsed(!collapsed)}
          className="flex h-6 min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-md text-start outline-hidden ring-sidebar-ring focus-visible:ring-2"
        >
          <h2 id="needs-you-label" className="shrink-0 font-medium text-sidebar-foreground/70 text-xs">
            {tx.title}
          </h2>
          <CountBadge count={live.length} kind={urgent} />
          <ChevronRight
            aria-hidden="true"
            className={cn('size-3 shrink-0 text-muted-foreground transition-transform', !collapsed && 'rotate-90')}
          />
        </button>
        <HeaderMenu rows={rows} />
      </div>
      {collapsed ? null : (
        <SidebarGroupContent>
          <ul id="needs-you-list" className="flex flex-col gap-0.5" data-needs-you-list>
            {shown.map((row) => (
              <NeedsYouRow
                key={row.thread.id}
                row={row}
                project={projects.get(row.thread.projectId) ?? null}
                current={row.thread.id === currentThread}
              />
            ))}
            {hidden > 0 ? (
              <li className="min-w-0">
                <button
                  type="button"
                  data-needs-you-rest={String(hidden)}
                  onClick={() => {
                    shownAll = true
                    setAll(true)
                  }}
                  className="flex h-8 w-full min-w-0 cursor-pointer items-center rounded-lg px-2 text-start text-muted-foreground text-xs outline-hidden ring-sidebar-ring transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2"
                >
                  {tx.rest(hidden)}
                </button>
              </li>
            ) : null}
          </ul>
        </SidebarGroupContent>
      )}
    </SidebarGroup>
  )
}

export function RailNeedsYou({
  rows,
  projects,
  currentThread,
}: {
  rows: readonly NeedsRow[]
  projects: ReadonlyMap<string, ProjectSummary>
  currentThread: string | null
}) {
  const tx = useCopy(needsYouCopy)
  const { showChat, closeDrawer } = useShell()
  const live = liveRows(rows)
  if (!live.length) return null
  const urgent = needsUrgent(live.map((row) => row.kind))
  const label = tx.railLabel(live.length)
  return (
    <SidebarMenuItem>
      <Menu>
        <MenuTrigger
          render={
            <SidebarMenuButton
              tooltip={label}
              aria-label={label}
              data-sidebar-needs-you
              className="relative overflow-visible data-popup-open:bg-sidebar-accent"
            />
          }
        >
          <Inbox aria-hidden="true" />
          <CountBadge
            count={live.length}
            kind={urgent}
            className="-top-1 -right-1.5 absolute h-3.5 min-w-3.5 px-0.5 text-[9px] ring-2 ring-sidebar"
          />
        </MenuTrigger>
        <MenuPopup align="start" side="right" className="w-[min(20rem,calc(100vw-2rem))]">
          <p className="px-2 py-1 font-medium text-muted-foreground text-xs">{tx.title}</p>
          <MenuSeparator />
          <MenuGroup>
            {live.map((row) => (
              <MenuItem
                key={row.thread.id}
                data-needs-you-menu-item={row.thread.id}
                aria-current={row.thread.id === currentThread ? 'true' : undefined}
                onClick={() => {
                  closeDrawer()
                  showChat(true)
                  navigate(threadPath(row.thread.id))
                }}
                className={cn('gap-2 py-1.5', row.thread.id === currentThread && 'bg-accent')}
              >
                <RowBody row={row} project={projects.get(row.thread.projectId) ?? null} />
                <span className="grid size-4 shrink-0 place-items-center">
                  <StatusMark kind={row.kind} label={statusLabel(row.kind)} />
                </span>
              </MenuItem>
            ))}
          </MenuGroup>
        </MenuPopup>
      </Menu>
    </SidebarMenuItem>
  )
}

export function NeedsYouDot() {
  const tx = useCopy(needsYouCopy)
  const { threads } = useThreads()
  const now = useAttentionNow(threads)
  const { count, urgent } = needsSummary(threads, now)
  if (!count || !urgent) return null
  return (
    <span
      role="img"
      aria-label={tx.railLabel(count)}
      data-needs-you-dot={urgent}
      className={cn('absolute top-1 right-1 size-2 rounded-full ring-2 ring-background', NEEDS_TONE[urgent])}
    />
  )
}
