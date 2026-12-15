import { localized } from '@dfs/contracts'
import { Badge } from '@dfs/ui/components/ui/badge'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { useState } from 'react'
import type { SectionInfo } from '../../../shared/sections'
import { itemDetailCopy } from '../copy/library/item-detail'
import { tiersCopy } from '../copy/library/tiers'
import { filledTiers, type Point, type TierPoints } from './points'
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
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-sm leading-5">
        {shown.map(({ section, text }) => (
          <li
            key={`${section}:${text}`}
            className={cn('min-w-0 wrap-anywhere', open ? 'whitespace-pre-line' : 'line-clamp-3')}
            data-point={section}
          >
            {nameOf ? <span className="text-muted-foreground">{nameOf(section)} · </span> : null}
            {text}
          </li>
        ))}
      </ul>
      {folds ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="w-fit cursor-pointer rounded-sm text-muted-foreground text-xs outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
          data-points-more
        >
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
    <section key={tier} className="flex min-w-0 flex-col gap-1.5" data-tier-points={tier}>
      <h3 className="m-0 flex">
        <Badge variant={TIER_VARIANT[tier]}>{copy[tier]}</Badge>
      </h3>
      <Points points={points[tier]} nameOf={used.size > 1 ? nameOf : null} />
    </section>
  ))
}
