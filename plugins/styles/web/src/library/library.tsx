import { ErrorText } from '@dfs/ui/components/error-text'
import { LibraryFrame, useLibraryLayout } from '@dfs/ui/components/library-frame'
import { SelectionBar, SelectionPanel } from '@dfs/ui/components/selection-panel'
import { Button } from '@dfs/ui/components/ui/button'
import { Menu, MenuItem, MenuPopup, MenuTrigger } from '@dfs/ui/components/ui/menu'
import { ScrollArea } from '@dfs/ui/components/ui/scroll-area'
import { allFavorite, useOrganize } from '@dfs/ui/components/use-organize'
import { libraryShellCopy } from '@dfs/ui/copy/components/library'
import { isEditableField } from '@dfs/ui/lib/context-menu'
import { useCopy } from '@dfs/ui/lib/language'
import { useMediaQuery } from '@dfs/ui/lib/media-query'
import { allPicked, type PickKeys, useMultiSelect } from '@dfs/ui/lib/multi-select'
import { refDragProps, useCanDragRefs } from '@dfs/ui/lib/ref-drag'
import { overlayOpen, useEscapeClear } from '@dfs/ui/lib/select-all'
import { readStored, writeStored } from '@dfs/ui/lib/stored'
import { useContextMenu } from '@dfs/ui/lib/use-context-menu'
import { useWidth } from '@dfs/ui/lib/use-width'
import { cn } from '@dfs/ui/lib/utils'
import { ChevronDown, ListFilter, Palette, Plus, Sparkles, SquareCheck, Upload, X } from 'lucide-react'
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { NewEffectDialog } from '@/effects/new-dialog'
import { assignCollections, createCollection, deleteCollection, favoriteItems, renameCollection } from '@/lib/api'
import { closeInHost, embedded, type PageActionInput, useHostModal, usePageActions, useSelectedRefs } from '@/lib/host'
import { CAN_REFER, PICKING, referInChat } from '@/lib/refer'
import { type ListShow, type ListState, navigate, opensAsPage, updateList } from '@/lib/view-state'
import { itemDetailCopy } from '../copy/library/item-detail'
import { libraryCopy } from '../copy/library/library'
import { organizeCopy } from '../copy/library/organize'
import { AreaFailure, AreaNone, AreaWait } from './area'
import { CompareDialog, type ComparePair, comparePair, type StyleShelfItem } from './compare-dialog'
import { DeleteItemsDialog } from './delete-items-dialog'
import { ImportDialog } from './import-dialog'
import { itemCard } from './item-actions'
import { ItemDetailBar, ItemDetailBody, ItemDetailHeader } from './item-detail'
import { CollectionMenu, ShelfItemMenu } from './item-menu'
import { COLLECTION_MENU_ATTR, placeName, StyleLibraryNav } from './library-nav'
import { PickBar } from './pick-bar'
import { mainFirst, mainOf, markIn } from './project-marks'
import {
  countsOf,
  revisionsOf,
  SHELF_SORTS,
  type ShelfDraft,
  type ShelfItem,
  type ShelfSort,
  sectionsIn,
  shelfOf,
} from './shelf'
import { ITEM_MENU_ATTR, ShelfCards } from './shelf-cards'
import { ShelfVisual } from './shelf-visual'
import { SearchBox, SortMenu } from './toolbar'
import { useLibrary } from './use-library'
import { useProjectStyle } from './use-project-style'
import { unansweredText, useUses } from './use-uses'

const HOST_PAGE = embedded && opensAsPage(embedded, window.location.search)
const HOST_BAR = HOST_PAGE || PICKING
const SORT_KEY = 'dfs-styles-sort'
const LABEL_WIDTH = 640
const MIXED: readonly ListShow[] = ['favorites', 'loose']

const storedSort = () => SHELF_SORTS.find((sort) => sort === readStored(SORT_KEY)) ?? 'updated'

type Making = 'styles' | 'effects' | 'both'

function makingIn(state: ListState): Making {
  if (state.collection || MIXED.includes(state.show)) return 'both'
  return state.show === 'effects' ? 'effects' : 'styles'
}

