import { localized } from '@dfs/contracts'
import { ErrorText } from '@dfs/ui/components/error-text'
import { Button } from '@dfs/ui/components/ui/button'
import { Dialog, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from '@dfs/ui/components/ui/dialog'
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from '@dfs/ui/components/ui/select'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { useCopy } from '@dfs/ui/lib/language'
import { FileText } from 'lucide-react'
import { Fragment, type ReactNode, useState } from 'react'
import { useHostModal } from '@/lib/host'
import type { StyleDetail } from '../../../shared/api'
import { sectionList } from '../../../shared/sections'
import { lookSummary } from '../../../shared/sentence'
import { compareCopy } from '../copy/library/compare'
import { openItem } from './item-actions'
import { loadStyle, useLoaded } from './item-detail'
import { pointsOf } from './points'
import type { ShelfItem } from './shelf'
import { ColorDots } from './shelf-visual'
import { Shots } from './shots'
import { TierPointsView } from './tier-points'
import { useStages } from './use-stages'

export type StyleShelfItem = Extract<ShelfItem, { type: 'style' }>
export type ComparePair = readonly [string, string]

export function comparePair(styles: readonly StyleShelfItem[], chosen: readonly ShelfItem[]): ComparePair | null {
  const [first, second] = chosen
  const left = first?.id ?? styles[0]?.id
  const right = second?.id ?? styles.find(({ id }) => id !== left)?.id
  return left && right ? [left, right] : null
}

function Column({ name, children }: { name?: string | undefined; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {name ? <span className="truncate font-medium text-xs sm:hidden">{name}</span> : null}
      {children}
    </div>
  )
}

export function CompareDialog({
  styles,
  pair,
  revision,
  onPair,
}: {
  styles: readonly StyleShelfItem[]
  pair: ComparePair | null
  revision: number
  onPair: (pair: ComparePair | null) => void
}) {
  const copy = useCopy(compareCopy)
  const stages = useStages()
  const [shown, setShown] = useState(pair)
  if (pair && pair !== shown) setShown(pair)
  const left = useLoaded(shown?.[0] ?? null, revision, loadStyle)
  const right = useLoaded(shown?.[1] ?? null, revision, loadStyle)
  useHostModal(pair !== null, () => onPair(null))
  const sides = [left, right]
  const itemAt = (side: number) => styles.find(({ id }) => id === shown?.[side])
  const pick = (side: number, id: string) => {
    if (!shown) return
    const other = shown[1 - side] as string
    const replaced = id === other ? (shown[side] as string) : other
    onPair(side === 0 ? [id, replaced] : [replaced, id])
  }
  const details = sides.flatMap(({ value }) => (value ? [value] : []))
  const sections = sectionList(
    stages?.stages ?? [],
    details.flatMap((style) => Object.keys(style.sections)),
  )
  const written = sections.filter(({ id }) => details.some((style) => style.sections[id]?.trim()))
  const row = (render: (style: StyleDetail, side: number) => ReactNode, named: boolean) =>
    sides.map(({ value }, side) => (
      <Column key={side === 0 ? 'left' : 'right'} name={named ? itemAt(side)?.name : undefined}>
        {value ? render(value, side) : null}
      </Column>
    ))
  return (
    <Dialog open={pair !== null} onOpenChange={(open) => !open && onPair(null)}>
      <DialogPopup className="max-w-6xl max-sm:h-full" data-compare={shown?.join(':')}>
        <DialogHeader>
          <DialogTitle className="text-lg leading-7">{copy.title}</DialogTitle>
        </DialogHeader>
        <DialogPanel>
          <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
            {sides.map(({ value, error }, side) => {
              const item = itemAt(side)
              return (
                <div
                  key={side === 0 ? 'left' : 'right'}
                  className="flex min-w-0 flex-col gap-3"
                  data-compare-side={side}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <Select
                      value={shown?.[side] ?? null}
                      onValueChange={(id) => typeof id === 'string' && pick(side, id)}
                    >
                      <SelectTrigger
                        className="min-w-0 flex-1"
                        aria-label={side === 0 ? copy.left : copy.right}
                        data-compare-pick={side}
                      >
                        <SelectValue>
                          <span className="truncate">{item?.name}</span>
                        </SelectValue>
                      </SelectTrigger>
                      <SelectPopup alignItemWithTrigger={false}>
                        {styles.map((style) => (
                          <SelectItem key={style.id} value={style.id}>
                            {style.name}
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                    {item ? (
                      <Button
                        variant="outline"
                        onClick={() => {
                          onPair(null)
                          openItem(item)
                        }}
                        data-compare-open={side}
                      >
                        <FileText />
                        {copy.open}
                      </Button>
                    ) : null}
                  </div>
                  {value ? (
                    <>
                      <Shots key={value.id} style={value} />
                      <p className="m-0 text-sm leading-5 wrap-anywhere">{lookSummary(value.look)}</p>
                      {item?.colors.length ? <ColorDots colors={item.colors} limit={16} /> : null}
                    </>
                  ) : error ? (
                    <p className="m-0 text-destructive-foreground text-sm" role="alert">
                      <ErrorText text={error} />
                    </p>
                  ) : (
                    <Spinner className="m-6 size-5 self-center" />
                  )}
                </div>
              )
            })}
            {written.map((section) => (
              <Fragment key={section.id}>
                <h3 className="m-0 border-t pt-4 font-medium text-sm sm:col-span-2" data-compare-section={section.id}>
                  {localized(section.name)}
                </h3>
                {row((style) => {
                  const points = pointsOf(style, [section.id])
                  return style.sections[section.id]?.trim() ? (
                    <TierPointsView points={points} sections={sections} />
                  ) : (
                    <span className="text-muted-foreground text-sm">{copy.notWritten}</span>
                  )
                }, true)}
              </Fragment>
            ))}
          </div>
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  )
}
