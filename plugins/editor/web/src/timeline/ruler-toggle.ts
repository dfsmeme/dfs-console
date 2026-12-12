import { copyOf } from '@dfs/contracts'
import { rulerToggleCopy } from '../copy/timeline/ruler-toggle'
import { findSegment, finestSegmentAt, type RulerRow, type RulerSegment, type SegmentPlay } from './panels'
import { playLabel } from './ruler-menu-model'

export function rulerCount(rows: readonly RulerRow[]) {
  const panels = rows.find((row) => row.layer === 'panel')?.segments.filter((segment) => !segment.missing).length ?? 0
  const shots = rows.find((row) => row.layer === 'shot')?.segments.filter((segment) => !segment.missing).length ?? 0
  const loose = rows
    .filter((row) => row.layer !== 'motion')
    .flatMap((row) => row.segments)
    .filter((segment) => segment.missing).length
  if (!panels) return copyOf(rulerToggleCopy).loose(loose)
  const parts = [copyOf(rulerToggleCopy).panels(panels)]
  if (shots) parts.push(copyOf(rulerToggleCopy).shots(shots))
  if (loose) parts.push(copyOf(rulerToggleCopy).unmatched(loose))
  return parts.join(' · ')
}

export function playToggle(rows: readonly RulerRow[], play: SegmentPlay | null, frame: () => number) {
  const playing = play ? findSegment(rows, play.key) : null
  if (play && playing)
    return {
      label: playLabel(playing, play),
      pressed: true,
      title: `${play.loop ? copyOf(rulerToggleCopy).loop : copyOf(rulerToggleCopy).playOnly} ${playing.title}`,
      next: (): RulerSegment | null => null,
    }
  const shots = rows.some((row) => row.layer === 'shot')
  return {
    label: shots ? copyOf(rulerToggleCopy).loopShot : copyOf(rulerToggleCopy).loopPanel,
    pressed: false,
    title: shots ? copyOf(rulerToggleCopy).loopShot : copyOf(rulerToggleCopy).loopPanel,
    next: (): RulerSegment | null => finestSegmentAt(rows, frame()) ?? rows.at(-1)?.segments[0] ?? null,
  }
}