export function StyleLibrary({ state, hidden, revision }: { state: ListState; hidden: boolean; revision: number }) {
  const copy = useCopy(libraryCopy)
  const detailCopy = useCopy(itemDetailCopy)
  const shell = useCopy(libraryShellCopy)

  const frameRef = useRef<HTMLDivElement>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const areaRef = useRef<HTMLDivElement>(null)
  const layout = useLibraryLayout(frameRef)
  const barWidth = useWidth(barRef)
  const wide = layout.side
  const { library, error, refresh, mark } = useLibrary(revision)
  const { uses, retry: retryUses, refresh: refreshUses } = useUses(revision)
  const [sort, setSort] = useState<ShelfSort>(storedSort)
  const [navOpen, setNavOpen] = useState(false)
  const [asideClosed, setAsideClosed] = useState(false)
  const [importing, setImporting] = useState(false)
  const [creating, setCreating] = useState(false)
  const [comparing, setComparing] = useState<ComparePair | null>(null)
  const [deleting, setDeleting] = useState<readonly ShelfItem[]>([])
  const [deleteOpen, setDeleteOpen] = useState(false)
  const itemMenu = useContextMenu(ITEM_MENU_ATTR)
  const collectionMenu = useContextMenu(COLLECTION_MENU_ATTR)
  const multi = useMultiSelect<ShelfItem>()
  const canDrag = useCanDragRefs(CAN_REFER && !PICKING)
  const projectStyle = useProjectStyle(revision, refreshUses)
  const projectMain = projectStyle.state ? mainOf(projectStyle.state) : null

  const shelf = useMemo(() => (library ? shelfOf(library) : null), [library])
  const sections = useMemo(
    () => mainFirst(shelf ? sectionsIn(shelf, state, sort, uses) : [], projectMain),
    [shelf, state, sort, uses, projectMain],
  )
  const counts = useMemo(() => (shelf ? countsOf(shelf, state.query, uses) : null), [shelf, state.query, uses])
  const listed = sections.flatMap((section) => section.items)
  const styles = useMemo(
    () => (shelf?.items ?? []).filter((item): item is StyleShelfItem => item.type === 'style'),
    [shelf],
  )
  const curating = useMemo(() => (library ? revisionsOf(library) : new Map<string, ShelfDraft>()), [library])

  const first = wide && !asideClosed && !multi.active ? (listed[0]?.id ?? null) : null
  const shownId = state.item ?? first
  const shown = shelf?.items.find(({ id }) => id === shownId) ?? null
  const chosen = multi.active ? [...multi.picked.values()] : shown && state.item === shown.id ? [shown] : []
  useSelectedRefs(hidden || PICKING ? null : chosen.map(({ type, id }) => ({ kind: type, id })))
  const select = (item: string | null) => {
    setAsideClosed(item === null)
    updateList({ item })
  }
  const toPlace = (show: ListShow, collection: string | null) => {
    updateList({ show, collection, item: null })
    setNavOpen(false)
  }

  const { refresh: refreshPicked, drop: dropPicked, picked } = multi
  const pickedIds = useRef<readonly string[]>([])
  pickedIds.current = [...picked.keys()]
  useEffect(() => {
    if (!shelf) return
    refreshPicked(shelf.items)
    const left = new Set(shelf.items.map(({ id }) => id))
    dropPicked(pickedIds.current.filter((id) => !left.has(id)))
  }, [shelf, refreshPicked, dropPicked])

  const placeKey = JSON.stringify([state.show, state.collection, state.query])
  const lastPlace = useRef(placeKey)
  useLayoutEffect(() => {
    if (lastPlace.current === placeKey) return
    lastPlace.current = placeKey
    const viewport = areaRef.current?.querySelector('[data-slot="scroll-area-viewport"]')
    if (viewport) viewport.scrollTop = 0
  }, [placeKey])

  const cardAt = useRef((id: string) =>
    areaRef.current?.querySelector<HTMLElement>(`[data-card="${CSS.escape(id)}"]`),
  ).current
  const refocus = useRef<readonly string[]>([])
  useEffect(() => {
    if (!refocus.current.length || overlayOpen()) return
    const next = refocus.current.map(cardAt).find(Boolean)
    refocus.current = []
    if (document.activeElement === document.body) next?.focus({ preventScroll: true })
  })

  const wasHidden = useRef(hidden)
  useEffect(() => {
    const returned = wasHidden.current && !hidden
    wasHidden.current = hidden
    if (!returned || !shownId) return
    cardAt(shownId)?.focus({ preventScroll: true })
  }, [hidden, shownId, cardAt])

  const organize = useOrganize<ShelfItem>({
    api: { assignCollections, createCollection, deleteCollection, favoriteItems, renameCollection },
    copy: useCopy(organizeCopy),
    collections: library?.collections ?? [],
    onMarked: (items) => {
      mark(items)
      multi.refresh(items)
    },
    onCollectionGone: (id) => {
      if (state.collection === id) toPlace('styles', null)
    },
  })
  useHostModal(organize.open, organize.close)
  const collectionGone =
    !hidden &&
    library !== null &&
    state.collection !== null &&
    !library.collections.some(({ id }) => id === state.collection)
  useEffect(() => {
    if (collectionGone) updateList({ show: 'styles', collection: null })
  }, [collectionGone])

  useEscapeClear((multi.active || PICKING) && !hidden, multi.active ? multi.exit : closeInHost)
  const selectAll = () => multi.add(listed)
  const latestSelectAll = useRef(selectAll)
  latestSelectAll.current = selectAll
  useEffect(() => {
    if (!multi.active || hidden) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'a' || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return
      if (overlayOpen() || isEditableField(event.target instanceof Element ? event.target : null)) return
      event.preventDefault()
      latestSelectAll.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [multi.active, hidden])

  const activate = (item: ShelfItem, keys: PickKeys) => {
    if (PICKING || !multi.gesture(item, keys, listed)) select(item.id)
  }
  const askDelete = (items: readonly ShelfItem[]) => {
    setDeleting(items)
    setDeleteOpen(true)
  }
  const compare = styles.length > 1 ? (items: readonly ShelfItem[]) => setComparing(comparePair(styles, items)) : null

  const narrow = useMediaQuery('(width < 40rem)')
  const making = makingIn(state)
  const makeStyle = () => void navigate({ page: 'new' })
  const empty = library !== null && !sections.length
  const noneOf =
    empty && !state.query && !state.collection && (state.show === 'styles' || state.show === 'effects')
      ? state.show
      : null
  const makeButtons = (size: 'sm' | 'lg', what: Making) => (
    <>
      {what === 'effects' ? null : (
        <Button size={size} variant="outline" onClick={() => setImporting(true)} data-import-style>
          <Upload />
          {copy.import}
        </Button>
      )}
      {what === 'both' && narrow ? (
        <Menu>
          <MenuTrigger render={<Button size={size} />}>
            <Plus />
            {copy.create}
            <ChevronDown />
          </MenuTrigger>
          <MenuPopup align="end">
            <MenuItem onClick={makeStyle} data-new-style>
              <Palette />
              {copy.newStyle}
            </MenuItem>
            <MenuItem onClick={() => setCreating(true)} data-new-effect-button>
              <Sparkles />
              {copy.newEffect}
            </MenuItem>
          </MenuPopup>
        </Menu>
      ) : (
        <>
          {what === 'styles' ? null : (
            <Button
              size={size}
              variant={what === 'both' ? 'outline' : 'default'}
              onClick={() => setCreating(true)}
              data-new-effect-button
            >
              {what === 'both' ? <Sparkles /> : <Plus />}
              {copy.newEffect}
            </Button>
          )}
          {what === 'effects' ? null : (
            <Button size={size} onClick={makeStyle} data-new-style>
              <Plus />
              {copy.newStyle}
            </Button>
          )}
        </>
      )}
    </>
  )
  const newEffect: PageActionInput = {
    id: 'new-effect',
    label: copy.newEffect,
    icon: making === 'both' ? 'sparkles' : 'plus',
    primary: making === 'effects',
  }
  const hostActions: PageActionInput[] = [
    ...(making === 'effects' ? [] : [{ id: 'import', label: copy.import, icon: 'upload' } as const]),
    ...(making === 'styles' ? [] : [newEffect]),
    ...(making === 'effects' ? [] : [{ id: 'new', label: copy.newStyle, icon: 'plus', primary: true } as const]),
  ]
  usePageActions(HOST_PAGE && !hidden && library && !noneOf ? hostActions : null, (id) => {
    if (hidden) return
    if (id === 'new') makeStyle()
    if (id === 'new-effect') setCreating(true)
    if (id === 'import') setImporting(true)
  })

  const atUnused = state.show === 'unused' && !state.collection
  const unchecked = atUnused && uses ? unansweredText(uses.unanswered) : null
  const emptyText = (): string => {
    if (state.query) return copy.noMatch
    if (state.collection) return copy.emptyCollection
    return {
      styles: copy.noStyles,
      effects: copy.noEffects,
      brand: copy.noBrand,
      favorites: copy.noFavorites,
      loose: copy.noLoose,
      unused: copy.noUnused,
    }[state.show]
  }
  let body: ReactNode
  if (!library)
    body = error ? (
      <AreaFailure title={copy.loadFailed} error={error} onRetry={refresh} />
    ) : (
      <AreaWait title={copy.loading} />
    )
  else if (atUnused && !uses) body = <AreaWait title={copy.checking} />
  else if (unchecked) body = <AreaFailure title={copy.unusedUnknown} error={unchecked} onRetry={retryUses} />
  else if (noneOf)
    body = (
      <AreaNone title={emptyText()} icon={noneOf === 'effects' ? <Sparkles /> : <Palette />}>
        <div className="flex flex-wrap justify-center gap-2">{makeButtons('lg', noneOf)}</div>
      </AreaNone>
    )
  else if (empty)
    body = (
      <p className="m-0 p-4 text-muted-foreground text-sm" data-empty>
        {emptyText()}
      </p>
    )
  const area = (
    <div ref={areaRef} className="flex min-h-0 min-w-0 flex-1 flex-col" data-shelf>
      {error && library ? (
        <p className="m-0 px-4 pt-3 text-muted-foreground text-sm" role="alert">
          <ErrorText text={error} />
        </p>
      ) : null}
      {body ?? (
        <ScrollArea className="min-h-0 flex-1">
          <ShelfCards
            frame={areaRef}
            sections={sections}
            curating={curating}
            selected={multi.active ? null : shownId}
            picking={multi.active}
            picked={multi.picked}
            markOf={PICKING ? (item) => markIn(projectStyle.state, item) : null}
            lead={PICKING ? projectMain : null}
            dragOf={
              canDrag && !multi.active
                ? (item) => {
                    const card = itemCard(item)
                    return refDragProps({ kind: item.type, id: item.id, label: card.title }, () => referInChat(card))
                  }
                : null
            }
            onActivate={activate}
            onStep={wide && shownId !== null ? (item) => select(item.id) : null}
          />
        </ScrollArea>
      )}
    </div>
  )

  const labelled = barWidth >= LABEL_WIDTH
  const place = placeName(library, state, copy)
  const pickLabel = multi.active ? shell.exitSelect : shell.multiSelect
  const toolbar = (
    <div ref={barRef} className="flex h-12 shrink-0 items-center gap-1.5 border-b px-4" data-filter-bar>
      {layout.nav ? null : (
        <Button
          variant="outline"
          size="sm"
          className="min-w-0 max-w-44 shrink-0 max-sm:max-w-32"
          aria-label={`${shell.filters}: ${place}`}
          onClick={() => setNavOpen(true)}
          data-open-nav
        >
          <ListFilter />
          <span className="truncate">{place}</span>
        </Button>
      )}
      <div className="min-w-0 max-w-72 flex-1">
        <SearchBox compact={barWidth < 520} value={state.query} onChange={(query) => updateList({ query })} />
      </div>
      <div className="ms-auto flex shrink-0 items-center gap-1.5">
        <SortMenu
          sort={sort}
          labelled={labelled}
          onChange={(next) => {
            setSort(next)
            writeStored(SORT_KEY, next)
          }}
        />
        {PICKING ? null : (
          <Button
            variant="outline"
            size={labelled ? 'sm' : 'icon-sm'}
            aria-label={pickLabel}
            title={labelled ? undefined : pickLabel}
            aria-pressed={multi.active}
            onClick={multi.active ? multi.exit : multi.enter}
            data-multi-select
          >
            {multi.active ? <X /> : <SquareCheck />}
            {labelled ? pickLabel : null}
          </Button>
        )}
      </div>
    </div>
  )

  const pickedItems = [...multi.picked.values()]
  const { collection } = state
  const selectionActions = {
    allFavorite: allFavorite(pickedItems),
    busy: organize.busy,
    onFavorite: () => organize.favorite(pickedItems),
    onAddTo: () => organize.openCollections(pickedItems),
    onTakeOut:
      collection && pickedItems.some((item) => item.collections.includes(collection))
        ? () => organize.takeOut(pickedItems, collection)
        : null,
    onDelete: () => askDelete(pickedItems),
  }
  const allListed = allPicked(multi.picked, listed)
  const selectionPanel = (
    <SelectionPanel
      items={pickedItems}
      nameOf={(item) => item.name}
      thumb={(item) => <ShelfVisual item={item} small />}
      onRemove={multi.toggle}
      all={allListed}
      onSelectAll={selectAll}
      onClear={multi.clear}
      onExit={multi.exit}
      actions={selectionActions}
    />
  )
  const selectionBar = (
    <SelectionBar
      count={multi.picked.size}
      all={allListed}
      onSelectAll={selectAll}
      onExit={multi.exit}
      actions={selectionActions}
    />
  )
  const close = () => {
    if (wide && shownId) refocus.current = [shownId]
    select(null)
  }
  const detailSide = (
    <>
      <ItemDetailHeader
        item={shown}
        revising={shown ? (curating.get(shown.id) ?? null) : null}
        compact={!wide}
        onClose={close}
        onFavorite={organize.favorite}
        onDelete={askDelete}
        onCompare={compare && shown?.type === 'style' ? () => compare([shown]) : null}
      />
      <ScrollArea key={shownId} className="min-h-0 flex-1" fill={!shown} overscrollContain>
        <ItemDetailBody
          key={shownId}
          item={shown}
          revision={revision}
          uses={uses}
          onRetryUses={retryUses}
          organize={
            PICKING
              ? null
              : {
                  collections: library?.collections ?? [],
                  onCollections: organize.openCollections,
                  onOpenCollection: (id) => toPlace('styles', id),
                }
          }
          onClose={close}
        />
      </ScrollArea>
      {shown && PICKING ? (
        <PickBar
          item={shown}
          style={projectStyle}
          curating={curating.has(shown.id)}
          nameOf={(id) => shelf?.items.find((item) => item.id === id)?.name ?? null}
        />
      ) : shown ? (
        <ItemDetailBar item={shown} onCompare={compare && shown.type === 'style' ? () => compare([shown]) : null} />
      ) : null}
    </>
  )
  const side = multi.active ? (wide ? selectionPanel : null) : library && shownId ? detailSide : null

  return (
    <div
      className={cn('flex h-svh min-h-0 flex-col bg-background', hidden && 'invisible absolute inset-0')}
      inert={hidden}
      data-style-library
    >
      {HOST_BAR ? (
        <h1 className="sr-only">{copy.title}</h1>
      ) : (
        <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4 max-sm:h-12" data-view-bar>
          <Palette className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <h1 className="m-0 min-w-0 flex-1 truncate font-medium text-sm leading-5">{copy.title}</h1>
          {library && !noneOf ? (
            <div className="flex shrink-0 items-center gap-1.5">{makeButtons('sm', making)}</div>
          ) : null}
        </header>
      )}
      <LibraryFrame
        frameRef={frameRef}
        layout={layout}
        nav={
          <StyleLibraryNav
            library={library}
            state={state}
            counts={counts}
            uses={uses}
            onPlace={toPlace}
            onNewCollection={PICKING ? null : organize.newCollection}
          />
        }
        navOpen={navOpen && !hidden}
        onNavOpenChange={setNavOpen}
        toolbar={toolbar}
        bar={multi.active && !wide ? selectionBar : null}
        side={hidden && !wide ? null : side}
        sideLabel={
          multi.active
            ? shell.selected(multi.picked.size)
            : shown?.type === 'effect'
              ? detailCopy.effect
              : detailCopy.style
        }
        onSideClose={close}
      >
        {area}
      </LibraryFrame>
      <ShelfItemMenu
        menu={itemMenu}
        deps={{
          items: shelf?.items ?? [],
          picked: multi.active ? multi.picked : null,
          organizes: !PICKING,
          collection,
          onDetails: (item) => {
            multi.exit()
            select(item.id)
          },
          onCompare: compare,
          onFavorite: organize.favorite,
          onCollections: organize.openCollections,
          onTakeOut: organize.takeOut,
          onDelete: askDelete,
        }}
      />
      {PICKING ? null : (
        <CollectionMenu
          menu={collectionMenu}
          nameOf={(id) => library?.collections.find((each) => each.id === id)?.name ?? null}
          onRename={organize.rename}
          onDelete={organize.drop}
        />
      )}
      {organize.dialogs}
      <CompareDialog styles={styles} pair={comparing} revision={revision} onPair={setComparing} />
      <DeleteItemsDialog
        items={deleting}
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        onDeleted={(ids) => {
          const at = listed.findIndex(({ id }) => ids.includes(id))
          const left = (item: ShelfItem) => !ids.includes(item.id)
          refocus.current = [...listed.slice(at).filter(left), ...listed.slice(0, at).filter(left).reverse()]
            .slice(0, 1)
            .map(({ id }) => id)
          multi.drop(ids)
          if (state.item && ids.includes(state.item)) updateList({ item: null })
          refresh()
        }}
      />
      <ImportDialog open={importing} onOpenChange={setImporting} />
      <NewEffectDialog open={creating} onOpenChange={setCreating} />
    </div>
  )
}
