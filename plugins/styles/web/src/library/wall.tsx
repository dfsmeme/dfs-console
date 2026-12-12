import type { StyleBrief } from '@dfs/contracts'
import { copyOf } from '@dfs/contracts'
import { ErrorText } from '@dfs/ui/components/error-text'
import { ItemMenu, ItemMenuEntry, ItemMenuTitle } from '@dfs/ui/components/item-menu'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { ContextMenuGroup, ContextMenuSeparator } from '@dfs/ui/components/ui/context-menu'
import { ScrollArea } from '@dfs/ui/components/ui/scroll-area'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { copyText } from '@dfs/ui/lib/clipboard'
import { useCopy } from '@dfs/ui/lib/language'
import { useContextMenu } from '@dfs/ui/lib/use-context-menu'
import { ClipboardCopy, Copy, FileText, MessageSquarePlus, Palette, Plus, Sparkles, Trash2, Upload } from 'lucide-react'
import { useEffect, useState } from 'react'
import { LibrarySwitch } from '@/effects/library-switch'
import { copyStyle, draftCoverUrl, fetchLibrary } from '@/lib/api'
import { embedded, usePageActions } from '@/lib/host'
import { type RefDragProps, refDragProps, useCanDragRefs } from '@/lib/ref-drag'
import { CAN_REFER, referInChat } from '@/lib/refer'
import { styleCard } from '@/lib/refer-card'
import { navigate, opensAsPage, styleView } from '@/lib/view-state'
import type { DraftBrief } from '../../../shared/api'
import { lookSummary } from '../../../shared/sentence'
import { referCopy } from '../copy/lib/refer'
import { wallCopy } from '../copy/library/wall'
import { AreaFailure, AreaNone, AreaWait } from './area'
import { CuratingBadge, useCurationThread } from './curating'
import { curatingLine, isCurationBroken } from './curating-state'
import { DeleteDialog } from './dialogs'
import { ImportDialog } from './import-dialog'
import { ShownCover } from './shown-cover'

const HOST_PAGE = embedded && opensAsPage(embedded, window.location.search)
const STYLE_MENU_ATTR = 'data-style-menu'
const NO_LOOK = (): string => copyOf(wallCopy).lookEmpty
const referLabel = (): string => copyOf(referCopy).refer
const WALL_GRID =
  'grid grid-cols-[repeat(auto-fill,minmax(min(16rem,100%),1fr))] gap-3 p-4 @min-[90rem]:grid-cols-[repeat(auto-fill,minmax(22rem,1fr))] @min-[135rem]:grid-cols-[repeat(auto-fill,minmax(26rem,1fr))]'

export function copyAsNew(id: string) {
  copyStyle(id)
    .then((result) => {
      if (!result.ok)
        return toastManager.add({ type: 'error', title: copyOf(wallCopy).duplicateFailed, description: result.error })
      toastManager.add({ type: 'success', title: copyOf(wallCopy).duplicated, description: result.style.name })
      void navigate(styleView(result.style.id))
    })
    .catch((caught: Error) =>
      toastManager.add({ type: 'error', title: copyOf(wallCopy).duplicateFailed, description: caught.message }),
    )
}

export function copyLook(name: string, look: string) {
  if (!look.trim()) return toastManager.add({ type: 'error', title: NO_LOOK(), description: name })
  void copyText(look).then((copied) =>
    toastManager.add(
      copied
        ? { type: 'success', title: copyOf(wallCopy).lookCopied, description: name }
        : { type: 'error', title: copyOf(wallCopy).copyFailed, description: copyOf(wallCopy).clipboardDenied },
    ),
  )
}

