import { UNTIMED_SHOT_SECONDS } from './animatic.ts'
import type { ShotView } from './api.ts'

export interface TimedShot<S> {
  shot: S
  at: number
  seconds: number
  estimated: boolean
  start: number
  end: number
  roughStart: boolean
}

type Voiced = Pick<ShotView, 'voiceSeconds' | 'seconds' | 'lines' | 'estimated'>

function shownSeconds(shot: Voiced) {
  const seconds = shot.lines.length ? shot.voiceSeconds : shot.seconds
  return seconds && seconds > 0
    ? { seconds, estimated: shot.estimated }
    : { seconds: UNTIMED_SHOT_SECONDS, estimated: true }
}

export function shotTimeline<S extends Voiced>(list: readonly S[]) {
  let clock = 0
  let roughStart = false
  const shots: TimedShot<S>[] = list.map((shot, at) => {
    const { seconds, estimated } = shownSeconds(shot)
    const entry = { shot, at, seconds, estimated, start: clock, end: clock + seconds, roughStart }
    clock += seconds
    roughStart ||= estimated
    return entry
  })
  return { shots, total: clock, rough: roughStart }
}

export interface PanelSpan {
  panel: string
  start: number
  end: number
}

export function panelSpans(
  entry: Pick<TimedShot<Pick<ShotView, 'panels' | 'panelSeconds'>>, 'shot' | 'seconds' | 'start' | 'end'>,
): PanelSpan[] {
  const { panels, panelSeconds } = entry.shot
  const weight = panelSeconds.reduce((sum, seconds) => sum + seconds, 0)
  let clock = entry.start
  return panels.map((panel, index) => {
    const share = weight > 0 ? (panelSeconds[index] ?? 0) / weight : 1 / panels.length
    const start = clock
    clock = index === panels.length - 1 ? entry.end : clock + entry.seconds * share
    return { panel, start, end: clock }
  })
}
