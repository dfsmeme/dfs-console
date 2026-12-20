import { ASSET_KIND_LABELS, ASSET_KINDS, type AssetKind, copyOf } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@dfs/ui/components/ui/input-group'
import { RadioGroupPrimitive, RadioPrimitive } from '@dfs/ui/components/ui/radio-group'
import { SegmentedControl, SegmentedControlItem } from '@dfs/ui/components/ui/segmented-control'
import {
  Select,
  SelectGroup,
  SelectGroupLabel,
  SelectItem,
  SelectPopup,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@dfs/ui/components/ui/select'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { Search, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { KindDot } from '@/components/kind-badge'
import type { ViewState } from '@/lib/view-state'
import type { AssetList } from '../../../shared/api'
import { filtersCopy } from '../copy/library/filters'
import { kindRowFits } from './kind-row'
import {
  ALL_PROJECTS,
  type ProjectScopeOption,
  projectScopeChange,
  projectScopeOptions,
  projectScopeSelected,
  projectScopeValue,
  THIS_PROJECT,
} from './project-scope'

const ALL_KINDS = 'all'

function kindValue(value: unknown, kinds: readonly AssetKind[]) {
  return value === ALL_KINDS ? null : kinds.find((kind) => kind === value)
}

const SHORT_WHEN_NARROW_KIND = '@max-[5.5em]/kind:hidden'
const NAME_ONLY_WHEN_NARROW_SCOPE = '@max-[10.75em]/scope:hidden'

function KindLabel({ kind }: { kind: AssetKind | null }) {
  const copy = useCopy(filtersCopy)

  if (!kind)
    return (
      <>
        <span className={SHORT_WHEN_NARROW_KIND}>{copy.all}</span>
        {copy.kind}
      </>
    )
  return (
    <span className="flex items-center gap-2">
      <KindDot kind={kind} />
      {copyOf(ASSET_KIND_LABELS)[kind]}
    </span>
  )
}

function KindSegments({
  kind,
  kinds,
  counts,
  onChoose,
}: {
  kind: AssetKind | null
  kinds: readonly AssetKind[]
  counts?: Record<string, number>
  onChoose?: (value: unknown) => void
}) {
  const copy = useCopy(filtersCopy)

  return (
    <SegmentedControl
      size="sm"
      aria-label={copy.byKind}
      data-kind-filter={onChoose ? '' : undefined}
      render={<RadioGroupPrimitive value={kind ?? ALL_KINDS} onValueChange={(next) => onChoose?.(next)} />}
    >
      <SegmentedControlItem render={<RadioPrimitive.Root value={ALL_KINDS} />}>{copy.allKinds}</SegmentedControlItem>
      {kinds.map((value) => (
        <SegmentedControlItem key={value} render={<RadioPrimitive.Root value={value} />}>
          <KindDot kind={value} />
          {copyOf(ASSET_KIND_LABELS)[value]}
          {counts ? <span className="text-muted-foreground tabular-nums">{counts[value] ?? 0}</span> : null}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  )
}

export function KindFilter({
  kind,
  kinds = ASSET_KINDS,
  counts,
  onChange,
}: {
  kind: AssetKind | null
  kinds?: readonly AssetKind[]
  counts?: Record<string, number>
  onChange: (next: AssetKind | null) => void
}) {
  const copy = useCopy(filtersCopy)

  const slotRef = useRef<HTMLDivElement>(null)
  const rowRef = useRef<HTMLDivElement>(null)
  const [fits, setFits] = useState(false)
  useLayoutEffect(() => {
    const slot = slotRef.current
    const row = rowRef.current
    if (!slot || !row) return
    const decide = () => setFits(kindRowFits(row.getBoundingClientRect().width, slot.getBoundingClientRect().width))
    decide()
    const observer = new ResizeObserver(decide)
    observer.observe(slot)
    observer.observe(row)
    return () => observer.disconnect()
  }, [])
  const choose = (value: unknown) => {
    const next = kindValue(value, kinds)
    if (next !== undefined) onChange(next)
  }
  return (
    <div ref={slotRef} className="relative flex min-w-0 flex-1 basis-0 items-center">
      {fits ? (
        <KindSegments kind={kind} kinds={kinds} counts={counts} onChoose={choose} />
      ) : (
        <Select value={kind ?? ALL_KINDS} onValueChange={choose}>
          <SelectTrigger
            size="sm"
            className="@container/kind w-full min-w-0 max-w-44 max-sm:max-w-none"
            aria-label={copy.byKind}
            data-kind-select
          >
            <SelectValue>
              <KindLabel kind={kind} />
            </SelectValue>
          </SelectTrigger>
          <SelectPopup alignItemWithTrigger={false}>
            <SelectItem value={ALL_KINDS}>{copy.allKinds}</SelectItem>
            {kinds.map((value) => (
              <SelectItem key={value} value={value}>
                <KindLabel kind={value} />
                {counts ? (
                  <span className="ms-auto text-muted-foreground tabular-nums">{counts[value] ?? 0}</span>
                ) : null}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      )}
      <div className="pointer-events-none invisible absolute inset-0 overflow-hidden" aria-hidden="true" inert>
        <div ref={rowRef} className="w-max">
          <KindSegments kind={kind} kinds={kinds} counts={counts} />
        </div>
      </div>
    </div>
  )
}

export function SearchBox({ value, onChange }: { value: string; onChange: (next: string) => void }) {
  const copy = useCopy(filtersCopy)

  const [draft, setDraft] = useState(value)
  useEffect(() => setDraft(value), [value])
  useEffect(() => {
    if (draft === value) return
    const timer = setTimeout(() => onChange(draft), 250)
    return () => clearTimeout(timer)
  }, [draft, value, onChange])
  return (
    <InputGroup>
      <InputGroupInput
        size="sm"
        value={draft}
        placeholder={copy.searchByName}
        aria-label={copy.searchByName}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
          if (draft) {
            event.preventDefault()
            setDraft('')
            onChange('')
          } else event.currentTarget.blur()
        }}
      />
      <InputGroupAddon>
        <Search aria-hidden="true" />
      </InputGroupAddon>
      {draft ? (
        <InputGroupAddon align="inline-end">
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={copy.clear}
            onClick={() => {
              setDraft('')
              onChange('')
            }}
          >
            <X />
          </Button>
        </InputGroupAddon>
      ) : null}
    </InputGroup>
  )
}

function ScopeOption({ option, trigger }: { option: ProjectScopeOption; trigger?: boolean }) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-1.5">
      <span
        className={cn('shrink-0', !option.detail && 'truncate', trigger && option.named && NAME_ONLY_WHEN_NARROW_SCOPE)}
      >
        {option.label}
      </span>
      {option.detail ? <span className="min-w-0 truncate text-muted-foreground">{option.detail}</span> : null}
      {!trigger && option.count !== null ? (
        <span className="ms-auto ps-3 text-muted-foreground text-xs tabular-nums">{option.count}</span>
      ) : null}
    </span>
  )
}

export function ProjectScope({
  list,
  state,
  onChange,
}: {
  list: AssetList | null
  state: ViewState
  onChange: (patch: Partial<ViewState>) => void
}) {
  const copy = useCopy(filtersCopy)

  const options = projectScopeOptions(list, state)
  const value = projectScopeValue(state)
  const selected = projectScopeSelected(options, value)
  return (
    <Select
      value={value}
      onValueChange={(next) => {
        const patch = projectScopeChange(String(next), state)
        if (patch) onChange(patch)
      }}
    >
      <SelectTrigger
        size="sm"
        className="@container/scope min-w-0 flex-1 basis-0 max-w-56 max-sm:max-w-none"
        aria-label={copy.byProject}
        title={selected.hint}
        data-project-scope={value === THIS_PROJECT ? 'this' : value === ALL_PROJECTS ? 'all' : 'one'}
      >
        <SelectValue>
          {value === ALL_PROJECTS ? (
            <>
              <span className="@max-[7em]/scope:hidden">{selected.label}</span>
              <span className="@min-[7em]/scope:hidden">{copy.projectLabel}</span>
            </>
          ) : (
            <ScopeOption option={selected} trigger />
          )}
        </SelectValue>
      </SelectTrigger>
      <SelectPopup alignItemWithTrigger={false} className="min-w-64">
        {options.head.map((option) => (
          <SelectItem key={option.value} value={option.value} title={option.hint}>
            <ScopeOption option={option} />
          </SelectItem>
        ))}
        {options.others.length ? (
          <>
            <SelectSeparator />
            <SelectGroup>
              <SelectGroupLabel>{copy.projectLabel}</SelectGroupLabel>
              {options.others.map((option) => (
                <SelectItem key={option.value} value={option.value} title={option.hint}>
                  <ScopeOption option={option} />
                </SelectItem>
              ))}
            </SelectGroup>
          </>
        ) : null}
      </SelectPopup>
    </Select>
  )
}
