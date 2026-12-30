import { ASSET_KIND_LABELS, copyOf } from '@dfs/contracts'
import { FavoriteMark, PickMark } from '@dfs/ui/components/card-marks'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@dfs/ui/components/ui/table'
import { isEditableField } from '@dfs/ui/lib/context-menu'
import { useCopy } from '@dfs/ui/lib/language'
import type { RefDragProps } from '@dfs/ui/lib/ref-drag'
import { useViewSpan, visibleRows } from '@dfs/ui/lib/row-window'
import { useWidth } from '@dfs/ui/lib/use-width'
import { cn } from '@dfs/ui/lib/utils'
import { ChevronDown, ChevronUp, Unplug } from 'lucide-react'
import { memo, type ReactNode, type KeyboardEvent as RowKeyEvent, useMemo, useRef } from 'react'
import { KeptTail } from '@/components/kept-tail'
import { CompactKind, KindDot } from '@/components/kind-badge'
import { formatBytes, formatDate, formatDay, formatDuration, formatResolution } from '@/lib/format'
import type { AssetItem } from '../../../shared/api'
import type { AssetOrder, AssetSort } from '../../../shared/asset-sort'
import { addCopy } from '../copy/library/add'
import { assetTableCopy } from '../copy/library/asset-table'
import type { AssetMark } from './add-to-project'
import { ASSET_MENU_ATTR, AssetVisual, isUnavailable, NameEditor, placeOf } from './asset-card'
import { shownAssets, steppedId } from './asset-groups'
import { type AssetViewProps, cursorOf, SectionTitle, sectionClosed } from './asset-sections'
import { splitTail } from './kept-tail'
import { ProjectMark } from './project-bar'
import { columnCount, type TableColumns, tableColumns } from './table-columns'
import { useListFocus } from './use-list-focus'

const CELL = 'px-1.5 py-2 leading-5'
const ROW_HEIGHT = 49
const SECTION_HEIGHT = 37
const HEADER_HEIGHT = 41

function SortHead({
  sort,
  label,
  order,
  onSort,
  className,
  end = false,
}: {
  sort: AssetSort
  label: string
  order: AssetOrder
  onSort: (sort: AssetSort) => void
  className?: string
  end?: boolean
}) {
  const active = order.sort === sort
  const Arrow = order.order === 'asc' ? ChevronUp : ChevronDown
  return (
    <TableHead
      className={cn('px-1.5', className)}
      aria-sort={active ? (order.order === 'asc' ? 'ascending' : 'descending') : undefined}
      data-sort-head={sort}
    >
      <button
        type="button"
        onClick={() => onSort(sort)}
        className={cn(
          'flex w-full cursor-pointer items-center gap-1 rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
          end && 'justify-end',
          active && 'text-foreground',
        )}
      >
        {label}
        {active ? <Arrow className="size-3.5 shrink-0" aria-hidden="true" /> : null}
      </button>
    </TableHead>
  )
}

function Muted({ children, title }: { children: ReactNode; title?: string }) {
  return (
    <span className="block truncate text-muted-foreground tabular-nums" title={title}>
      {children}
    </span>
  )
}

