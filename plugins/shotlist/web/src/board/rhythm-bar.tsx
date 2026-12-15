import { listSeparator } from '@dfs/contracts'
import { timeRange } from '@dfs/ui/lib/board-time'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { ChevronRight } from 'lucide-react'
import { type KeyboardEvent, useEffect, useMemo, useRef } from 'react'
import type { ShotListState, ShotView } from '../../../shared/api'
import type { TimedShot } from '../../../shared/timeline'
import { rhythmCopy } from '../copy/board/rhythm'
import { type Joint, jointsOf, nextOf, rhythmOf, sameMaterial, seatsOf } from './rhythm'
import { ESTIMATED, panelCode, secondsOf, shotCode, shotName } from './shot-names'

const STEPS: Partial<Record<string, number>> = { ArrowLeft: -1, ArrowRight: 1 }

export function RhythmBar({
  state,
  shots,
  total,
  current,
  onLocate,
}: {
  state: ShotListState
  shots: readonly TimedShot<ShotView>[]
  total: number
  current: TimedShot<ShotView>
  onLocate: (id: string) => void
}) {
  const copy = useCopy(rhythmCopy)
  const bars = useRef<HTMLDivElement>(null)
  const stepping = useRef(false)
  const { shot } = current
  const same = useMemo(() => sameMaterial(state.shots, shot).map(({ id }) => id), [state.shots, shot])
  const rhythm = useMemo(() => rhythmOf(shots, total, current, new Set(same)), [shots, total, current, same])

  useEffect(() => {
    const row = bars.current
    if (!row) return
    if (stepping.current || row.contains(document.activeElement))
      row.querySelector<HTMLElement>(`[data-shot="${CSS.escape(shot.id)}"]`)?.focus()
    stepping.current = false
  }, [shot.id])

  const onKeyDown = (event: KeyboardEvent) => {
    const step = STEPS[event.key]
    if (!step || event.altKey || event.ctrlKey || event.metaKey) return
    event.preventDefault()
    const target = shots[current.at + step]
    if (!target) return
    stepping.current = true
    onLocate(target.shot.id)
  }

  const jointText = (joint: Joint) =>
    joint.kind === 'linked' ? copy.linked(joint.names.join(listSeparator())) : copy[joint.kind]
  const numbers = new Map(state.panels.map((panel) => [panel.id, panel.number]))
  const seats = seatsOf(state.shots, shot).map((seat) =>
    copy.seat(panelCode((numbers.get(seat.panel) ?? 1) - 1), seat.at, seat.total),
  )
  const nextSame = nextOf(same, shot.id)
  return (
    <div className="shrink-0 px-3 pt-2 pb-1 @min-[700px]:px-6" data-testid="rhythm">
      <div className="flex min-h-7 flex-wrap items-center gap-x-3 text-muted-foreground text-xs tabular-nums">
        <span className="flex min-w-0 max-w-full gap-2">
          <span className="font-medium text-foreground">{shotCode(current.at)}</span>
          {seats.length ? <span data-testid="rhythm-seat">{seats.join(listSeparator())}</span> : null}
          <span className="min-w-0 truncate" data-testid="rhythm-joint">
            {jointsOf(state, current.at).map(jointText).join(' · ')}
          </span>
        </span>
        <span className="ms-auto flex shrink-0 items-center gap-2">
          <span data-testid="rhythm-window">
            {[
              timeRange(rhythm.from, rhythm.to, rhythm.rough ? ESTIMATED : ''),
              copy.count(rhythm.cells.length),
              copy.average(rhythm.average, rhythm.estimated ? ESTIMATED : ''),
            ].join(' · ')}
          </span>
          {nextSame ? (
            <button
              type="button"
              className="flex cursor-pointer items-center gap-0.5 rounded-md bg-muted px-2 py-0.5 outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              title={copy.nextSame}
              aria-label={`${copy.same(same.length)} · ${copy.nextSame}`}
              onClick={() => onLocate(nextSame)}
              data-testid="rhythm-same"
            >
              {copy.same(same.length)}
              <ChevronRight className="size-3" aria-hidden="true" />
            </button>
          ) : null}
        </span>
      </div>
      <div
        ref={bars}
        role="toolbar"
        aria-label={copy.label}
        className="flex h-8 items-stretch gap-0.5 py-0.5"
        onKeyDown={onKeyDown}
        data-testid="rhythm-bars"
      >
        {rhythm.cells.map(({ entry, opens, cuts, same: alike }, index) => {
          const active = entry.shot.id === shot.id
          const label = [
            shotCode(entry.at),
            shotName(state, entry.shot),
            copy.seconds(secondsOf(entry), entry.estimated ? ESTIMATED : ''),
          ]
            .filter(Boolean)
            .join(' · ')
          return (
            <button
              key={entry.shot.id}
              type="button"
              tabIndex={active ? 0 : -1}
              className={cn(
                'relative min-w-1 cursor-pointer rounded-[3px] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background',
                active
                  ? 'bg-foreground'
                  : alike
                    ? 'bg-info/32 hover:bg-info/48'
                    : 'bg-foreground/12 hover:bg-foreground/24',
                opens && index > 0 && 'ms-2',
              )}
              style={{ flex: `${entry.seconds} 1 0` }}
              title={label}
              aria-label={label}
              aria-current={active || undefined}
              onClick={() => onLocate(entry.shot.id)}
              data-testid="rhythm-shot"
              data-shot={entry.shot.id}
              data-same={alike || undefined}
              data-opens={opens || undefined}
            >
              {cuts.map((cut) => (
                <span
                  key={cut}
                  className="pointer-events-none absolute inset-y-0 w-0.5 bg-background"
                  style={{ insetInlineStart: `${cut * 100}%` }}
                  data-testid="rhythm-cut"
                />
              ))}
            </button>
          )
        })}
      </div>
    </div>
  )
}
