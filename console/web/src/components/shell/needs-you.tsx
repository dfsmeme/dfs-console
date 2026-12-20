import { copyOf } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { Menu, MenuItem, MenuPopup, MenuTrigger } from '@dfs/ui/components/ui/menu'
import { Popover, PopoverPopup, PopoverTrigger } from '@dfs/ui/components/ui/popover'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { cn } from '@dfs/ui/lib/utils'
import { ChevronDown, CircleAlert, Ellipsis, Inbox, MailCheck, X } from 'lucide-react'
import { type KeyboardEvent, type ReactNode, useContext, useMemo, useState } from 'react'
import { MENU_ROW_CLASS } from '@/components/item-menu'
import { type AgentQuestion, AgentQuestions } from '@/components/projects/agent-questions'
import { useAttentionNow } from '@/lib/attention-clock'
import { WIDE_QUERY } from '@/lib/layout'
import { NEEDS_YOU_COLLAPSED_KEY, useBooleanPref } from '@/lib/layout-prefs'
import { type InboxNote, type InboxState, useInboxNote } from '@/lib/needs-reason'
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
  unseenToMark,
} from '@/lib/needs-you'
import { Link, useMediaQuery } from '@/lib/router'
import { threadPath } from '@/lib/routes'
import { dismissAttention } from '@/lib/thread-actions'
import { MENU_ATTR, menuTargetValue } from '@/lib/thread-menu'
import { markSeen } from '@/lib/thread-seen'
import { useThreads } from '@/lib/threads'
import type { ProjectSummary, ThreadSummary } from '../../../../shared/api'
import { needsYouCopy } from '../../copy/components/shell/needs-you'
import { useCopy } from '../../lib/language'
import { ProjectBadge } from './project-badge'
import { useShell } from './shell-context'
import { MoreButton } from './thread-list'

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

const STATE_TONE: Record<InboxState, string> = {
  question: 'text-warning-foreground',
  approval: 'text-warning-foreground',
  waiting: 'text-warning-foreground',
  failed: 'text-destructive-foreground',
  unseen: 'text-muted-foreground',
}

function stateWord(row: NeedsRow, note: InboxNote | null) {
  const tx = copyOf(needsYouCopy)
  if (row.fading) return row.kind === 'unseen' ? tx.seen : tx.handled
  if (row.kind === 'failed') return tx.failed
  if (row.kind === 'unseen') return tx.unseen
  return note ? tx[note.state] : ''
}

function RowState({ row, note }: { row: NeedsRow; note: InboxNote | null }) {
  const word = stateWord(row, note)
  const state: InboxState = row.kind === 'waiting' ? (note?.state ?? 'waiting') : row.kind
  return (
    <span
      data-needs-you-state={row.fading ? 'fading' : state}
      className={cn(
        'flex shrink-0 items-center gap-1 font-medium text-xs leading-[18px]',
        row.fading ? 'text-muted-foreground' : STATE_TONE[state],
        'pointer-fine:group-hover/row:invisible pointer-fine:group-has-data-[menu-open=true]/row:invisible',
      )}
    >
      {row.kind === 'failed' && !row.fading ? <CircleAlert aria-hidden="true" className="size-3.5" /> : null}
      {word}
    </span>
  )
}

function dismiss(threadId: string) {
  void dismissAttention(threadId).then((result) => {
    if (!result.ok)
      toastManager.add({ title: copyOf(needsYouCopy).dismissFailed, description: result.error, type: 'error' })
  })
}

const INBOX_ROW =
  'block w-full min-w-0 rounded-md px-2.5 pt-2 pb-2.5 text-start text-foreground outline-hidden transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring'

const ROW_ACTION =
  'grid size-6 cursor-pointer place-items-center rounded-md text-muted-foreground outline-hidden transition-colors hover:bg-accent hover:text-foreground'

function RowContent({
  project,
  title,
  text,
  children,
}: {
  project: ProjectSummary | null
  title: ReactNode
  text: string
  children: ReactNode
}) {
  return (
    <>
      <span className="flex min-w-0 items-center gap-2">
        <ProjectBadge
          project={project}
          soft
          className="h-[18px] w-[30px] shrink-0 rounded-[5px] font-semibold text-xs leading-[18px] [&_svg]:size-3"
        />
        <span className="min-w-0 flex-1 truncate font-semibold text-sm leading-5">{title}</span>
        {children}
      </span>
      {text ? (
        <span
          data-needs-you-text
          className="ms-[38px] mt-0.5 line-clamp-2 text-muted-foreground text-xs leading-[18px] wrap-anywhere"
        >
          {text}
        </span>
      ) : null}
    </>
  )
}

