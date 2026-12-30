import { localized } from '@dfs/contracts'
import { Badge } from '@dfs/ui/components/ui/badge'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { ChevronDown } from 'lucide-react'
import { useState } from 'react'
import type { SectionInfo } from '../../../shared/sections'
import { itemDetailCopy } from '../copy/library/item-detail'
import { tiersCopy } from '../copy/library/tiers'
import { bySection, filledTiers, type Point, type TierPoints } from './points'
import { TIER_VARIANT } from './tier-lines'

const SHOWN = 4
const LONG = 96

function Points({ points, nameOf }: { points: readonly Point[]; nameOf: ((section: string) => string) | null }) {
  const copy = useCopy(itemDetailCopy)
  const [open, setOpen] = useState(false)
  const folds = points.length > SHOWN || points.some(({ text }) => text.length > LONG || text.includes('\n'))
  const shown = open ? points : points.slice(0, SHOWN)
  return (
    <>
      {bySection(shown).map((group) => (
        <div key={group.section} className="flex min-w-0 flex-col gap-1" data-point-section={group.section}>
          {nameOf ? <h4 className="m-0 font-normal text-muted-foreground text-xs">{nameOf(group.section)}</h4> : null}
          <ul className="m-0 flex list-disc flex-col gap-1.5 ps-4 text-sm leading-5 marker:text-muted-foreground/70">
            {group.points.map(({ section, text }) => (
              <li key={`${section}:${text}`} className="min-w-0 wrap-anywhere" data-point={section}>
                <span className={cn(folds && !open ? 'line-clamp-3' : 'whitespace-pre-line')}>{text}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {folds ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="inline-flex w-fit cursor-pointer items-center gap-1 rounded-sm font-medium text-muted-foreground text-xs outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
          data-points-more
        >
          <ChevronDown className={cn('size-3.5', open && 'rotate-180')} aria-hidden="true" />
          {open ? copy.less : copy.all(points.length)}
        </button>
      ) : null}
    </>
  )
}

export function TierPointsView({ points, sections }: { points: TierPoints; sections: readonly SectionInfo[] }) {
  const copy = useCopy(tiersCopy)
  const tiers = filledTiers(points)
  const used = new Set(tiers.flatMap((tier) => points[tier].map(({ section }) => section)))
  const nameOf = (id: string) => localized(sections.find((section) => section.id === id)?.name ?? id)
  return tiers.map((tier) => (
    <section key={tier} className="flex min-w-0 flex-col gap-2" data-tier-points={tier}>
      <h3 className="m-0 flex">
        <Badge variant={TIER_VARIANT[tier]}>{copy[tier]}</Badge>
      </h3>
      <Points points={points[tier]} nameOf={used.size > 1 ? nameOf : null} />
    </section>
  ))
}
