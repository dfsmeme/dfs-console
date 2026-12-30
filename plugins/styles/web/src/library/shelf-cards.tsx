import { FavoriteMark, PickMark } from '@dfs/ui/components/card-marks'
import { Badge } from '@dfs/ui/components/ui/badge'
import { isArrow, steppedCard } from '@dfs/ui/lib/card-steps'
import { isEditableField } from '@dfs/ui/lib/context-menu'
import { useCopy } from '@dfs/ui/lib/language'
import type { Picked, PickKeys } from '@dfs/ui/lib/multi-select'
import type { RefDragProps } from '@dfs/ui/lib/ref-drag'
import { Sparkles } from 'lucide-react'
import { type MouseEvent, type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { effectCoverUrl } from '@/effects/api'
import { effectCuratingLine, useEffectThread } from '@/effects/curating'
import { draftCoverUrl } from '@/lib/api'
import { effectView, navigate, styleView } from '@/lib/view-state'
import { libraryCopy } from '../copy/library/library'
import { CuratingBadge, useCurationThread } from './curating'
import { curatingLine, isCurationBroken } from './curating-state'
import { openItem } from './item-actions'
import { ProjectMarkBadge } from './pick-bar'
import type { ProjectMark } from './project-marks'
import { RevisingBadge } from './revising-badge'
import { type ShelfDraft, type ShelfItem, type ShelfSection, summaryOf } from './shelf'
import { CAPTION_HEIGHT, SECTION_HEAD, SHELF_GAP, SHELF_PADDING, shelfGrid } from './shelf-grid'
import { ColorDots, EffectCover, ShelfVisual } from './shelf-visual'

export const ITEM_MENU_ATTR = 'data-shelf-menu'
const CARD_ATTR = 'data-card'
const CARD_CLASS =
  'group flex min-w-0 cursor-pointer flex-col rounded-xl text-start outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-ring'

function useSize(ref: RefObject<HTMLElement | null>) {
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const node = ref.current
    if (!node) return
    const measure = () => {
      const { width, height } = node.getBoundingClientRect()
      setSize((current) => (current.width === width && current.height === height ? current : { width, height }))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [ref])
  return size
}

function Frame({ cover, children }: { cover: number; children: ReactNode }) {
  return (
    <span
      className="relative block w-full shrink-0 overflow-hidden rounded-xl border bg-muted transition-[box-shadow,border-color] group-hover:border-ring/40 group-data-marked:border-primary/60 group-data-marked:ring-2 group-data-marked:ring-primary/80"
      style={{ height: cover }}
    >
      {children}
    </span>
  )
}

function NameRow({ name, children }: { name: string; children: ReactNode }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <span
        className="min-w-0 flex-1 truncate font-medium text-sm leading-5 group-data-marked:font-semibold"
        title={name}
      >
        {name}
      </span>
      {children}
    </span>
  )
}

function DraftFrame({
  id,
  name,
  broken,
  line,
  cover,
  onOpen,
  children,
}: {
  id: string
  name: string
  broken: boolean
  line: string
  cover: number
  onOpen: () => void
  children: ReactNode
}) {
  return (
    <button type="button" onClick={onOpen} {...{ [CARD_ATTR]: id }} data-card-curating className={CARD_CLASS}>
      <Frame cover={cover}>
        <span className="flex size-full items-center justify-center">{children}</span>
      </Frame>
      <span className="flex min-w-0 flex-col gap-1 px-0.5 pt-2">
        <NameRow name={name}>
          <CuratingBadge broken={broken} />
        </NameRow>
        <span className="line-clamp-2 text-muted-foreground text-xs leading-4 wrap-break-word">{line}</span>
      </span>
    </button>
  )
}

function StyleDraftCard({ draft, cover }: { draft: Extract<ShelfDraft, { type: 'style' }>; cover: number }) {
  const state = useCurationThread(draft)
  return (
    <DraftFrame
      id={draft.id}
      name={draft.name}
      broken={draft.thread !== null && isCurationBroken(state)}
      line={curatingLine(draft, state)}
      cover={cover}
      onOpen={() => void navigate(styleView(draft.id, 'originals'))}
    >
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
    </DraftFrame>
  )
}

