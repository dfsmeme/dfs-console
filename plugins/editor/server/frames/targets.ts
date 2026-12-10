import { copyOf, listSeparator } from '@dfs/contracts'
import { targetsCopy } from '../copy/frames/targets.ts'
import { type CompositionInfo, DEFAULT_COMPOSITION, type FrameTarget } from './protocol.ts'

const SECONDS_EPSILON = 1e-6

export type Picked = { ok: true; id: string } | { ok: false; message: string }

export function pickComposition(available: readonly string[], requested: string | null): Picked {
  if (available.length === 0) return { ok: false, message: copyOf(targetsCopy).noCompositions }
  if (requested === null) {
    return { ok: true, id: available.includes(DEFAULT_COMPOSITION) ? DEFAULT_COMPOSITION : available[0] }
  }
  if (available.includes(requested)) return { ok: true, id: requested }
  return { ok: false, message: copyOf(targetsCopy).noComposition(requested, available.join(listSeparator())) }
}

export function describeTarget(target: FrameTarget) {
  return 'frame' in target ? copyOf(targetsCopy).frame(target.frame) : copyOf(targetsCopy).second(target.seconds)
}

export function frameOf(
  target: FrameTarget,
  composition: Pick<CompositionInfo, 'fps' | 'durationInFrames'>,
): { ok: true; frame: number } | { ok: false; frame: number | null; error: string } {
  const last = composition.durationInFrames - 1
  if ('frame' in target) {
    const { frame } = target
    if (!Number.isInteger(frame) || frame < 0) return { ok: false, frame: null, error: copyOf(targetsCopy).badFrame }
    if (frame > last) return { ok: false, frame, error: copyOf(targetsCopy).frameOut(frame, last) }
    return { ok: true, frame }
  }
  const { seconds } = target
  if (!Number.isFinite(seconds) || seconds < 0) return { ok: false, frame: null, error: copyOf(targetsCopy).badSeconds }
  const frame = Math.floor(seconds * composition.fps + SECONDS_EPSILON)
  if (frame > last) {
    const total = Number((composition.durationInFrames / composition.fps).toFixed(3))
    return { ok: false, frame, error: copyOf(targetsCopy).secondsOut(seconds, total, last) }
  }
  return { ok: true, frame }
}

export function stillScale(composition: Pick<CompositionInfo, 'width' | 'height'>, maxSide: number) {
  return Math.min(1, maxSide / Math.max(composition.width, composition.height))
}

export function stillSize(composition: Pick<CompositionInfo, 'width' | 'height'>, scale: number) {
  return { width: Math.round(composition.width * scale), height: Math.round(composition.height * scale) }
}
