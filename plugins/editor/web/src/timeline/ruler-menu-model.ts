import { copyOf, SHOT_MARKER_PREFIX } from '@dfs/contracts'
import { rulerMenuCopy } from '../copy/timeline/ruler-menu-model'
import { canLoop, MIN_LOOP_FRAMES } from './loop'
import type { RulerSegment, SegmentPlay } from './panels'

export type RulerMenuAction = 'seek' | 'play' | 'loop' | 'open' | 'climb' | 'note'

export interface RulerMenuEntry {
  action: RulerMenuAction
  label: string
  disabled: string | null
}

export const OPEN_STANDALONE = (): string => copyOf(rulerMenuCopy).jumpNeedConsole
export const CLIMB_STANDALONE = (): string => copyOf(rulerMenuCopy).climbNeedConsole

function noun(segment: RulerSegment) {
  if (segment.missing) return copyOf(rulerMenuCopy).thisSegment
  if (segment.layer === 'motion') return copyOf(rulerMenuCopy).thisMotion
  return segment.layer === 'shot' ? copyOf(rulerMenuCopy).thisShot : copyOf(rulerMenuCopy).thisPanel
}

export function openBlocker(segment: RulerSegment, embedded: boolean) {
  if (!segment.open) return copyOf(rulerMenuCopy).notInBoard(segment.label, SHOT_MARKER_PREFIX)
  return embedded ? null : OPEN_STANDALONE()
}

export function climbBlocker(segment: RulerSegment, embedded: boolean) {
  if (!segment.open) return copyOf(rulerMenuCopy).wholeOnly(segment.label)
  return embedded ? null : CLIMB_STANDALONE()
}

export function rulerMenuModel(
  segment: RulerSegment,
  facts: { play: SegmentPlay | null; embedded: boolean },
): RulerMenuEntry[] {
  const mine = facts.play?.key === segment.key ? facts.play : null
  const tooShort = canLoop(segment) ? null : copyOf(rulerMenuCopy).tooShort(noun(segment), MIN_LOOP_FRAMES)
  return [
    { action: 'seek', label: copyOf(rulerMenuCopy).jumpStart, disabled: null },
    {
      action: 'play',
      label: mine && !mine.loop ? copyOf(rulerMenuCopy).stopPlay : copyOf(rulerMenuCopy).playOnly(noun(segment)),
      disabled: mine && !mine.loop ? null : tooShort,
    },
    {
      action: 'loop',
      label: mine?.loop ? copyOf(rulerMenuCopy).stopLoop : copyOf(rulerMenuCopy).loopIt(noun(segment)),
      disabled: mine?.loop ? null : tooShort,
    },
    {
      action: 'open',
      label: segment.layer === 'panel' ? copyOf(rulerMenuCopy).viewInBoard : copyOf(rulerMenuCopy).viewInShotList,
      disabled: openBlocker(segment, facts.embedded),
    },
    segment.layer === 'motion'
      ? { action: 'note', label: copyOf(rulerMenuCopy).addNote, disabled: null }
      : { action: 'climb', label: copyOf(rulerMenuCopy).climb, disabled: climbBlocker(segment, facts.embedded) },
  ]
}

export function playLabel(segment: RulerSegment, play: SegmentPlay) {
  return `${play.loop ? copyOf(rulerMenuCopy).loop : copyOf(rulerMenuCopy).playOnlyShort} ${segment.label}`
}
