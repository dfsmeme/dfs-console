import type { RenderFailureCode, RenderSettings, RenderStage, RenderStageTimes } from '../../shared/renders.ts'
import type { Encoding } from '../web/film.ts'

export type EngineJob =
  | {
      engine: 'remotion'
      remotion: { entryFile: string; publicDir: string; webpackCacheDir: string }
    }
  | { engine: 'web'; web: { fps: number | null; shortSide: number | null; encoding: Encoding } }
  | { engine: 'hyperframes'; hyperframes: { command: string[]; args: string[] } }

export type RunnerJob = EngineJob & {
  projectId: string | null
  repoDir: string
  engineDir: string
  composition: string
  settings: RenderSettings
  out: string
  part: string
  engineOutput: string
  workDir: string
  progressFile: string
  notes: string[]
}

export interface RunnerFailure {
  stage: RenderStage | null
  code: RenderFailureCode
  reason: string
}

export interface RunnerProgress {
  outputVersion?: string
  stage: RenderStage | null
  stageStartedAt: number | null
  frames: number | null
  total: number | null
  videoStartedAt: number | null
  videoStartFrames: number
  stages: RenderStageTimes
  failure: RunnerFailure | null
}

export function emptyProgress(): RunnerProgress {
  return {
    stage: null,
    stageStartedAt: null,
    frames: null,
    total: null,
    videoStartedAt: null,
    videoStartFrames: 0,
    stages: {},
    failure: null,
  }
}

export interface ProgressUpdate {
  stage: RenderStage
  frames?: number | null
  total?: number | null
}

export function closeStage(progress: RunnerProgress, now: number): RenderStageTimes {
  if (!progress.stage || progress.stageStartedAt === null) return progress.stages
  const spent = Math.max(0, now - progress.stageStartedAt)
  return { ...progress.stages, [progress.stage]: (progress.stages[progress.stage] ?? 0) + spent }
}

export function advance(progress: RunnerProgress, update: ProgressUpdate, now: number): RunnerProgress {
  const same = update.stage === progress.stage
  const next: RunnerProgress = same
    ? { ...progress }
    : { ...progress, stages: closeStage(progress, now), stage: update.stage, stageStartedAt: now }
  if (update.stage === 'video') {
    if (!same) {
      next.videoStartedAt = now
      next.videoStartFrames = update.frames ?? 0
    }
    if (update.total !== undefined && update.total !== null) next.total = update.total
    if (update.frames !== undefined && update.frames !== null)
      next.frames = Math.max(update.frames, same ? (progress.frames ?? 0) : 0)
  } else if (!same && progress.stage === 'video') {
    next.frames = progress.total
  }
  return next
}

export function finishProgress(progress: RunnerProgress, now: number): RunnerProgress {
  return { ...progress, stages: closeStage(progress, now), stage: null, stageStartedAt: null }
}

export function readProgressText(text: string | null): RunnerProgress | null {
  if (!text) return null
  try {
    const parsed = JSON.parse(text) as RunnerProgress
    return typeof parsed === 'object' && parsed !== null && 'stages' in parsed ? parsed : null
  } catch {
    return null
  }
}
