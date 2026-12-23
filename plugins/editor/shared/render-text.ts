import {
  bothOf,
  COMPOSE_TEXT_LIMIT,
  copyOf,
  ENGINE_NAMES,
  type Engine,
  engineDirLabel,
  type LocalizedText,
  localized,
  RENDER_BY_LABELS,
  type RenderResult,
  semicolon,
} from '@dfs/contracts'
import { renderTextAgentText } from './agent-text/render-text.ts'
import { renderTextCopy } from './copy/render-text.ts'
import { resolutionLabel } from './render-settings.ts'
import {
  RENDER_QUALITY_LABELS,
  RENDER_STAGE_LABELS,
  type RenderJob,
  type RenderMedia,
  type RenderRecord,
  type RenderSettings,
  stageLabel,
} from './renders.ts'

export const HANDOFF_LOG_LINES = 40

export function durationText(ms: number) {
  const seconds = Math.max(0, Math.round(ms / 1000))
  if (seconds < 60) return copyOf(renderTextCopy).seconds(seconds)
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60)
    return seconds % 60 ? copyOf(renderTextCopy).minSec(minutes, seconds % 60) : copyOf(renderTextCopy).min(minutes)
  const hours = Math.floor(minutes / 60)
  return minutes % 60 ? copyOf(renderTextCopy).hourMin(hours, minutes % 60) : copyOf(renderTextCopy).hour(hours)
}

export function etaText(ms: number | null) {
  if (ms === null) return null
  if (ms < 60_000) return copyOf(renderTextCopy).underMinute
  return copyOf(renderTextCopy).about(durationText(Math.ceil(ms / 60_000) * 60_000))
}

export function framesText(frames: number, total: number) {
  return copyOf(renderTextCopy).frames(frames.toLocaleString('en-US'), total.toLocaleString('en-US'))
}

export function jobStageText(job: Pick<RenderJob, 'stage' | 'percent' | 'phase'>) {
  if (job.phase === 'canceling') return copyOf(renderTextCopy).stopping
  if (job.phase === 'finishing') return copyOf(renderTextCopy).finishing
  if (!job.stage) return copyOf(renderTextCopy).starting
  const label = localized(RENDER_STAGE_LABELS[job.stage])
  if (job.stage === 'video' && job.percent !== null) return `${label} ${job.percent}%`
  return label
}

export function buttonText(job: RenderJob) {
  if (job.phase === 'canceling') return copyOf(renderTextCopy).stopping
  if (job.stage === 'video' && job.percent !== null) return copyOf(renderTextCopy).percent(job.percent)
  return job.stage
    ? copyOf(renderTextCopy).stage(localized(RENDER_STAGE_LABELS[job.stage]))
    : copyOf(renderTextCopy).rendering
}

export const RESULT_LABELS: Record<RenderResult, LocalizedText> = {
  done: bothOf(renderTextCopy, 'done'),
  failed: bothOf(renderTextCopy, 'failed'),
  canceled: bothOf(renderTextCopy, 'stopped'),
}

export function mediaText(media: RenderMedia | null) {
  if (!media) return null
  const parts: string[] = []
  if (media.duration !== null) parts.push(durationText(media.duration * 1000))
  if (media.width && media.height) parts.push(`${media.width}×${media.height}`)
  parts.push(sizeText(media.size))
  if (media.lufs !== null) parts.push(`${media.lufs.toFixed(1)} LUFS`)
  return parts.join(' · ')
}

export function sizeText(bytes: number) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

export function recordTitle(record: Pick<RenderRecord, 'result' | 'round' | 'attempt'>) {
  return record.result === 'done'
    ? copyOf(renderTextCopy).round(record.round)
    : copyOf(renderTextCopy).attempt(record.attempt)
}

export function recordTarget(record: Pick<RenderRecord, 'result' | 'round' | 'attempt' | 'name'>) {
  return record.result === 'done'
    ? `${recordTitle(record)} ${record.name}`
    : copyOf(renderTextCopy).roundTitle(recordTitle(record), record.round, record.name)
}

export function failureTitle(record: Pick<RenderRecord, 'round' | 'name' | 'failure'>) {
  const stage = record.failure?.stage ? ` · ${stageLabel(record.failure.stage)}` : ''
  return copyOf(renderTextCopy).failedTitle(record.name, stage)
}

