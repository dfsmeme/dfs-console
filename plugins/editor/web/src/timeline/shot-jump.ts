import { copyOf, EDITOR_SHOT_PARAM, shotMarkerName, shotOfMarker } from '@dfs/contracts'
import { type FrameMarker, type FrameTimeline, shotMarkers } from '@/hyperframes/timeline-message'
import { shotJumpCopy } from '../copy/timeline/shot-jump'
import type { ObservedElement } from './observed'

export const SHOT_PARAM = EDITOR_SHOT_PARAM

export interface NamedStart {
  name: string
  from: number
}

export function shotStart(starts: readonly NamedStart[], id: string): number | null {
  let found: number | null = null
  for (const { name, from } of starts) if (name === id && (found === null || from < found)) found = from
  return found
}

export function sequenceStarts(observed: readonly ObservedElement[]): NamedStart[] {
  return observed.flatMap(({ element, spans }) =>
    element.kind === 'sequence' && element.name !== ''
      ? spans.map(({ from }) => ({ name: shotOfMarker(element.name) ?? element.name, from }))
      : [],
  )
}

export function compositionStarts(
  { fps, scenes, clips }: FrameTimeline,
  markers: readonly FrameMarker[] = [],
): NamedStart[] {
  const frameAt = (seconds: number) => Math.max(0, Math.round(seconds * fps))
  return [
    ...shotMarkers(markers).map(({ shot, time }) => ({ name: shot, from: frameAt(time) })),
    ...scenes.map(({ id, start }) => ({ name: id, from: frameAt(start) })),
    ...clips.flatMap(({ compositionId, start }) =>
      compositionId ? [{ name: compositionId, from: frameAt(start) }] : [],
    ),
  ]
}

export function shotMissText(id: string) {
  return {
    title: copyOf(shotJumpCopy).notFound(id),
    description: copyOf(shotJumpCopy).noMarker(shotMarkerName(id)),
  }
}
