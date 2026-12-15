import { type LocalizedText, localized } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { cn } from '@dfs/ui/lib/utils'
import { MessageSquarePlus, Search, X } from 'lucide-react'
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react'
import { pluginIcon } from '@/components/plugin-icon'
import { PaletteDialog, PaletteInput, PalettePanel } from '@/components/projects/palette'
import {
  bookmarkedSources,
  findProjectItems,
  type ItemsEntry,
  setBookmarkWithToast,
  shownKinds,
  useProjectItems,
} from '@/lib/project-items'
import { itemLabel, type ProjectItemInfo, type ProjectItemsResponse } from '../../../../shared/items'
import { itemsCopy } from '../../copy/components/items/items'
import { useCopy } from '../../lib/language'
import { BookmarkToggle } from './bookmark-toggle'

const SEARCH_MS = 120
const ROW_MAIN = '[data-item-open]'

export type ItemsDialogMode = 'find' | 'add'

function ItemThumb({ item }: { item: ProjectItemInfo }) {
  const [broken, setBroken] = useState(false)
  const Icon = pluginIcon(item.icon)
  return (
    <span className="grid h-9 w-14 shrink-0 place-items-center overflow-hidden rounded-md bg-muted/72 text-muted-foreground">
      {item.thumb && !broken ? (
        <img
          src={item.thumb}
          alt=""
          loading="lazy"
          decoding="async"
          className="size-full object-cover"
          onError={() => setBroken(true)}
        />
      ) : (
        <Icon aria-hidden="true" className="size-4" />
      )}
    </span>
  )
}

function ItemRow({
  item,
  bookmarked,
  adding,
  current,
  onCurrent,
  onOpen,
  onToggle,
  onQuote,
}: {
  item: ProjectItemInfo
  bookmarked: boolean
  adding: boolean
  current: boolean
  onCurrent: () => void
  onOpen: () => void
  onToggle: () => void
  onQuote: () => void
}) {
  const tx = useCopy(itemsCopy)
  const label = itemLabel(item) || localized(item.kindName)
  const tabIndex = current ? 0 : -1
  return (
    <li
      className="flex h-13 min-w-0 items-center gap-0.5 rounded-lg pe-1.5 hover:bg-accent has-focus-visible:bg-accent"
      data-item={item.key}
      onFocus={onCurrent}
    >
      <button
        type="button"
        tabIndex={tabIndex}
        title={label}
        className="flex h-full min-w-0 flex-1 items-center gap-3 rounded-lg ps-2 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        onClick={adding ? onToggle : onOpen}
        data-item-open
      >
        <ItemThumb key={item.thumb} item={item} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-foreground text-sm">{label}</span>
          <span className="truncate text-muted-foreground text-xs">
            {[localized(item.kindName), item.detail].filter(Boolean).join(' · ')}
          </span>
        </span>
      </button>
      <BookmarkToggle on={bookmarked} name={label} tabIndex={tabIndex} onToggle={onToggle} />
      {adding ? null : (
        <Button
          variant="ghost"
          size="icon-sm"
          tabIndex={tabIndex}
          className="shrink-0 text-muted-foreground"
          aria-label={`${tx.quote} · ${label}`}
          title={tx.quote}
          onClick={onQuote}
          data-item-quote
        >
          <MessageSquarePlus />
        </Button>
      )}
    </li>
  )
}

