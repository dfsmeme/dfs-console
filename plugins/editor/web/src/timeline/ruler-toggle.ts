import { copyOf } from '@dfs/contracts'
import { rulerToggleCopy } from '../copy/timeline/ruler-toggle'
import { findSegment, finestSegmentAt, type RulerRow, type RulerSegment, type SegmentPlay } from './panels'
import { playLabel } from './ruler-menu-model'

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