export function failureText(
  record: Pick<
    RenderRecord,
    | 'round'
    | 'attempt'
    | 'result'
    | 'name'
    | 'composition'
    | 'engine'
    | 'dir'
    | 'settings'
    | 'note'
    | 'failure'
    | 'logTail'
    | 'out'
    | 'startedAt'
    | 'finishedAt'
    | 'by'
  >,
  logLines: readonly string[] = record.logTail,
) {
  const stage = record.failure?.stage ? stageLabel(record.failure.stage) : copyOf(renderTextAgentText).unknownStage
  const head = [
    copyOf(renderTextAgentText).failedHead(
      recordTarget(record),
      whereText(record),
      copyOf(RENDER_BY_LABELS)[record.by],
    ),
    ...(record.engine && record.settings
      ? [copyOf(renderTextAgentText).settingsLine(settingsText(record.engine, record.settings))]
      : []),
    copyOf(renderTextAgentText).stoppedAt(stage),
    copyOf(renderTextAgentText).reason(record.failure?.reason ?? copyOf(renderTextAgentText).unknownReason),
    copyOf(renderTextAgentText).took(durationText(record.finishedAt - record.startedAt), record.out),
    ...(record.note ? [copyOf(renderTextAgentText).changed(record.note)] : []),
    '',
    copyOf(renderTextAgentText).ask,
    '',
    copyOf(renderTextAgentText).logTail(Math.min(logLines.length, HANDOFF_LOG_LINES)),
  ]
  const lines = logLines.slice(-HANDOFF_LOG_LINES)
  let text = [...head, ...lines].join('\n')
  while (text.length > COMPOSE_TEXT_LIMIT && lines.length > 1) {
    lines.shift()
    text = [...head, ...lines].join('\n')
  }
  return text.slice(0, COMPOSE_TEXT_LIMIT)
}

export function recordLine(record: RenderRecord) {
  const by = copyOf(RENDER_BY_LABELS)[record.by]
  const base = copyOf(renderTextAgentText).line(
    recordTarget(record),
    localized(RESULT_LABELS[record.result]),
    by,
    whereText(record),
    durationText(record.finishedAt - record.startedAt),
  )
  return record.note ? copyOf(renderTextAgentText).lineNote(base, record.note) : base
}

export function whereText(record: { engine: Engine | null; dir: string | null; composition: string }) {
  if (!record.engine || record.dir === null) return copyOf(renderTextCopy).composition(record.composition)
  return copyOf(renderTextCopy).dirComposition(
    engineDirLabel(record.dir),
    ENGINE_NAMES[record.engine],
    record.composition,
  )
}

export function resolutionText(settings: Pick<RenderSettings, 'resolution'>) {
  return settings.resolution === null
    ? copyOf(renderTextCopy).original
    : copyOf(renderTextCopy).shortSide(resolutionLabel(settings.resolution))
}

export function fpsText(engine: Engine, settings: Pick<RenderSettings, 'fps'>) {
  return engine === 'remotion' || settings.fps === null ? copyOf(renderTextCopy).compositionFps : `${settings.fps} fps`
}

export const ENGINE_QUALITY_DEFAULTS: Record<Engine, string> = {
  web: 'CRF 18',
  remotion: 'CRF 18',
  hyperframes: 'CRF 16',
}

export function qualityText(engine: Engine, settings: Pick<RenderSettings, 'quality'>) {
  if (settings.quality === null) return ENGINE_QUALITY_DEFAULTS[engine]
  return localized(RENDER_QUALITY_LABELS[settings.quality])
}

export function loudnessText(settings: Pick<RenderSettings, 'loudness'>) {
  return settings.loudness === null ? copyOf(renderTextCopy).off : copyOf(renderTextCopy).loudness(settings.loudness)
}

export function settingsText(engine: Engine, settings: RenderSettings) {
  return [
    copyOf(renderTextCopy).resolution(resolutionText(settings)),
    copyOf(renderTextCopy).fps(fpsText(engine, settings)),
    copyOf(renderTextCopy).quality(qualityText(engine, settings)),
    copyOf(renderTextCopy).loudnessOf(loudnessText(settings)),
  ].join(semicolon())
}