function NeedsYouRow({
  row,
  project,
  current,
  onSelect,
}: {
  onSelect: () => void
  row: NeedsRow
  project: ProjectSummary | null
  current: boolean
}) {
  const tx = useCopy(needsYouCopy)
  const { showChat, closeDrawer } = useShell()
  const note = useInboxNote(row.thread, row.kind)
  const target = menuTargetValue({ kind: 'thread', threadId: row.thread.id })
  const canDismiss = row.kind === 'failed' && !row.fading
  const text = note?.text ?? ''
  const word = stateWord(row, note)
  return (
    <li
      className={cn('group/row relative min-w-0 transition-opacity', row.fading && 'opacity-50')}
      data-needs-you-row={row.thread.id}
      data-needs-you-kind={row.kind}
      data-needs-you-fading={row.fading ? 'true' : undefined}
    >
      <Link
        to={threadPath(row.thread.id)}
        onClick={() => {
          onSelect()
          showChat(true)
          closeDrawer()
        }}
        data-inbox-item
        className={cn(MENU_ROW_CLASS, INBOX_ROW, 'data-[menu-open=true]:bg-accent')}
        title={text ? `${row.thread.title}\n${text}` : row.thread.title}
        aria-label={tx.rowLabel([row.thread.title, word, text])}
        aria-current={current ? 'page' : undefined}
        {...{ [MENU_ATTR]: target }}
      >
        <RowContent
          project={project}
          title={
            <>
              {row.thread.parentId ? <span className="font-normal text-muted-foreground">{tx.child}</span> : null}
              {row.thread.title}
            </>
          }
          text={text}
        >
          <RowState row={row} note={note} />
        </RowContent>
      </Link>
      <div className="pointer-events-none absolute end-1.5 top-1.5 flex gap-px opacity-0 pointer-coarse:hidden pointer-fine:group-hover/row:pointer-events-auto pointer-fine:group-hover/row:opacity-100 pointer-fine:group-has-data-[menu-open=true]/row:opacity-100">
        {canDismiss ? (
          <button
            type="button"
            tabIndex={-1}
            aria-label={tx.dismiss}
            title={tx.dismiss}
            data-needs-you-dismiss={row.thread.id}
            onClick={() => dismiss(row.thread.id)}
            className={ROW_ACTION}
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        ) : null}
        <MoreButton
          target={target}
          label={tx.rowMore}
          className={cn('static opacity-100 hover:bg-accent hover:text-foreground')}
        />
      </div>
    </li>
  )
}

function markAllSeen(rows: readonly NeedsRow[]) {
  for (const id of unseenToMark(rows)) void markSeen(id)
}

