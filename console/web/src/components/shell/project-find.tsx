import { useMediaQuery } from '@dfs/ui/lib/media-query'
import {
  blockHeight,
  type RowBlock,
  rowTop,
  scrollToShow,
  spanIn,
  useViewSpan,
  viewportOf,
  visibleRows,
} from '@dfs/ui/lib/row-window'
import { cn } from '@dfs/ui/lib/utils'
import { Search } from 'lucide-react'
import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from 'react'
import { PaletteDialog, PaletteFooter, PaletteInput, PalettePanel } from '@/components/projects/palette'
import { useAttentionNow } from '@/lib/attention-clock'
import { formatListTime } from '@/lib/format'
import { WIDE_QUERY } from '@/lib/layout'
import { type FindResult, findable, matching } from '@/lib/project-find'
import { Link } from '@/lib/router'
import type { ProjectSummary } from '../../../../shared/api'
import { projectLabel } from '../../../../shared/project-title'
import { sidebarCopy } from '../../copy/components/shell/sidebar'
import { threadListCopy } from '../../copy/components/shell/thread-list'
import { useCopy } from '../../lib/language'
import { ProjectBadge } from './project-badge'
import { useShell } from './shell-context'
import { draftText, type SidebarThreads, ThreadStatus } from './thread-list'

const LABEL_HEIGHT = 28
const ROW_HEIGHT = 36
const PHONE_ROW_HEIGHT = 44

function ResultRow({
  id,
  at,
  count,
  top,
  height,
  result,
  project,
  active,
  now,
  onHover,
  onSelect,
}: {
  id: string
  at: number
  count: number
  top: number
  height: number
  result: FindResult
  project: ProjectSummary
  active: boolean
  now: number
  onHover: () => void
  onSelect: () => void
}) {
  const tx = useCopy(threadListCopy)
  const name = projectLabel(project)
  return (
    <Link
      id={id}
      to={result.path}
      role="option"
      tabIndex={-1}
      aria-selected={active}
      aria-posinset={at + 1}
      aria-setsize={count}
      data-highlighted={active || undefined}
      data-find-result={result.kind}
      onMouseMove={onHover}
      onClick={onSelect}
      title={result.kind === 'project' ? name : `${result.title}\n${name}`}
      className="absolute inset-x-0 flex min-w-0 items-center gap-2.5 rounded-md px-2 text-sm outline-none data-highlighted:bg-accent"
      style={{ top, height }}
    >
      <ProjectBadge project={project} soft={result.kind !== 'project'} className="size-6 rounded-md" />
      <span className="min-w-0 flex-1 truncate">{result.title}</span>
      {result.kind === 'project' ? null : (
        <span className="max-w-[35%] shrink-0 truncate text-muted-foreground text-xs">{name}</span>
      )}
      {result.kind === 'thread' ? (
        <span className="flex w-12 shrink-0 items-center justify-end text-muted-foreground text-xs tabular-nums">
          {result.archived ? (
            tx.archivedOnly
          ) : result.status ? (
            <ThreadStatus kind={result.status} />
          ) : (
            formatListTime(result.actedAt, now)
          )}
        </span>
      ) : null}
    </Link>
  )
}