const AssetRow = memo(function AssetRow({
  asset,
  columns,
  selected,
  within,
  projectNamesKnown,
  mark,
  renaming,
  picking,
  picked,
  onActivate,
  onRenamed,
  drag,
}: Pick<AssetViewProps, 'within' | 'projectNamesKnown' | 'picking' | 'onActivate' | 'onRenamed'> & {
  asset: AssetItem
  columns: TableColumns
  selected: boolean
  picked: boolean
  mark: AssetMark | null
  renaming: boolean
  drag: RefDragProps | null
}) {
  const words = useCopy(addCopy)
  const unavailable = isUnavailable(asset)
  const timed = asset.media === 'video' || asset.media === 'audio'
  const framed = asset.media === 'video' || asset.media === 'image'
  const place = placeOf(asset, within, projectNamesKnown)
  const onKeyDown = (event: RowKeyEvent<HTMLTableRowElement>) => {
    if (event.target !== event.currentTarget || renaming) return
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    onActivate(asset, event)
  }
  return (
    <TableRow
      tabIndex={0}
      aria-selected={picking ? picked : selected}
      data-focused={(!picking && selected) || renaming || undefined}
      data-asset={asset.id}
      {...{ [ASSET_MENU_ATTR]: asset.id }}
      {...drag}
      data-renaming={renaming || undefined}
      onClick={renaming ? undefined : (event) => onActivate(asset, event)}
      onKeyDown={onKeyDown}
      style={{ height: ROW_HEIGHT, scrollMarginTop: HEADER_HEIGHT }}
      className={cn(
        'cursor-pointer outline-2 outline-transparent -outline-offset-2 focus-visible:outline-primary/60 data-focused:outline-primary/60 aria-selected:bg-primary/8 aria-selected:hover:bg-primary/8 data-renaming:cursor-default',
        picking && 'select-none',
      )}
    >
      <TableCell className="py-2 ps-4 pe-0">
        <div className="flex items-center gap-2">
          {picking ? <PickMark picked={picked} className="shrink-0" /> : null}
          <div className="h-8 w-14 shrink-0 overflow-hidden rounded-md border bg-muted">
            <AssetVisual asset={asset} small className={unavailable ? 'opacity-50' : undefined} />
          </div>
        </div>
      </TableCell>
      <TableCell className={CELL}>
        {renaming ? (
          <NameEditor asset={asset} onDone={onRenamed} />
        ) : (
          <span className="flex min-w-0 items-center gap-1.5">
            <KeptTail parts={splitTail(asset.name)} title={asset.name} className="font-medium" />
            {unavailable ? (
              <span
                className="flex shrink-0 items-center gap-1 text-warning-foreground text-xs"
                title={words.missing}
                data-unavailable
              >
                <Unplug className="size-3.5" aria-hidden="true" />
                <span className={cn(!columns.kindLabel && 'sr-only')}>{words.missing}</span>
              </span>
            ) : null}
            {asset.favorite ? <FavoriteMark /> : null}
            {mark ? <ProjectMark mark={mark} /> : null}
          </span>
        )}
      </TableCell>
      <TableCell className={CELL}>
        <span
          className="flex min-w-0 items-center gap-1.5 text-muted-foreground"
          title={copyOf(ASSET_KIND_LABELS)[asset.kind]}
        >
          <KindDot kind={asset.kind} className="size-2" />
          <CompactKind kind={asset.kind} className={cn(!columns.kindLabel && 'sr-only')} />
        </span>
      </TableCell>
      {columns.duration ? (
        <TableCell className={cn(CELL, 'text-right')}>
          <Muted>{timed ? formatDuration(asset.duration) : null}</Muted>
        </TableCell>
      ) : null}
      {columns.resolution ? (
        <TableCell className={CELL}>
          <Muted>{framed ? formatResolution(asset.width, asset.height) : null}</Muted>
        </TableCell>
      ) : null}
      <TableCell className={cn(CELL, 'text-right')}>
        <Muted>{formatBytes(asset.size)}</Muted>
      </TableCell>
      {columns.added ? (
        <TableCell className={CELL}>
          <Muted title={formatDate(asset.uploadedAt)}>{formatDay(asset.uploadedAt)}</Muted>
        </TableCell>
      ) : null}
      {columns.project ? (
        <TableCell className={CELL}>
          {place ? <KeptTail parts={place.parts} title={place.title} className="text-muted-foreground" /> : null}
        </TableCell>
      ) : null}
      <TableCell className="p-0" />
    </TableRow>
  )
})

