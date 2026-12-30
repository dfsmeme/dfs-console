import { ASSET_KIND_LABELS, type AssetKind, copyOf } from '@dfs/contracts'
import { isArrow, steppedCard } from '@dfs/ui/lib/card-steps'
import { isEditableField } from '@dfs/ui/lib/context-menu'
import type { Picked, PickKeys } from '@dfs/ui/lib/multi-select'
import type { RefDragProps } from '@dfs/ui/lib/ref-drag'
import { useViewSpan, visibleRows } from '@dfs/ui/lib/row-window'
import { useWidth } from '@dfs/ui/lib/use-width'
import { cn } from '@dfs/ui/lib/utils'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { useMemo, useRef } from 'react'
import { KindDot } from '@/components/kind-badge'
import type { AssetDetail, AssetItem } from '../../../shared/api'
import type { AssetMark } from './add-to-project'
import { AssetCard } from './asset-card'
import { type AssetSection, shownAssets } from './asset-groups'
import { CAPTION_HEIGHT, cardBlocks, cardGrid, GRID_GAP, GRID_PADDING } from './card-grid'
import { useScrollAnchor } from './scroll-anchor'
import { type Reveal, useListFocus } from './use-list-focus'

export interface AssetViewProps {
  sections: AssetSection<AssetItem>[]
  collapsed: readonly AssetKind[]
  onToggleSection: (kind: AssetKind) => void
  selected: string | null
  within: string | null
  showProject: boolean
  projectNamesKnown: boolean
  markOf: ((id: string) => AssetMark | null) | null
  renaming: string | null
  picking: boolean
  picked: Picked<AssetItem>
  reveal: Reveal | null
  onSelect: (id: string) => void
  onActivate: (asset: AssetItem, event: PickKeys) => void
  onRenamed: (saved: AssetDetail | null) => void
  dragOf: ((asset: AssetItem) => RefDragProps) | null
}

export function sectionClosed(section: AssetSection<unknown>, collapsed: readonly AssetKind[]) {
  return section.kind !== null && collapsed.includes(section.kind)
}

export function SectionTitle({
  kind,
  count,
  closed,
  onToggle,
  className,
}: {
  kind: AssetKind
  count: number
  closed: boolean
  onToggle: (kind: AssetKind) => void
  className?: string
}) {
  const Chevron = closed ? ChevronRight : ChevronDown
  return (
    <button
      type="button"
      aria-expanded={!closed}
      onClick={() => onToggle(kind)}
      data-asset-section={kind}
      className={cn(
        'flex w-fit cursor-pointer items-center gap-1.5 rounded-md font-medium text-foreground text-sm leading-5 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
        className,
      )}
    >
      <Chevron className="size-3.5 shrink-0" aria-hidden="true" />
      <KindDot kind={kind} />
      <span>{copyOf(ASSET_KIND_LABELS)[kind]}</span>
      <span className="text-muted-foreground text-xs tabular-nums">{count}</span>
    </button>
  )
}

export function cursorOf(target: EventTarget | null) {
  return target instanceof Element ? (target.closest('[data-asset]')?.getAttribute('data-asset') ?? null) : null
}

export function AssetCards({
  sections,
  collapsed,
  onToggleSection,
  selected,
  within,
  showProject,
  projectNamesKnown,
  markOf,
  renaming,
  picking,
  picked,
  reveal,
  onSelect,
  onActivate,
  onRenamed,
  dragOf,
  opensAside,
}: AssetViewProps & { opensAside: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const grid = cardGrid(useWidth(box))
  const open = useMemo(
    () => sections.map((section) => (sectionClosed(section, collapsed) ? [] : section.assets)),
    [sections, collapsed],
  )
  const blocks = cardBlocks(
    sections.map((section, at) => ({ titled: section.kind !== null, count: open[at]?.length ?? 0 })),
    grid,
  )
  const ranges = visibleRows(blocks, useViewSpan(box))
  const ids = useMemo(() => open.map((assets) => assets.map((asset) => asset.id)), [open])
  useScrollAnchor(box, { blocks, columns: grid.columns, ids }, selected)
  const cursor = useRef<string | null>(null)
  const focus = useListFocus(
    box,
    blocks,
    (id) => {
      for (const [block, assets] of open.entries()) {
        const at = assets.findIndex((asset) => asset.id === id)
        if (at >= 0) return { block, row: Math.floor(at / grid.columns) }
      }
      return null
    },
    reveal,
    (event) => onKeyDown(event),
  )
  const onKeyDown = (event: KeyboardEvent) => {
    if (!isArrow(event.key) || event.altKey || event.metaKey || event.ctrlKey) return
    if (isEditableField(event.target instanceof Element ? event.target : null)) return
    const from = cursorOf(event.target) ?? cursor.current ?? selected
    const next = steppedCard(ids, grid.columns, from, event.key)
    if (!next) return
    event.preventDefault()
    cursor.current = next
    const asset = shownAssets(sections, collapsed).find((each) => each.id === next)
    if (picking && event.shiftKey && asset) onActivate(asset, event)
    else if (!picking && opensAside) onSelect(next)
    focus(next)
  }
  return (
    <div ref={box} tabIndex={-1} className="outline-none" data-asset-cards>
      {grid.imageHeight === 0
        ? null
        : sections.map((section, at) => {
            const assets = open[at] ?? []
            const block = blocks[at]
            const { from, to } = ranges[at] ?? { from: 0, to: 0 }
            if (!block) return null
            return (
              <section key={section.kind ?? 'all'} data-section={section.kind ?? undefined}>
                <div className="flex items-center px-4" style={{ height: block.head }}>
                  {section.kind ? (
                    <SectionTitle
                      kind={section.kind}
                      count={section.assets.length}
                      closed={sectionClosed(section, collapsed)}
                      onToggle={onToggleSection}
                      className="h-8"
                    />
                  ) : null}
                </div>
                <div
                  className="grid content-start"
                  style={{
                    height: block.rows * block.rowHeight,
                    paddingTop: from * block.rowHeight,
                    paddingInline: GRID_PADDING,
                    columnGap: GRID_GAP,
                    gridAutoRows: block.rowHeight,
                    gridTemplateColumns: `repeat(${grid.columns}, minmax(0, 1fr))`,
                    marginBottom: block.tail,
                  }}
                >
                  {assets.slice(from * grid.columns, to * grid.columns).map((asset) => (
                    <AssetCard
                      key={asset.id}
                      asset={asset}
                      height={grid.imageHeight + CAPTION_HEIGHT}
                      imageHeight={grid.imageHeight}
                      selected={asset.id === selected}
                      picking={picking}
                      picked={picked.has(asset.id)}
                      showKind={section.kind === null}
                      within={within}
                      showProject={showProject}
                      projectNamesKnown={projectNamesKnown}
                      mark={markOf?.(asset.id) ?? null}
                      renaming={asset.id === renaming}
                      onActivate={onActivate}
                      onRenamed={onRenamed}
                      drag={dragOf && asset.id !== renaming ? dragOf(asset) : null}
                    />
                  ))}
                </div>
              </section>
            )
          })}
    </div>
  )
}
