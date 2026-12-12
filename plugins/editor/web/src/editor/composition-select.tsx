import {
  Select,
  SelectGroup,
  SelectGroupLabel,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  selectTriggerIconClassName,
  selectTriggerVariants,
} from '@dfs/ui/components/ui/select'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { ChevronsUpDownIcon } from 'lucide-react'
import type { AnyComposition } from '@/remotion/internals'
import { compositionSelectCopy } from '../copy/editor/composition-select'
import { compositionMeta } from './compositions'
import type { CompositionFace } from './header-fit'

const TRIGGER = 'w-auto min-w-20 shrink gap-1.5'

function TriggerFace({ value, size, face }: { value: string; size: string | null; face: CompositionFace }) {
  const copy = useCopy(compositionSelectCopy)

  return (
    <>
      {face === 'full' ? <span className="shrink-0 text-muted-foreground">{copy.composition}</span> : null}
      <span className="min-w-0 max-w-48 truncate font-medium">{value}</span>
      {face === 'full' && size ? <span className="shrink-0 text-muted-foreground tabular-nums">{size}</span> : null}
    </>
  )
}

export function CompositionFaceCopy({
  compositions,
  value,
  face,
}: {
  compositions: AnyComposition[]
  value: string
  face: CompositionFace
}) {
  const current = compositions.find((composition) => composition.id === value)
  return (
    <span className={cn(selectTriggerVariants({ size: 'sm' }), TRIGGER)} data-fit={`composition-${face}`}>
      <TriggerFace value={value} size={current ? compositionMeta(current).size : null} face={face} />
      <span className="flex">
        <ChevronsUpDownIcon className={selectTriggerIconClassName} />
      </span>
    </span>
  )
}

function Meta({ composition }: { composition: AnyComposition }) {
  const meta = compositionMeta(composition)
  return (
    <>
      {meta.size ? <span className="text-muted-foreground tabular-nums">{meta.size}</span> : null}
      {meta.duration ? <span className="text-muted-foreground tabular-nums">{meta.duration}</span> : null}
    </>
  )
}

export function CompositionSelect({
  compositions,
  value,
  face,
  onChange,
}: {
  compositions: AnyComposition[]
  value: string
  face: CompositionFace
  onChange: (id: string) => void
}) {
  const copy = useCopy(compositionSelectCopy)

  const groups = new Map<string, AnyComposition[]>()
  for (const composition of compositions) {
    const folder = composition.folderName ?? ''
    groups.set(folder, [...(groups.get(folder) ?? []), composition])
  }
  const current = compositions.find((composition) => composition.id === value)
  const meta = current ? compositionMeta(current) : null
  return (
    <Select
      value={value}
      onValueChange={(next) => {
        if (typeof next === 'string') onChange(next)
      }}
    >
      <SelectTrigger
        size="sm"
        className={TRIGGER}
        title={
          current
            ? copy.current(current.id, meta?.size ? ` · ${meta.size}` : '', meta?.duration ? ` · ${meta.duration}` : '')
            : copy.composition
        }
        aria-label={copy.composition}
        data-testid="composition-select"
      >
        <TriggerFace value={value} size={meta?.size ?? null} face={face} />
      </SelectTrigger>
      <SelectPopup align="start" alignItemWithTrigger={false} className="max-w-[min(28rem,calc(100vw-1rem))] min-w-56">
        {[...groups].map(([folder, list]) => {
          const items = list.map((composition) => (
            <SelectItem key={composition.id} value={composition.id} data-testid="composition-option">
              <span className="flex min-w-0 items-baseline gap-4">
                <span className="min-w-0 truncate font-medium">{composition.id}</span>
                <span className="ml-auto flex shrink-0 gap-2 text-xs">
                  <Meta composition={composition} />
                </span>
              </span>
            </SelectItem>
          ))
          return folder ? (
            <SelectGroup key={folder}>
              <SelectGroupLabel>{folder}</SelectGroupLabel>
              {items}
            </SelectGroup>
          ) : (
            <SelectGroup key="">{items}</SelectGroup>
          )
        })}
      </SelectPopup>
    </Select>
  )
}
