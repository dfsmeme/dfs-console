import type { AssetId, Engine, RenderBy, RenderResult, RenderRevision } from '@dfs/contracts'
import { bothOf, type LocalizedText, localized } from '@dfs/contracts'
import { rendersCopy } from './copy/renders.ts'

export const RENDERS_PATH = 'renders'
export const RENDER_OUT_PATH = 'render-out'
export const RENDER_WINDOW = 'renders'
export const RENDER_ROUND_PARAM = 'round'
export const RENDER_LOG_TAIL = 40
export const RENDER_OUT_DIR = 'out'

export const RENDER_STAGES = ['prepare', 'video', 'audio', 'finish'] as const

export type RenderStage = (typeof RENDER_STAGES)[number]

export const RENDER_STAGE_LABELS: Record<RenderStage, LocalizedText> = {
  prepare: bothOf(rendersCopy, 'prepare'),
  video: bothOf(rendersCopy, 'frames'),
  audio: bothOf(rendersCopy, 'audio'),
  finish: bothOf(rendersCopy, 'finish'),
}

const RETIRED_STAGE_LABELS: Record<string, LocalizedText> = {
  bundle: bothOf(rendersCopy, 'bundle'),
  prerender: bothOf(rendersCopy, 'prerender'),
  mux: bothOf(rendersCopy, 'compose'),
}

export function stageLabel(stage: string) {
  const label = RENDER_STAGE_LABELS[stage as RenderStage] ?? RETIRED_STAGE_LABELS[stage]
  return label ? localized(label) : stage
}

export const RENDER_RESOLUTIONS = [720, 1080, 1440, 2160] as const
export const RENDER_FPS = [24, 25, 30, 50, 60] as const
export const RENDER_QUALITIES = ['draft', 'standard', 'high'] as const

export type RenderQuality = (typeof RENDER_QUALITIES)[number]

export const RENDER_QUALITY_LABELS: Record<RenderQuality, LocalizedText> = {
  draft: bothOf(rendersCopy, 'draft'),
  standard: bothOf(rendersCopy, 'standard'),
  high: bothOf(rendersCopy, 'high'),
}

export const LOUDNESS_MIN = -40
export const LOUDNESS_MAX = -5
export const LOUDNESS_SUGGESTED = -14

export interface RenderSettings {
  resolution: number | null
  fps: number | null
  quality: RenderQuality | null
  loudness: number | null
}

export const ENGINE_DEFAULTS: RenderSettings = { resolution: null, fps: null, quality: null, loudness: null }

export interface RenderTarget {
  engine: Engine
  dir: string
}

export interface RenderTargetInfo extends RenderTarget {
  outDir: string
  canChangeFps: boolean
  runner: string | null
  network: string | null
  problem: string | null
}

export type RenderStageTimes = Partial<Record<string, number>>

export type RenderFailureCode =
  | 'dependencies'
  | 'command'
  | 'composition'
  | 'settings'
  | 'engine'
  | 'loudness'
  | 'exit'
  | 'lost'
  | 'disk'
  | 'start'

export interface RenderFailureInfo {
  stage: string | null
  code: RenderFailureCode | string
  reason: string
  exitCode: number | null
}

export interface RenderMedia {
  duration: number | null
  width: number | null
  height: number | null
  fps: number | null
  size: number
  lufs: number | null
  truePeak: number | null
}

export type RenderStoreState = 'pending' | 'storing' | 'stored' | 'failed' | 'unavailable'

export interface RenderStore {
  state: RenderStoreState
  assetId: AssetId | null
  error: string | null
  at: number | null
}

export interface RenderRecord {
  id: string
  round: number
  attempt: number
  name: string
  engine: Engine | null
  dir: string | null
  composition: string
  settings: RenderSettings | null
  note: string
  by: RenderBy
  startedAt: number
  finishedAt: number
  result: RenderResult
  revision: RenderRevision
  out: string
  outExists: boolean
  failure: RenderFailureInfo | null
  logTail: string[]
  hasLog: boolean
  stages: RenderStageTimes
  media: RenderMedia | null
  store: RenderStore
}

export type RenderJobPhase = 'rendering' | 'canceling' | 'finishing'

export interface RenderJob {
  id: string
  round: number
  name: string
  engine: Engine
  dir: string
  composition: string
  settings: RenderSettings
  note: string
  by: RenderBy
  startedAt: number
  out: string
  phase: RenderJobPhase
  stage: RenderStage | null
  stageStartedAt: number | null
  frames: number | null
  total: number | null
  percent: number | null
  etaMs: number | null
  logTail: string[]
  revision: RenderRevision
}

export interface RendersState {
  active: RenderJob | null
  records: RenderRecord[]
  nextRound: number
  defaultName: string
  projectName: string
  targets: RenderTargetInfo[]
  settings: RenderSettings
  library: boolean
  lastDone: { engine: Engine | null; dir: string | null; changed: boolean | null } | null
  remote?: { machine: string; problem: string | null }
}

export function currentRender(record: Pick<RenderRecord, 'engine' | 'dir'>, target: RenderTarget | undefined) {
  return !!target && target.engine === record.engine && target.dir === record.dir
}

export function latestRender(state: RendersState) {
  return state.records.find((record) => currentRender(record, state.targets[0]))
}

export interface StartRenderRequest extends RenderTarget {
  composition: string
  name: string
  note: string
  settings: RenderSettings
}

export type StartRenderResponse = { ok: true; job: RenderJob } | { ok: false; error: string }

export type RenderActionResponse = { ok: true } | { ok: false; error: string }

export interface RenderComposition {
  id: string
  width: number
  height: number
  fps: number
  durationInFrames: number
}

export type RenderCompositionsResponse =
  | { ok: true; compositions: RenderComposition[] }
  | { ok: false; error: string; compositions: RenderComposition[] }