function HeaderMenu({ rows }: { rows: readonly NeedsRow[] }) {
  const tx = useCopy(needsYouCopy)
  const unseen = unseenToMark(rows).length > 0
  return (
    <Menu>
      <MenuTrigger
        aria-label={tx.more}
        data-needs-you-more
        className="-me-1.5 grid size-8 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground outline-hidden ring-ring transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 data-popup-open:bg-accent"
      >
        <Ellipsis aria-hidden="true" className="size-4" />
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

function moveFocus(event: KeyboardEvent<HTMLElement>) {
  const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End']
  if (!keys.includes(event.key)) return
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-inbox-item]')]
  if (!items.length) return
  event.preventDefault()
  const at = items.indexOf(document.activeElement as HTMLElement)
  const next =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? items.length - 1
        : event.key === 'ArrowDown'
          ? (at + 1) % items.length
          : at < 0
            ? items.length - 1
            : (at - 1 + items.length) % items.length
  items[next]?.focus()
}

function QuestionRow({
  question,
  project,
  onSelect,
}: {
  question: AgentQuestion
  project: ProjectSummary | null
  onSelect: () => void
}) {
  const tx = useCopy(needsYouCopy)
  const { closeDrawer } = useShell()
  const source = [project?.title ?? project?.name, question.agent].filter(Boolean).join(' · ')
  return (
    <li className="min-w-0" data-needs-you-row={question.id} data-needs-you-kind="waiting">
      <button
        type="button"
        data-inbox-item
        className={cn(MENU_ROW_CLASS, INBOX_ROW)}
        title={tx.rowLabel([question.title, tx.question, source])}
        onClick={() => {
          onSelect()
          closeDrawer()
          question.open()
        }}
      >
        <RowContent project={project} title={question.title} text={source}>
          <span
            data-needs-you-state="question"
            className="shrink-0 font-medium text-warning-foreground text-xs leading-[18px]"
          >
            {tx.question}
          </span>
        </RowContent>
      </button>
    </li>
  )
}

function NeedsYouSection({
  onSelect,
  rows,
  projects,
  currentThread,
}: {
  onSelect: () => void
  rows: readonly NeedsRow[]
  projects: ReadonlyMap<string, ProjectSummary>
  currentThread: string | null
}) {
  const tx = useCopy(needsYouCopy)
  const [collapsed, setCollapsed] = useBooleanPref(NEEDS_YOU_COLLAPSED_KEY, false)
  const [all, setAll] = useState(shownAll)
  const questions = useContext(AgentQuestions)
  const items = [
    ...rows.filter((row) => row.kind === 'waiting'),
    ...questions,
    ...rows.filter((row) => row.kind !== 'waiting'),
  ]
  const shown = all ? items : items.slice(0, NEEDS_SHOWN)
  const hidden = items.length - shown.length
  const open = !collapsed && items.length > 0
  return (
    <section aria-labelledby="needs-you-label" className="flex min-h-0 flex-col" data-needs-you>
      <div className={cn('mx-4 flex h-11 shrink-0 items-center gap-1', open && 'border-b')}>
        {items.length ? (
          <button
            type="button"
            aria-expanded={!collapsed}
            aria-controls="needs-you-list"
            data-needs-you-toggle
            data-inbox-item
            onClick={() => setCollapsed(!collapsed)}
            className="-ms-1 flex h-8 min-w-0 flex-1 cursor-pointer items-center gap-1 rounded-md px-1 text-start outline-hidden ring-ring focus-visible:ring-2"
          >
            <h2 id="needs-you-label" className="truncate font-semibold text-base leading-[22px]">
              {tx.title}
            </h2>
            <ChevronDown
              aria-hidden="true"
              className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', collapsed && '-rotate-90')}
            />
          </button>
        ) : (
          <h2 id="needs-you-label" className="flex-1 truncate font-semibold text-base leading-[22px]">
            {tx.title}
          </h2>
        )}
        {rows.length ? <HeaderMenu rows={rows} /> : null}
      </div>
      {!items.length ? (
        <p className="px-4 pt-1 pb-4 text-muted-foreground text-sm">{tx.empty}</p>
      ) : open ? (
        <ul
          id="needs-you-list"
          className="flex min-h-0 flex-col overflow-y-auto overscroll-contain p-1.5"
          data-needs-you-list
        >
          {shown.map((row) =>
            !('thread' in row) ? (
              <QuestionRow
                key={row.id}
                question={row}
                project={projects.get(row.project) ?? null}
                onSelect={onSelect}
              />
            ) : (
              <NeedsYouRow
                onSelect={onSelect}
                key={row.thread.id}
                row={row}
                project={projects.get(row.thread.projectId) ?? null}
                current={row.thread.id === currentThread}
              />
            ),
          )}
          {hidden > 0 ? (
            <li className="min-w-0">
              <button
                type="button"
                data-needs-you-rest={String(hidden)}
                data-inbox-item
                onClick={() => {
                  shownAll = true
                  setAll(true)
                }}
                className="flex h-8 w-full min-w-0 cursor-pointer items-center justify-center gap-1 rounded-md text-muted-foreground text-xs outline-hidden ring-ring transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2"
              >
                {tx.rest(hidden)}
                <ChevronDown aria-hidden="true" className="size-3.5" />
              </button>
            </li>
          ) : null}
        </ul>
      ) : null}
    </section>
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
  const live = liveRows(rows)
  const questions = useContext(AgentQuestions)
  const count = live.length + questions.length
  const urgent = questions.length ? 'waiting' : needsUrgent(live.map((row) => row.kind))
  const [open, setOpen] = useState(false)
  const wide = useMediaQuery(WIDE_QUERY)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            data-sidebar-needs-you
            aria-label={tx.railLabel(count)}
            title={tx.title}
            className="relative text-muted-foreground"
          />
        }
      >
        <Inbox />
        <CountBadge count={count} kind={urgent} className="absolute -top-0.5 -end-0.5" />
      </PopoverTrigger>
      <PopoverPopup
        data-inbox-popup
        align={wide ? 'end' : 'start'}
        side={wide ? 'right' : 'top'}
        collisionPadding={8}
        layerClassName="h-auto!"
        onKeyDown={moveFocus}
        className="w-[min(21rem,calc(100vw-1rem))] [&>[data-slot=popover-viewport]]:p-0"
      >
        <div className="flex max-h-[min(36rem,calc(100svh-2rem))] flex-col">
          <NeedsYouSection
            onSelect={() => setOpen(false)}
            rows={rows}
            projects={projects}
            currentThread={currentThread}
          />
        </div>
      </PopoverPopup>
    </Popover>
  )
}

export function NeedsYouDot() {
  const tx = useCopy(needsYouCopy)
  const { threads } = useThreads()
  const now = useAttentionNow(threads)
  const questions = useContext(AgentQuestions)
  const summary = needsSummary(threads, now)
  const count = summary.count + questions.length
  const urgent = questions.length ? 'waiting' : summary.urgent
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