function EffectDraftCard({ draft, cover }: { draft: Extract<ShelfDraft, { type: 'effect' }>; cover: number }) {
  const state = useEffectThread(draft)
  return (
    <DraftFrame
      id={draft.id}
      name={draft.name}
      broken={draft.thread !== null && isCurationBroken(state)}
      line={effectCuratingLine(draft, state)}
      cover={cover}
      onOpen={() => void navigate(effectView(draft.id, 'originals'))}
    >
      <EffectCover url={draft.cover ? effectCoverUrl(draft.id, { draft: true }, draft.updatedAt) : null} />
    </DraftFrame>
  )
}

function ItemCard({
  item,
  cover,
  revising,
  selected,
  picking,
  picked,
  mark,
  drag,
  onActivate,
}: {
  item: ShelfItem
  cover: number
  revising: ShelfDraft | null
  selected: boolean
  picking: boolean
  picked: boolean
  mark: ProjectMark | null
  drag: RefDragProps | null
  onActivate: (item: ShelfItem, event: MouseEvent) => void
}) {
  const copy = useCopy(libraryCopy)
  const marked = picking ? picked : selected
  const summary = summaryOf(item)
  const dots = item.type === 'style' && item.shownCover !== 'swatch' ? item.colors : []
  return (
    <button
      type="button"
      {...{ [CARD_ATTR]: item.id, [ITEM_MENU_ATTR]: item.id }}
      {...drag}
      data-type={item.type}
      data-marked={marked || undefined}
      aria-pressed={marked}
      onClick={(event) => {
        const pressed = event.detail === 0 && !event.shiftKey && !event.ctrlKey && !event.metaKey
        if (pressed && selected && !picking) openItem(item)
        else onActivate(item, event)
      }}
      onDoubleClick={() => {
        if (!picking) openItem(item)
      }}
      className={`${CARD_CLASS} select-none`}
    >
      <Frame cover={cover}>
        <ShelfVisual item={item} />
        {picking ? <PickMark picked={picked} className="absolute top-2 left-2" /> : null}
      </Frame>
      <span className="flex min-w-0 flex-col gap-1 px-0.5 pt-2">
        <NameRow name={item.name}>
          <ProjectMarkBadge mark={mark} />
          {revising ? <RevisingBadge draft={revising} /> : null}
          {item.type === 'style' && item.brand ? <Badge data-brand>{copy.brandMark}</Badge> : null}
          {item.type === 'effect' && item.unbuildable ? (
            <Badge variant="outline" data-unbuildable>
              {copy.descriptionOnly}
            </Badge>
          ) : null}
          {item.favorite ? <FavoriteMark /> : null}
        </NameRow>
        {summary || dots.length ? (
          <span className="line-clamp-2 text-muted-foreground text-xs leading-4 wrap-break-word" data-card-summary>
            {dots.length ? <ColorDots colors={dots} className="me-1.5 inline-flex align-[-2px]" limit={5} /> : null}
            {summary}
          </span>
        ) : null}
      </span>
    </button>
  )
}

function ordered(section: ShelfSection, lead: string | null) {
  const first = section.items.find(({ id }) => id === lead)
  const items = first ? section.items.filter((item) => item !== first) : section.items
  return { first, drafts: section.drafts, items }
}

const inList = (section: ShelfSection, lead: string | null) => {
  const { first, drafts, items } = ordered(section, lead)
  return [...(first ? [first] : []), ...drafts, ...items].map(({ id }) => id)
}