function StyleMenu({
  menu,
  items,
  onDelete,
}: {
  menu: ReturnType<typeof useContextMenu>
  items: readonly StyleBrief[]
  onDelete: (item: StyleBrief) => void
}) {
  const tx = useCopy(wallCopy)

  return (
    <ItemMenu menu={menu.menu} close={menu.close} focusBack={menu.focusBack} testId="style">
      {(state) => {
        const item = items.find((candidate) => candidate.id === state.value)
        if (!item) return null
        return (
          <>
            <ItemMenuTitle title={item.name} />
            <ContextMenuSeparator />
            <ContextMenuGroup>
              <ItemMenuEntry
                icon={FileText}
                label={tx.open}
                action="open"
                onRun={() => void navigate(styleView(item.id))}
              />
              {CAN_REFER ? (
                <ItemMenuEntry
                  icon={MessageSquarePlus}
                  label={referLabel()}
                  action="refer"
                  onRun={() => referInChat(styleCard(item))}
                />
              ) : null}
              <ItemMenuEntry icon={Copy} label={tx.duplicate} action="copy" onRun={() => copyAsNew(item.id)} />
              <ItemMenuEntry
                icon={ClipboardCopy}
                label={tx.copyLook}
                action="copy-look"
                disabled={item.look.trim() ? null : tx.lookEmptyShort}
                onRun={() => copyLook(item.name, item.look)}
              />
            </ContextMenuGroup>
            <ContextMenuSeparator />
            <ContextMenuGroup>
              <ItemMenuEntry icon={Trash2} label={tx.remove} action="delete" destructive onRun={() => onDelete(item)} />
            </ContextMenuGroup>
          </>
        )
      }}
    </ItemMenu>
  )
}

const CARD_CLASS =
  'flex min-w-0 cursor-pointer flex-col overflow-hidden rounded-xl border bg-card text-left shadow-xs/5 outline-none transition-shadow hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring'

function DraftCard({ draft }: { draft: DraftBrief }) {
  const state = useCurationThread(draft)
  return (
    <button
      type="button"
      onClick={() => void navigate(styleView(draft.id, 'originals'))}
      data-card={draft.id}
      data-card-curating
      className={CARD_CLASS}
    >
      <span className="flex aspect-video w-full items-center justify-center overflow-hidden border-b bg-muted">
        {draft.cover && draft.thread ? (
          <img
            src={draftCoverUrl(draft.id, draft.updatedAt)}
            alt=""
            loading="lazy"
            className="size-full object-contain"
          />
        ) : (
          <Sparkles className="size-6 text-muted-foreground/64" aria-hidden="true" data-no-cover />
        )}
      </span>
      <span className="flex min-w-0 flex-col gap-1 p-3">
        <span className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 flex-1 truncate font-semibold text-sm leading-5">{draft.name}</span>
          <CuratingBadge broken={draft.thread !== null && isCurationBroken(state)} />
        </span>
        <span className="truncate text-muted-foreground text-xs leading-4">{curatingLine(draft, state)}</span>
      </span>
    </button>
  )
}

function Card({ item, curating, drag }: { item: StyleBrief; curating: boolean; drag: RefDragProps | null }) {
  const tx = useCopy(wallCopy)

  const sentence = lookSummary(item.look)
  return (
    <button
      type="button"
      onClick={() => void navigate(styleView(item.id))}
      data-card={item.id}
      {...{ [STYLE_MENU_ATTR]: item.id }}
      {...drag}
      className={CARD_CLASS}
    >
      <span className="flex aspect-video w-full items-center justify-center overflow-hidden border-b bg-muted">
        <ShownCover style={item} />
      </span>
      <span className="flex min-w-0 flex-col gap-1 p-3">
        <span className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 flex-1 truncate font-semibold text-sm leading-5">{item.name}</span>
          {curating ? <CuratingBadge /> : null}
          {item.brand ? <Badge data-brand>{tx.brand}</Badge> : null}
        </span>
        {sentence ? (
          <span className="line-clamp-2 text-muted-foreground text-xs leading-4 wrap-break-word" data-card-look>
            {sentence}
          </span>
        ) : null}
      </span>
    </button>
  )
}

