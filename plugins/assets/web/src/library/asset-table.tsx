import { ASSET_KIND_LABELS, copyOf } from '@dfs/contracts'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@dfs/ui/components/ui/table'
import { isEditableField } from '@dfs/ui/lib/context-menu'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { type KeyboardEvent, type ReactNode, useRef } from 'react'
import { KindDot } from '@/components/kind-badge'
import { formatBytes, formatDate, formatDay, formatDuration, formatResolution } from '@/lib/format'
import type { RefDragProps } from '@/lib/ref-drag'
import { useWidth } from '@/lib/use-width'
import type { AssetItem } from '../../../shared/api'
import type { AssetOrder, AssetSort } from '../../../shared/asset-sort'
import { assetTableCopy } from '../copy/library/asset-table'
import { ASSET_MENU_ATTR, AssetVisual, NameEditor } from './asset-card'
import { shownAssets, steppedId } from './asset-groups'
import { type AssetViewProps, SectionTitle, sectionClosed } from './asset-sections'
import { originText, projectTitle } from './project-name'
import { columnCount, type TableColumns, tableColumns } from './table-columns'

const CELL = 'py-2 leading-5'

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
      className={className}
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

function AssetRow({
  asset,
  columns,
  selected,
  projectNamesKnown,
  renaming,
  onSelect,
  onRenamed,
  drag,
}: Pick<AssetViewProps, 'projectNamesKnown' | 'onSelect' | 'onRenamed'> & {
  asset: AssetItem
  columns: TableColumns
  selected: boolean
  renaming: boolean
  drag: RefDragProps | null
}) {
  const timed = asset.media === 'video' || asset.media === 'audio'
  const framed = asset.media === 'video' || asset.media === 'image'
  const project = originText(asset, projectNamesKnown)
  const projectHover = asset.projectId ? projectTitle(asset.projectName, asset.projectDir, projectNamesKnown) : project
  const onKeyDown = (event: KeyboardEvent<HTMLTableRowElement>) => {
    if (event.target !== event.currentTarget || renaming) return
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    onSelect(asset.id)
  }
  return (
    <TableRow
      tabIndex={0}
      aria-selected={selected}
      data-asset={asset.id}
      {...{ [ASSET_MENU_ATTR]: asset.id }}
      {...drag}
      data-renaming={renaming || undefined}
      onClick={renaming ? undefined : () => onSelect(asset.id)}
      onKeyDown={onKeyDown}
      className="cursor-pointer outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2 aria-selected:bg-primary/8 aria-selected:hover:bg-primary/8 data-renaming:cursor-default"
    >
      <TableCell className="py-2 ps-4 pe-0">
        <div className="h-8 w-14 overflow-hidden rounded-md border bg-muted">
          <AssetVisual asset={asset} small />
        </div>
      </TableCell>
      <TableCell className={CELL}>
        {renaming ? (
          <NameEditor asset={asset} onDone={onRenamed} />
        ) : (
          <span className="block truncate font-medium" title={asset.name}>
            {asset.name}
          </span>
        )}
      </TableCell>
      <TableCell className={CELL}>
        <span
          className="flex min-w-0 items-center gap-1.5 text-muted-foreground"
          title={copyOf(ASSET_KIND_LABELS)[asset.kind]}
        >
          <KindDot kind={asset.kind} className="size-2" />
          <span className={cn('truncate', !columns.kindLabel && 'sr-only')}>
            {copyOf(ASSET_KIND_LABELS)[asset.kind]}
          </span>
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
          <Muted title={projectHover}>{project}</Muted>
        </TableCell>
      ) : null}
      <TableCell className="p-0" />
    </TableRow>
  )
}

export function AssetTable({
  sections,
  collapsed,
  onToggleSection,
  selected,
  showProject,
  projectNamesKnown,
  renaming,
  onSelect,
  onRenamed,
  dragOf,
  order,
  onSort,
}: AssetViewProps & { order: AssetOrder; onSort: (sort: AssetSort) => void }) {
  const copy = useCopy(assetTableCopy)

  const box = useRef<HTMLDivElement>(null)
  const columns = tableColumns(useWidth(box), showProject)
  const onKeyDown = (event: KeyboardEvent<HTMLTableElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return
    if (isEditableField(event.target instanceof Element ? event.target : null)) return
    const ids = shownAssets(sections, collapsed).map((asset) => asset.id)
    const next = steppedId(ids, selected, event.key === 'ArrowDown' ? 1 : -1)
    if (!next) return
    event.preventDefault()
    onSelect(next)
    box.current?.querySelector<HTMLElement>(`[data-asset="${CSS.escape(next)}"]`)?.focus()
  }
  return (
    <div ref={box} className="pt-2 pb-4" data-asset-table>
      <Table role="grid" aria-label={copy.assets} className="table-fixed" onKeyDown={onKeyDown}>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-18 ps-4 pe-0">
              <span className="sr-only">{copy.thumbnail}</span>
            </TableHead>
            <SortHead sort="name" label={copy.name} order={order} onSort={onSort} />
            <TableHead className={columns.kindLabel ? 'w-20' : 'w-8'}>
              <span className={cn(!columns.kindLabel && 'sr-only')}>{copy.kind}</span>
            </TableHead>
            {columns.duration ? <TableHead className="w-18 text-right">{copy.duration}</TableHead> : null}
            {columns.resolution ? <TableHead className="w-28">{copy.resolution}</TableHead> : null}
            <SortHead sort="size" label={copy.size} order={order} onSort={onSort} end className="w-20" />
            {columns.added ? (
              <SortHead sort="added" label={copy.addedAt} order={order} onSort={onSort} className="w-24" />
            ) : null}
            {columns.project ? <TableHead className="w-40">{copy.project}</TableHead> : null}
            <TableHead className="w-1.5 p-0" />
          </TableRow>
        </TableHeader>
        {sections.map((section) => {
          const closed = sectionClosed(section, collapsed)
          return (
            <TableBody key={section.kind ?? 'all'} data-section={section.kind ?? undefined}>
              {section.kind ? (
                <tr className="border-b">
                  <td colSpan={columnCount(columns)} className="h-9 px-4 align-middle">
                    <SectionTitle
                      kind={section.kind}
                      count={section.assets.length}
                      closed={closed}
                      onToggle={onToggleSection}
                    />
                  </td>
                </tr>
              ) : null}
              {closed
                ? null
                : section.assets.map((asset) => (
                    <AssetRow
                      key={asset.id}
                      asset={asset}
                      columns={columns}
                      selected={asset.id === selected}
                      projectNamesKnown={projectNamesKnown}
                      renaming={asset.id === renaming}
                      onSelect={onSelect}
                      onRenamed={onRenamed}
                      drag={dragOf && asset.id !== renaming ? dragOf(asset) : null}
                    />
                  ))}
            </TableBody>
          )
        })}
      </Table>
    </div>
  )
}