export function ShelfCards({
  frame,
  sections,
  curating,
  selected,
  picking,
  picked,
  markOf,
  lead,
  dragOf,
  onActivate,
  onStep,
}: {
  frame: RefObject<HTMLElement | null>
  sections: readonly ShelfSection[]
  curating: ReadonlyMap<string, ShelfDraft>
  selected: string | null
  picking: boolean
  picked: Picked<ShelfItem>
  markOf: ((item: ShelfItem) => ProjectMark | null) | null
  lead: string | null
  dragOf: ((item: ShelfItem) => RefDragProps) | null
  onActivate: (item: ShelfItem, keys: PickKeys) => void
  onStep: ((item: ShelfItem) => void) | null
}) {
  const copy = useCopy(libraryCopy)
  const box = useRef<HTMLDivElement>(null)
  const { width, height } = useSize(frame)
  const grids = shelfGrid(
    width,
    height,
    sections.map(({ type, titled, drafts, items }) => ({ type, titled, count: drafts.length + items.length })),
  )
  const card = (id: string) => box.current?.querySelector<HTMLElement>(`[${CARD_ATTR}="${CSS.escape(id)}"]`) ?? null

  const shown = useRef<string | null>(null)
  const revealCard = useRef(card)
  revealCard.current = card
  useLayoutEffect(() => {
    if (!width || shown.current === selected) return
    shown.current = selected
    const node = selected ? revealCard.current(selected) : null
    const view = node?.closest('[data-slot="scroll-area-viewport"]')?.getBoundingClientRect()
    const at = node?.getBoundingClientRect()
    if (node && view && at && (at.bottom <= view.top || at.top >= view.bottom)) node.scrollIntoView({ block: 'center' })
  }, [selected, width])

  const cardOf = (item: ShelfItem, cover: number) => (
    <ItemCard
      key={item.id}
      item={item}
      cover={cover}
      revising={curating.get(item.id) ?? null}
      selected={item.id === selected}
      picking={picking}
      picked={picked.has(item.id)}
      mark={markOf?.(item) ?? null}
      drag={dragOf?.(item) ?? null}
      onActivate={onActivate}
    />
  )

  const onKeyDown = (event: KeyboardEvent) => {
    if (!isArrow(event.key) || event.altKey || event.metaKey || event.ctrlKey) return
    const target = event.target instanceof Element ? event.target : null
    if (isEditableField(target)) return
    const from = target?.closest(`[${CARD_ATTR}]`)?.getAttribute(CARD_ATTR) ?? selected
    const lists = sections.map((section) => inList(section, lead))
    const at = lists.findIndex((list) => list.includes(from ?? ''))
    const next = steppedCard(lists, grids[Math.max(0, at)]?.columns ?? 1, from, event.key)
    if (!next) return
    event.preventDefault()
    const item = sections.flatMap((section) => section.items).find(({ id }) => id === next)
    if (item && picking && event.shiftKey) onActivate(item, event)
    else if (item && !picking) onStep?.(item)
    const node = card(next)
    node?.focus({ preventScroll: true })
    node?.scrollIntoView({ block: 'nearest' })
  }
  const latestKeyDown = useRef(onKeyDown)
  latestKeyDown.current = onKeyDown
  useEffect(() => {
    const node = box.current
    if (!node) return
    const listener = (event: KeyboardEvent) => latestKeyDown.current(event)
    node.addEventListener('keydown', listener)
    return () => node.removeEventListener('keydown', listener)
  }, [])

  return (
    <div ref={box} className="flex flex-col" style={{ gap: SHELF_GAP, padding: SHELF_PADDING }} data-cards>
      {width
        ? sections.map((section, at) => {
            const grid = grids[at]
            if (!grid) return null
            const { first, items } = ordered(section, lead)
            return (
              <section key={section.type} data-section={section.type} aria-label={copy[section.type]}>
                {section.titled ? (
                  <h2
                    className="m-0 flex items-start gap-1.5 font-medium text-muted-foreground text-xs"
                    style={{ height: SECTION_HEAD, paddingTop: 8 }}
                  >
                    {copy[section.type]}
                    <span className="font-normal tabular-nums">{section.items.length}</span>
                  </h2>
                ) : null}
                <div
                  className="grid content-start"
                  style={{
                    gap: SHELF_GAP,
                    gridTemplateColumns: `repeat(${grid.columns}, ${grid.tile}px)`,
                    gridAutoRows: grid.cover + CAPTION_HEIGHT,
                  }}
                >
                  {first ? cardOf(first, grid.cover) : null}
                  {section.drafts.map((draft) =>
                    draft.type === 'style' ? (
                      <StyleDraftCard key={draft.id} draft={draft} cover={grid.cover} />
                    ) : (
                      <EffectDraftCard key={draft.id} draft={draft} cover={grid.cover} />
                    ),
                  )}
                  {items.map((item) => cardOf(item, grid.cover))}
                </div>
              </section>
            )
          })
        : null}
    </div>
  )
}