export function AssetTable({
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
  order,
  onSort,
}: AssetViewProps & { order: AssetOrder; onSort: (sort: AssetSort) => void }) {
  const copy = useCopy(assetTableCopy)

  const box = useRef<HTMLDivElement>(null)
  const width = useWidth(box)
  const columns = useMemo(() => tableColumns(width, showProject), [width, showProject])
  const open = sections.map((section) => (sectionClosed(section, collapsed) ? [] : section.assets))
  const blocks = sections.map((section, at) => ({
    head: (section.kind ? SECTION_HEIGHT : 0) + (at === 0 ? HEADER_HEIGHT : 0),
    rows: open[at]?.length ?? 0,
    rowHeight: ROW_HEIGHT,
    tail: 0,
  }))
  const ranges = visibleRows(blocks, useViewSpan(box))
  const cursor = useRef<string | null>(null)
  const focus = useListFocus(
    box,
    blocks,
    (id) => {
      for (const [block, assets] of open.entries()) {
        const row = assets.findIndex((asset) => asset.id === id)
        if (row >= 0) return { block, row }
      }
      return null
    },
    reveal,
    (event) => onKeyDown(event),
    HEADER_HEIGHT,
  )
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    if (event.altKey || event.metaKey || event.ctrlKey || (event.shiftKey && !picking)) return
    if (isEditableField(event.target instanceof Element ? event.target : null)) return
    const assets = shownAssets(sections, collapsed)
    const from = cursorOf(event.target) ?? (picking ? cursor.current : selected)
    const next = steppedId(
      assets.map((asset) => asset.id),
      from,
      event.key === 'ArrowDown' ? 1 : -1,
    )
    if (!next) return
    event.preventDefault()
    cursor.current = next
    const asset = assets.find((each) => each.id === next)
    if (picking && event.shiftKey && asset) onActivate(asset, event)
    else if (!picking) onSelect(next)
    focus(next)
  }
  const span = columnCount(columns)
  const spacer = (height: number) =>
    height > 0 ? (
      <tr style={{ height }}>
        <td colSpan={span} className="p-0" />
      </tr>
    ) : null
  return (
    <div ref={box} tabIndex={-1} className="pb-4 outline-none" data-asset-table>
      <Table
        render={<div className="overflow-x-visible!" />}
        role="grid"
        aria-label={copy.assets}
        aria-multiselectable={picking}
        className="table-fixed"
      >
        <TableHeader className="sticky top-0 z-10 bg-background shadow-[0_1px_0_var(--border)]">
          <TableRow className="hover:bg-transparent">
            <TableHead className={cn('ps-4 pe-0', picking ? 'w-25' : 'w-18')}>
              <span className="sr-only">{copy.thumbnail}</span>
            </TableHead>
            <SortHead sort="name" label={copy.name} order={order} onSort={onSort} />
            <TableHead className={cn('px-1.5', columns.kindLabel ? 'w-22' : 'w-6')}>
              <span className={cn(!columns.kindLabel && 'sr-only')}>{copy.kind}</span>
            </TableHead>
            {columns.duration ? <TableHead className="w-19 px-1.5 text-right">{copy.duration}</TableHead> : null}
            {columns.resolution ? <TableHead className="w-26 px-1.5">{copy.resolution}</TableHead> : null}
            <SortHead sort="size" label={copy.size} order={order} onSort={onSort} end className="w-20" />
            {columns.added ? (
              <SortHead sort="added" label={copy.addedAt} order={order} onSort={onSort} className="w-24" />
            ) : null}
            {columns.project ? (
              <TableHead className={cn('px-1.5', width < 960 ? 'w-38' : 'w-52')}>{copy.from}</TableHead>
            ) : null}
            <TableHead className="w-1.5 p-0" />
          </TableRow>
        </TableHeader>
        {sections.map((section, at) => {
          const assets = open[at] ?? []
          const { from, to } = ranges[at] ?? { from: 0, to: 0 }
          return (
            <TableBody key={section.kind ?? 'all'} data-section={section.kind ?? undefined}>
              {section.kind ? (
                <tr className="border-b">
                  <td colSpan={span} className="h-9 px-4 align-middle">
                    <SectionTitle
                      kind={section.kind}
                      count={section.assets.length}
                      closed={sectionClosed(section, collapsed)}
                      onToggle={onToggleSection}
                    />
                  </td>
                </tr>
              ) : null}
              {spacer(from * ROW_HEIGHT)}
              {assets.slice(from, to).map((asset) => (
                <AssetRow
                  key={asset.id}
                  asset={asset}
                  columns={columns}
                  selected={asset.id === selected}
                  picking={picking}
                  picked={picked.has(asset.id)}
                  within={within}
                  projectNamesKnown={projectNamesKnown}
                  mark={markOf?.(asset.id) ?? null}
                  renaming={asset.id === renaming}
                  onActivate={onActivate}
                  onRenamed={onRenamed}
                  drag={dragOf && asset.id !== renaming ? dragOf(asset) : null}
                />
              ))}
              {spacer((assets.length - to) * ROW_HEIGHT)}
            </TableBody>
          )
        })}
      </Table>
    </div>
  )
}