function FindPanel({ data, onDone }: { data: SidebarThreads; onDone: () => void }) {
  const tx = useCopy(sidebarCopy)
  const lx = useCopy(threadListCopy)
  const { closeDrawer, showChat } = useShell()
  const { threads, list, listedDrafts } = data
  const [query, setQuery] = useState('')
  const [at, setAt] = useState(0)
  const listId = useId()
  const listRef = useRef<HTMLDivElement>(null)
  const now = useAttentionNow(threads)
  const wide = useMediaQuery(WIDE_QUERY)
  const span = useViewSpan(listRef)
  const projects = useMemo(() => new Map(list?.projects.map((project) => [project.id, project])), [list])
  const everything = useMemo(
    () =>
      findable({
        projects: [...projects.values()],
        drafts: listedDrafts.map((draft) => ({ projectId: draft.projectId, title: draftText(draft.snippet) })),
        threads: threads ?? [],
        now,
      }),
    [projects, listedDrafts, threads, now],
  )
  const results = useMemo(() => matching(everything, query), [everything, query])
  const current = Math.min(at, results.length - 1)
  const split = results.findIndex((result) => result.kind !== 'project')
  const chats = split < 0 ? results.length : split
  const rowHeight = wide ? ROW_HEIGHT : PHONE_ROW_HEIGHT
  const groups = [
    { label: tx.projects, first: 0, rows: chats },
    { label: tx.chats, first: chats, rows: results.length - chats },
  ].filter((group) => group.rows > 0)
  const blocks: RowBlock[] = groups.map(({ rows }) => ({ head: LABEL_HEIGHT, rows, rowHeight, tail: 0 }))
  const topOf = (index: number) => {
    const block = groups.findLastIndex((group) => group.first <= index)
    return rowTop(blocks, { block, row: index - (groups[block]?.first ?? 0) })
  }
  const shown = visibleRows(blocks, span).flatMap(({ from, to }, block) =>
    Array.from({ length: to - from }, (_, row) => (groups[block]?.first ?? 0) + from + row),
  )
  if (current >= 0 && !shown.includes(current)) shown.push(current)
  const reveal = (index: number) => {
    const viewport = viewportOf(listRef.current)
    if (!listRef.current || !viewport) return
    const seen = spanIn(listRef.current, viewport)
    const top = scrollToShow(seen, { top: topOf(index), height: rowHeight }, false)
    if (top !== null) viewport.scrollTop += top - seen.top
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    if (step && results.length) {
      event.preventDefault()
      const next = (current + step + results.length) % results.length
      setAt(next)
      reveal(next)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      listRef.current?.querySelector<HTMLElement>('[data-highlighted]')?.click()
    }
  }
  return (
    <>
      <PaletteInput
        startAddon={<Search />}
        role="combobox"
        aria-expanded
        aria-controls={listId}
        aria-activedescendant={results.length ? `${listId}-${current}` : undefined}
        value={query}
        placeholder={tx.find}
        aria-label={tx.find}
        enterKeyHint="go"
        onChange={(event) => {
          setQuery(event.currentTarget.value)
          setAt(0)
          viewportOf(listRef.current)?.scrollTo({ top: 0 })
        }}
        onKeyDown={onKeyDown}
        data-find-input
      />
      <PalettePanel className="p-2">
        <div
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label={tx.find}
          className={cn('relative', !results.length && 'hidden')}
          style={{ height: blocks.reduce((sum, block) => sum + blockHeight(block), 0) }}
        >
          {groups.map(({ label, first }) => (
            <div
              key={label}
              className="absolute inset-x-0 flex items-center px-2 font-medium text-muted-foreground text-xs"
              style={{ top: topOf(first) - LABEL_HEIGHT, height: LABEL_HEIGHT }}
            >
              {label}
            </div>
          ))}
          {shown.map((index) => {
            const result = results[index]
            const project = result && projects.get(result.projectId)
            return project ? (
              <ResultRow
                key={result.path}
                id={`${listId}-${index}`}
                at={index}
                count={results.length}
                top={topOf(index)}
                height={rowHeight}
                result={result}
                project={project}
                active={index === current}
                now={now}
                onHover={() => setAt(index)}
                onSelect={() => {
                  onDone()
                  showChat(true)
                  closeDrawer()
                }}
              />
            ) : null
          })}
        </div>
        {results.length ? null : <p className="px-2 py-8 text-center text-muted-foreground text-sm">{lx.empty}</p>}
      </PalettePanel>
      <PaletteFooter />
    </>
  )
}

export function ProjectFind({
  data,
  open,
  onOpenChange,
}: {
  data: SidebarThreads
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const tx = useCopy(sidebarCopy)
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k') return
      event.preventDefault()
      onOpenChange(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onOpenChange])
  return (
    <PaletteDialog open={open} onOpenChange={onOpenChange} title={tx.find} data-find-dialog>
      <FindPanel data={data} onDone={() => onOpenChange(false)} />
    </PaletteDialog>
  )
}
