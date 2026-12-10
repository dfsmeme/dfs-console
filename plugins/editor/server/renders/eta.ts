import type { RenderStage, RenderStageTimes } from '../../shared/renders.ts'
import type { RunnerProgress } from './job.ts'

const AFTER_VIDEO: RenderStage[] = ['audio', 'finish']
const MIN_VIDEO_SAMPLE_MS = 3000

export function percentOf(progress: Pick<RunnerProgress, 'frames' | 'total' | 'stage'>) {
  if (progress.total === null || progress.total <= 0 || progress.frames === null) return null
  if (progress.stage === null || progress.stage === 'prepare') return null
  return Math.min(100, Math.floor((progress.frames / progress.total) * 100))
}

export function etaOf(
  progress: RunnerProgress,
  now: number,
  previous: RenderStageTimes | null,
  elapsed: number,
): number | null {
  const after = previous ? AFTER_VIDEO.reduce((sum, stage) => sum + (previous[stage] ?? 0), 0) : null
  if (
    progress.stage === 'video' &&
    progress.videoStartedAt !== null &&
    progress.total !== null &&
    progress.frames !== null
  ) {
    const spent = now - progress.videoStartedAt
    const done = progress.frames - progress.videoStartFrames
    if (spent < MIN_VIDEO_SAMPLE_MS || done <= 0) return null
    const video = ((progress.total - progress.frames) / done) * spent
    return Math.round(video + (after ?? 0))
  }
  if (!previous) return null
  if (progress.stage === 'audio' || progress.stage === 'finish') {
    const left = AFTER_VIDEO.slice(AFTER_VIDEO.indexOf(progress.stage)).reduce(
      (sum, stage) => sum + (previous[stage] ?? 0),
      0,
    )
    const inStage = progress.stageStartedAt === null ? 0 : now - progress.stageStartedAt
    return Math.max(0, left - inStage)
  }
  const total = Object.values(previous).reduce((sum: number, ms) => sum + (ms ?? 0), 0)
  return Math.max(0, total - elapsed)
}
