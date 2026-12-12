import { bothOf, copyOf, type LocalizedText, localized } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from '@dfs/ui/components/ui/menu'
import { RadioGroupPrimitive, RadioPrimitive } from '@dfs/ui/components/ui/radio-group'
import { SegmentedControl, SegmentedControlItem } from '@dfs/ui/components/ui/segmented-control'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { ArrowDownWideNarrow, ArrowUpNarrowWide, LayoutGrid, List } from 'lucide-react'
import type { Display, Grouping, ViewPrefs } from '@/lib/view-prefs'
import { ASSET_SORTS, type AssetSort, defaultOrderOf, isAssetSort, type SortOrder } from '../../../shared/asset-sort'
import { viewOptionsCopy } from '../copy/library/view-options'

export const SORT_LABELS: Record<AssetSort, LocalizedText> = {
  name: bothOf(viewOptionsCopy, 'sortName'),
  added: bothOf(viewOptionsCopy, 'sortAdded'),
  size: bothOf(viewOptionsCopy, 'sortSize'),
}

export const ORDER_LABELS: Record<AssetSort, Record<SortOrder, LocalizedText>> = {
  name: { asc: bothOf(viewOptionsCopy, 'aToZ'), desc: bothOf(viewOptionsCopy, 'zToA') },
  added: { desc: bothOf(viewOptionsCopy, 'newest'), asc: bothOf(viewOptionsCopy, 'oldest') },
  size: { desc: bothOf(viewOptionsCopy, 'largest'), asc: bothOf(viewOptionsCopy, 'smallest') },
}

const DISPLAYS: { value: Display; label: LocalizedText; icon: typeof List }[] = [
  { value: 'cards', label: bothOf(viewOptionsCopy, 'cards'), icon: LayoutGrid },
  { value: 'list', label: bothOf(viewOptionsCopy, 'list'), icon: List },
]

const GROUPINGS: { value: Grouping; label: LocalizedText }[] = [
  { value: 'none', label: bothOf(viewOptionsCopy, 'noGroups') },
  { value: 'kind', label: bothOf(viewOptionsCopy, 'byKind') },
]

function ordersOf(sort: AssetSort): SortOrder[] {
  const first = defaultOrderOf(sort)
  return [first, first === 'asc' ? 'desc' : 'asc']
}

function isDisplay(value: unknown): value is Display {
  return value === 'cards' || value === 'list'
}

export function sortTitle(prefs: Pick<ViewPrefs, 'sort' | 'order'>) {
  return copyOf(viewOptionsCopy).sortTitle(
    localized(SORT_LABELS[prefs.sort]),
    localized(ORDER_LABELS[prefs.sort][prefs.order]),
  )
}

export function DisplaySwitch({ display, onChange }: { display: Display; onChange: (next: Display) => void }) {
  const copy = useCopy(viewOptionsCopy)

  return (
    <SegmentedControl
      size="sm"
      aria-label={copy.display}
      className="shrink-0"
      data-display-switch
      render={
        <RadioGroupPrimitive
          value={display}
          onValueChange={(next) => {
            if (isDisplay(next)) onChange(next)
          }}
        />
      }
    >
      {DISPLAYS.map(({ value, label, icon: Icon }) => (
        <SegmentedControlItem
          key={value}
          aria-label={localized(label)}
          title={localized(label)}
          className="max-sm:h-7"
          render={<RadioPrimitive.Root value={value} />}
        >
          <Icon />
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  )
}

export function SortMenu({
  prefs,
  labelled,
  withDisplay,
  onChange,
}: {
  prefs: ViewPrefs
  labelled: boolean
  withDisplay: boolean
  onChange: (patch: Partial<ViewPrefs>) => void
}) {
  const copy = useCopy(viewOptionsCopy)

  const Arrow = prefs.order === 'asc' ? ArrowUpNarrowWide : ArrowDownWideNarrow
  const grouped = prefs.group === 'kind' ? copy.groupedByKind : ''
  const title = copy.sortBy(sortTitle(prefs), grouped)
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button
            variant="outline"
            size={labelled ? 'sm' : 'icon-sm'}
            className={cn('shrink-0', labelled && 'max-w-32')}
            aria-label={title}
            title={labelled ? undefined : title}
            data-sort-menu={prefs.sort}
            data-sort-order={prefs.order}
          />
        }
      >
        <Arrow />
        {labelled ? <span className="truncate">{localized(SORT_LABELS[prefs.sort])}</span> : null}
      </MenuTrigger>
      <MenuPopup align="end" className="min-w-44">
        {withDisplay ? (
          <>
            <MenuGroup>
              <MenuGroupLabel>{copy.display}</MenuGroupLabel>
              <MenuRadioGroup
                value={prefs.display}
                onValueChange={(next) => {
                  if (isDisplay(next)) onChange({ display: next })
                }}
              >
                {DISPLAYS.map(({ value, label }) => (
                  <MenuRadioItem key={value} value={value} closeOnClick>
                    {localized(label)}
                  </MenuRadioItem>
                ))}
              </MenuRadioGroup>
            </MenuGroup>
            <MenuSeparator />
          </>
        ) : null}
        <MenuGroup>
          <MenuGroupLabel>{copy.sort}</MenuGroupLabel>
          <MenuRadioGroup
            value={prefs.sort}
            onValueChange={(next) => {
              if (isAssetSort(next) && next !== prefs.sort) onChange({ sort: next, order: defaultOrderOf(next) })
            }}
          >
            {ASSET_SORTS.map((sort) => (
              <MenuRadioItem key={sort} value={sort} closeOnClick>
                {localized(SORT_LABELS[sort])}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuGroup>
        <MenuSeparator />
        <MenuRadioGroup
          value={prefs.order}
          onValueChange={(next) => {
            if (next === 'asc' || next === 'desc') onChange({ order: next })
          }}
        >
          {ordersOf(prefs.sort).map((order) => (
            <MenuRadioItem key={order} value={order} closeOnClick>
              {localized(ORDER_LABELS[prefs.sort][order])}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
        <MenuSeparator />
        <MenuGroup>
          <MenuGroupLabel>{copy.group}</MenuGroupLabel>
          <MenuRadioGroup
            value={prefs.group}
            onValueChange={(next) => {
              if (next === 'none' || next === 'kind') onChange({ group: next })
            }}
          >
            {GROUPINGS.map(({ value, label }) => (
              <MenuRadioItem key={value} value={value} closeOnClick>
                {localized(label)}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuGroup>
      </MenuPopup>
    </Menu>
  )
}
