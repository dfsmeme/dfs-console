import { ASSET_KIND_LABELS, type AssetKind, copyOf } from '@dfs/contracts'
import { cn } from '@dfs/ui/lib/utils'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { KindDot } from '@/components/kind-badge'
import type { RefDragProps } from '@/lib/ref-drag'
import type { AssetDetail, AssetItem } from '../../../shared/api'
import { AssetCard } from './asset-card'
import type { AssetSection } from './asset-groups'

export interface AssetViewProps {
  sections: AssetSection<AssetItem>[]
  collapsed: readonly AssetKind[]
  onToggleSection: (kind: AssetKind) => void
  selected: string | null
  showProject: boolean
  projectNamesKnown: boolean
  renaming: string | null
  onSelect: (id: string) => void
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
        'flex w-fit cursor-pointer items-center gap-1.5 rounded-md font-medium text-muted-foreground text-xs leading-4 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
        className,
      )}
    >
      <Chevron className="size-3.5 shrink-0" aria-hidden="true" />
      <KindDot kind={kind} />
      <span>{copyOf(ASSET_KIND_LABELS)[kind]}</span>
      <span className="tabular-nums">{count}</span>
    </button>
  )
}

export function AssetCards({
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
}: AssetViewProps) {
  return sections.map((section) => {
    const closed = sectionClosed(section, collapsed)
    return (
      <section key={section.kind ?? 'all'} className="flex flex-col" data-section={section.kind ?? undefined}>
        {section.kind ? (
          <SectionTitle
            kind={section.kind}
            count={section.assets.length}
            closed={closed}
            onToggle={onToggleSection}
            className="mx-4 mt-2 h-8"
          />
        ) : null}
        {closed ? null : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3 px-4 pt-2 pb-4">
            {section.assets.map((asset) => (
              <AssetCard
                key={asset.id}
                asset={asset}
                selected={asset.id === selected}
                showProject={showProject}
                projectNamesKnown={projectNamesKnown}
                renaming={asset.id === renaming}
                onSelect={onSelect}
                onRenamed={onRenamed}
                drag={dragOf && asset.id !== renaming ? dragOf(asset) : null}
              />
            ))}
          </div>
        )}
      </section>
    )
  })
}