export function Wall({ revision }: { revision: number }) {
  const tx = useCopy(wallCopy)

  const [items, setItems] = useState<StyleBrief[] | null>(null)
  const [drafts, setDrafts] = useState<DraftBrief[]>([])
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const menu = useContextMenu(STYLE_MENU_ATTR)
  const canDrag = useCanDragRefs(CAN_REFER)
  const [deleting, setDeleting] = useState<StyleBrief | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [importing, setImporting] = useState(false)

  useEffect(() => {
    void revision
    void attempt
    const controller = new AbortController()
    fetchLibrary(controller.signal)
      .then((next) => {
        setItems(next.styles)
        setDrafts(next.drafts)
        setError(null)
      })
      .catch((caught: Error) => {
        if (caught.name !== 'AbortError') setError(caught.message)
      })
    return () => controller.abort()
  }, [revision, attempt])

  const create = () => void navigate({ page: 'new' })
  const buttons = (size: 'sm' | 'lg') => (
    <>
      <Button size={size} variant="outline" onClick={() => setImporting(true)} data-import-style>
        <Upload />
        {tx.import}
      </Button>
      <Button size={size} onClick={create} data-new-style>
        <Plus />
        {tx.newStyle}
      </Button>
    </>
  )

  usePageActions(
    HOST_PAGE && (items?.length || drafts.length)
      ? [
          { id: 'import', label: tx.import, icon: 'upload' },
          { id: 'new', label: tx.newStyle, icon: 'plus', primary: true },
        ]
      : null,
    (id) => {
      if (id === 'new') create()
      if (id === 'import') setImporting(true)
    },
  )

  return (
    <div className="flex h-svh min-h-0 flex-col bg-background">
      {HOST_PAGE ? (
        <div className="flex shrink-0 items-center px-4 pt-3" data-view-bar>
          <h1 className="sr-only">{tx.styles}</h1>
          <LibrarySwitch current="styles" />
        </div>
      ) : (
        <header className="flex h-12 shrink-0 items-center gap-1.5 border-b px-4" data-view-bar>
          <Palette className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <h1 className="sr-only">{tx.styles}</h1>
          <div className="min-w-0 flex-1">
            <LibrarySwitch current="styles" />
          </div>
          {buttons('sm')}
        </header>
      )}
      {error && items ? (
        <p className="px-4 pt-3 text-muted-foreground text-sm">
          <ErrorText text={error} />
        </p>
      ) : null}
      {items && (items.length || drafts.length) ? (
        <ScrollArea className="min-h-0 flex-1">
          <div className="@container">
            <div className={WALL_GRID} data-cards>
              {drafts
                .filter((draft) => draft.kind === 'import')
                .map((draft) => (
                  <DraftCard key={draft.id} draft={draft} />
                ))}
              {items.map((item) => (
                <Card
                  key={item.id}
                  item={item}
                  curating={drafts.some((draft) => draft.kind === 'package' && draft.id === item.id)}
                  drag={
                    canDrag
                      ? refDragProps({ kind: 'style', id: item.id, label: styleCard(item).title }, () =>
                          referInChat(styleCard(item)),
                        )
                      : null
                  }
                />
              ))}
            </div>
          </div>
        </ScrollArea>
      ) : items ? (
        <AreaNone title={tx.empty}>
          <div className="flex flex-wrap justify-center gap-2">{buttons('lg')}</div>
        </AreaNone>
      ) : error ? (
        <AreaFailure title={tx.loadFailed} error={error} onRetry={() => setAttempt((n) => n + 1)} />
      ) : (
        <AreaWait title={tx.loading} />
      )}
      <StyleMenu
        menu={menu}
        items={items ?? []}
        onDelete={(item) => {
          setDeleting(item)
          setDeleteOpen(true)
        }}
      />
      {deleting ? (
        <DeleteDialog
          item={deleting}
          open={deleteOpen}
          onOpenChange={setDeleteOpen}
          onDeleted={() => setAttempt((n) => n + 1)}
        />
      ) : null}
      <ImportDialog open={importing} onOpenChange={setImporting} />
    </div>
  )
}
