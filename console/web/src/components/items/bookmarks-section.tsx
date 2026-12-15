import { localized } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { SidebarGroup } from '@dfs/ui/components/ui/sidebar'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { cn } from '@dfs/ui/lib/utils'
import { ChevronDown, MessageSquarePlus, Plus, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { pluginIcon } from '@/components/plugin-icon'
import { BOOKMARKS_COLLAPSED_KEY, useBooleanPref } from '@/lib/layout-prefs'
import { setBookmarkWithToast } from '@/lib/project-items'
import { Link } from '@/lib/router'
import { type Bookmark, itemLabel } from '../../../../shared/items'
import { itemsCopy } from '../../copy/components/items/items'
import { useCopy } from '../../lib/language'

const ROW_LINK =
  'flex h-full min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset [&_svg]:size-4 [&_svg]:shrink-0'
const ROW_ACTION =
  'size-7 shrink-0 text-muted-foreground focus-visible:ring-inset focus-visible:ring-offset-0 sm:size-7'

function BookmarkRow({
  bookmark,
  to,
  onOpen,
  onQuote,
  onRemove,
}: {
  bookmark: Bookmark
  to: string
  onOpen: () => void
  onQuote: () => void
  onRemove: () => void
}) {
  const tx = useCopy(itemsCopy)
  const missing = bookmark.state === 'missing'
  const Icon = pluginIcon(bookmark.icon)
  const kind = localized(bookmark.kindName)
  const label = itemLabel(bookmark) || kind
  const content = (
    <>
      <Icon aria-hidden="true" />
      <span className={cn('min-w-0 flex-1 truncate', missing && 'text-muted-foreground line-through')}>{label}</span>
      <span className="shrink-0 text-muted-foreground text-xs group-hover/bookmark:hidden group-has-focus-visible/bookmark:hidden pointer-coarse:hidden">
        {missing ? tx.gone : kind}
      </span>
    </>
  )
  const title = [label, missing ? tx.gone : kind, bookmark.detail].filter(Boolean).join(' · ')
  return (
    <li
      className="group/bookmark flex h-8 min-w-0 items-center rounded-lg text-foreground/85 text-sm hover:bg-sidebar-accent has-focus-visible:bg-sidebar-accent max-sm:h-10"
      data-bookmark={bookmark.key}
      data-bookmark-state={bookmark.state}
    >
      {missing ? (
        <button
          type="button"
          className={ROW_LINK}
          title={title}
          onClick={() => toastManager.add({ type: 'warning', title: tx.goneNamed(label) })}
          data-bookmark-open
        >
          {content}
        </button>
      ) : (
        <Link to={to} className={ROW_LINK} title={title} onClick={onOpen} data-bookmark-open>
          {content}
        </Link>
      )}
      <span className="flex w-0 shrink-0 items-center overflow-hidden opacity-0 group-hover/bookmark:w-auto group-hover/bookmark:opacity-100 group-has-focus-visible/bookmark:w-auto group-has-focus-visible/bookmark:opacity-100 pointer-coarse:w-auto pointer-coarse:opacity-100">
        {missing ? null : (
          <Button
            variant="ghost"
            size="icon-sm"
            className={ROW_ACTION}
            aria-label={`${tx.quote} · ${label}`}
            title={tx.quote}
            onClick={onQuote}
            data-bookmark-quote
          >
            <MessageSquarePlus />
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          className={ROW_ACTION}
          aria-label={`${tx.unbookmark} · ${label}`}
          title={tx.unbookmark}
          onClick={onRemove}
          data-bookmark-remove
        >
          <X />
        </Button>
      </span>
    </li>
  )
}

export function BookmarksSection({
  projectId,
  bookmarks,
  pathOf,
  onOpen,
  onQuote,
  onAdd,
}: {
  projectId: string
  bookmarks: readonly Bookmark[] | null
  pathOf: (bookmark: Bookmark) => string
  onOpen: () => void
  onQuote: (bookmark: Bookmark) => void
  onAdd: () => void
}) {
  const tx = useCopy(itemsCopy)
  const [collapsed, setCollapsed] = useBooleanPref(BOOKMARKS_COLLAPSED_KEY, false)
  const listRef = useRef<HTMLUListElement>(null)
  const addRef = useRef<HTMLButtonElement>(null)
  const before = useRef<{ projectId: string; count: number } | null>(null)
  const count = bookmarks?.length ?? null
  const revealing = useRef(false)

  useEffect(() => {
    if (count === null) return
    const last = before.current
    before.current = { projectId, count }
    if (last?.projectId !== projectId || count <= last.count) return
    revealing.current = true
    setCollapsed(false)
  }, [projectId, count, setCollapsed])

  useEffect(() => {
    if (!revealing.current || collapsed || !count) return
    revealing.current = false
    const list = listRef.current
    list?.scrollTo({ top: list.scrollHeight })
  }, [collapsed, count])

  const remove = (bookmark: Bookmark, index: number) => {
    void setBookmarkWithToast(projectId, bookmark.source, false)
    requestAnimationFrame(() => {
      const rows = listRef.current?.querySelectorAll<HTMLElement>('[data-bookmark-open]')
      const next = rows?.[Math.min(index, rows.length - 1)] ?? addRef.current
      next?.focus({ preventScroll: true })
    })
  }

  return (
    <SidebarGroup aria-label={tx.bookmarks} className="py-1" data-project-bookmarks>
      <div className="mb-1 flex h-8 min-w-0 items-center text-muted-foreground">
        <button
          type="button"
          className="flex h-7 min-w-0 items-center gap-1 rounded-md px-2 text-xs outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring"
          aria-expanded={!collapsed}
          onClick={() => setCollapsed(!collapsed)}
          data-bookmarks-toggle
        >
          <span className="truncate">{tx.bookmarks}</span>
          {count ? (
            <span className="tabular-nums" data-bookmarks-count>
              {count}
            </span>
          ) : null}
          <ChevronDown className={cn('size-3 shrink-0 transition-transform', collapsed && '-rotate-90')} />
        </button>
        <Button
          ref={addRef}
          variant="ghost"
          size="icon-sm"
          className="ms-auto shrink-0"
          aria-label={tx.add}
          title={tx.add}
          onClick={onAdd}
          data-bookmarks-add
        >
          <Plus />
        </Button>
      </div>
      {collapsed || !bookmarks ? null : bookmarks.length ? (
        <ul
          ref={listRef}
          aria-label={tx.bookmarks}
          className="max-h-[min(10rem,26dvh)] min-w-0 list-none overflow-y-auto overflow-x-hidden overscroll-y-contain [scrollbar-width:thin]"
          data-bookmarks-list
        >
          {bookmarks.map((bookmark, index) => (
            <BookmarkRow
              key={bookmark.key}
              bookmark={bookmark}
              to={pathOf(bookmark)}
              onOpen={onOpen}
              onQuote={() => onQuote(bookmark)}
              onRemove={() => remove(bookmark, index)}
            />
          ))}
        </ul>
      ) : (
        <button
          type="button"
          className="flex h-8 w-full items-center rounded-lg px-2 text-start text-muted-foreground text-xs outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring"
          onClick={onAdd}
          data-bookmarks-first
        >
          {tx.first}
        </button>
      )}
    </SidebarGroup>
  )
}