function useFound(projectId: string, query: string, kind: string | null, entry: ItemsEntry) {
  const [found, setFound] = useState<ProjectItemsResponse | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(true)
  const { kinds } = entry
  const first = useRef(true)
  useEffect(() => {
    let live = true
    setBusy(kinds !== null || first.current)
    const timer = setTimeout(
      () => {
        findProjectItems(projectId, query, kind)
          .then(
            (next) => {
              if (!live) return
              setFound(next)
              setFailed(false)
            },
            () => {
              if (live) setFailed(true)
            },
          )
          .finally(() => {
            if (live) setBusy(false)
          })
      },
      first.current ? 0 : SEARCH_MS,
    )
    first.current = false
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [projectId, query, kind, kinds])
  return { found, failed, busy }
}

function ItemsPanel({
  projectId,
  title,
  mode,
  inputRef,
  onClose,
  onOpen,
  onQuote,
}: {
  projectId: string
  title: string
  mode: ItemsDialogMode
  inputRef: React.RefObject<HTMLInputElement | null>
  onClose: () => void
  onOpen: (item: ProjectItemInfo) => void
  onQuote: (item: ProjectItemInfo) => void
}) {
  const tx = useCopy(itemsCopy)
  const entry = useProjectItems(projectId)
  const keys = useMemo(() => bookmarkedSources(entry), [entry])
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<string | null>(null)
  const [current, setCurrent] = useState(0)
  const listRef = useRef<HTMLUListElement>(null)
  const { found, failed, busy } = useFound(projectId, query.trim(), kind, entry)
  const items = found?.items ?? []
  const kinds = shownKinds(found?.kinds ?? [], kind)
  const total = kinds.reduce((sum, candidate) => sum + candidate.count, 0)
  const matched = kind ? (kinds.find((candidate) => candidate.id === kind)?.count ?? 0) : total
  const rest = matched - items.length
  const adding = mode === 'add'
  const shownAt = Math.min(current, Math.max(0, items.length - 1))
  const names = (list: readonly LocalizedText[]) => list.map((name) => localized(name)).join(tx.sep)
  const toggle = (item: ProjectItemInfo) => void setBookmarkWithToast(projectId, item.source, !keys.has(item.key))
  const act = (item: ProjectItemInfo) => (adding ? toggle(item) : onOpen(item))

  useEffect(() => {
    if (query !== null || kind) setCurrent(0)
    listRef.current?.parentElement?.parentElement?.scrollTo({ top: 0 })
  }, [query, kind])

  const focusRow = (index: number) => {
    const rows = listRef.current?.querySelectorAll<HTMLElement>(ROW_MAIN)
    if (index < 0) inputRef.current?.focus()
    else rows?.[Math.min(index, rows.length - 1)]?.focus()
  }
  const onListKeys = (event: KeyboardEvent<HTMLElement>) => {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    event.preventDefault()
    focusRow(shownAt + step)
  }

  return (
    <>
      <div className="flex items-center gap-2 ps-4 pe-2 pt-2.5">
        <h2 className="min-w-0 flex-1 truncate font-medium text-sm" title={title}>
          {title}
        </h2>
        <Button variant="ghost" size="icon-sm" aria-label={tx.close} title={tx.close} onClick={onClose}>
          <X />
        </Button>
      </div>
      <PaletteInput
        startAddon={<Search />}
        accessory={busy ? <Spinner className="size-4" /> : null}
        inputRef={inputRef}
        value={query}
        placeholder={tx.placeholder}
        aria-label={tx.find}
        enterKeyHint={adding ? 'done' : 'go'}
        onChange={(event) => setQuery(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'ArrowDown') {
            event.preventDefault()
            focusRow(0)
          } else if (event.key === 'Enter' && !busy && items[0]) {
            event.preventDefault()
            act(items[0])
          }
        }}
        data-items-search
      />
      <fieldset aria-label={tx.kinds} className="flex min-w-0 flex-wrap gap-1 px-3.5 pb-2" data-items-kinds>
        {[
          { id: null, label: tx.all, count: total },
          ...kinds.map((entry) => ({ id: entry.id, label: localized(entry.name), count: entry.count })),
        ].map((chip) => (
          <Button
            key={chip.id ?? ''}
            variant={chip.id === kind ? 'secondary' : 'ghost'}
            size="xs"
            aria-pressed={chip.id === kind}
            onClick={() => setKind(chip.id)}
            className={cn(chip.id !== kind && 'text-muted-foreground')}
            data-items-kind={chip.id ?? 'all'}
          >
            {chip.label}
            <span className="text-muted-foreground tabular-nums">{chip.count}</span>
          </Button>
        ))}
      </fieldset>
      <PalettePanel className="p-2" panelClassName="min-h-40" data-items-results>
        {items.length ? (
          <ul ref={listRef} className="list-none" onKeyDown={onListKeys}>
            {items.map((item, index) => (
              <ItemRow
                key={item.key}
                item={item}
                bookmarked={keys.has(item.key)}
                adding={adding}
                current={index === shownAt}
                onCurrent={() => setCurrent(index)}
                onOpen={() => onOpen(item)}
                onToggle={() => toggle(item)}
                onQuote={() => onQuote(item)}
              />
            ))}
          </ul>
        ) : (
          <p className="px-2 py-8 text-center text-muted-foreground text-sm" data-items-empty>
            {found ? (busy ? tx.loading : query.trim() || kind ? tx.none : tx.empty) : failed ? tx.failed : tx.loading}
          </p>
        )}
        {rest > 0 && items.length ? (
          <p className="px-2 py-2 text-center text-muted-foreground text-xs">{tx.more(rest)}</p>
        ) : null}
        {found?.starting.length || found?.failed.length ? (
          <p className="px-2 py-1.5 text-muted-foreground text-xs" data-items-waiting>
            {[
              found.starting.length ? tx.starting(names(found.starting)) : '',
              found.failed.length ? tx.stopped(names(found.failed)) : '',
            ]
              .filter(Boolean)
              .join(tx.sep)}
          </p>
        ) : null}
      </PalettePanel>
      {adding ? (
        <div className="flex shrink-0 items-center justify-between gap-2 px-4 py-2.5" data-items-footer>
          <span className="text-muted-foreground text-xs tabular-nums">{tx.count(keys.size)}</span>
          <Button size="sm" onClick={onClose} data-items-done>
            {tx.done}
          </Button>
        </div>
      ) : null}
    </>
  )
}

export function ItemsDialog({
  projectId,
  projectName,
  mode,
  onClose,
  onOpen,
  onQuote,
}: {
  projectId: string
  projectName: string
  mode: ItemsDialogMode | null
  onClose: () => void
  onOpen: (item: ProjectItemInfo) => void
  onQuote: (item: ProjectItemInfo) => void
}) {
  const tx = useCopy(itemsCopy)
  const inputRef = useRef<HTMLInputElement>(null)
  const [shown, setShown] = useState<ItemsDialogMode>(mode ?? 'find')
  if (mode && mode !== shown) setShown(mode)
  const title = shown === 'add' ? tx.add : tx.findTitle(projectName)
  return (
    <PaletteDialog
      open={mode !== null}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      title={title}
      initialFocus={inputRef}
      wide
      data-items-dialog
    >
      <ItemsPanel
        key={projectId}
        projectId={projectId}
        title={title}
        mode={shown}
        inputRef={inputRef}
        onClose={onClose}
        onOpen={onOpen}
        onQuote={onQuote}
      />
    </PaletteDialog>
  )
}
