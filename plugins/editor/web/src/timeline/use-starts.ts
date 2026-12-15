import { useMemo } from 'react'
import type { FrameFacts, FrameTimeline } from '@/hyperframes/timeline-message'
import type { ItemsSnapshot } from './items-source'
import { compositionStarts, type NamedStart, sequenceStarts } from './shot-jump'

export function useSequenceStarts({ elements }: ItemsSnapshot): readonly NamedStart[] {
  return useMemo(() => sequenceStarts(elements), [elements])
}

export function useCompositionStarts(timeline: FrameTimeline | null, facts: FrameFacts | null): readonly NamedStart[] {
  const markers = facts?.markers
  return useMemo(() => (timeline ? compositionStarts(timeline, markers) : []), [timeline, markers])
}
