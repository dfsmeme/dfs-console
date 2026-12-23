import { mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import type { Engine } from '@dfs/contracts'
import { agentCopy } from '@dfs/plugin-server/agent-language'
import type { EditorBoard } from '../../shared/panels.ts'
import { checksText } from '../agent-text/checks.ts'
import {
  blocksWithin,
  brightnessItem,
  cutsItem,
  filmLoudnessItem,
  type Item,
  layoutItem,
  motionItem,
  type PlacedCut,
  peakBlocksWithin,
  shotLoudnessItem,
  voiceItem,
} from './analyze.ts'
import {
  alignCut,
  buildStem,
  findPauses,
  hasAudio,
  loudnessBlocks,
  type Pause,
  pickVoice,
  type VoicePick,
} from './audio.ts'
import { isVertical } from './layout.ts'
import { analysisSize, FrameAnalyzer, flashes, grayFrames } from './pixels.ts'
import { type CheckReport, type GroupReport, renderReport } from './report.ts'
import { CheckFailure, type CheckSession, failureText } from './session.ts'
import {
  type Chunk,
  captureRanges,
  cutPoints,
  groupAt,
  mergeSpans,
  pickScope,
  planChunks,
  type ShotGroup,
  type Span,
  shotGroups,
} from './shots.ts'
import type { Thresholds } from './thresholds.ts'
import type { CheckKind, ChunkCapture, Discovery, FrameStat, LayoutSample, LoudnessBlock } from './types.ts'
import { CHECK_KINDS } from './types.ts'

const say = () => agentCopy(checksText)

export const CHECK_LIMIT_MS = 10 * 60 * 1000
export const ANALYSIS_LIMIT_MS = 2 * 60 * 1000
const DISCOVER_LIMIT_MS = 3 * 60 * 1000
const CUT_CONTEXT_SECONDS = 1
const CHUNK_SECONDS: Record<Engine, number> = { web: 10, remotion: 10, hyperframes: 30 }

export interface CheckRequest {
  engine: Engine
  shots: string[] | null
  kinds: CheckKind[]
  thresholds: Thresholds
  voice: string[] | null
}

export interface PanelsResult {
  board: EditorBoard | null
  note: string | null
}

export interface RunContext {
  session: CheckSession
  panels: () => Promise<PanelsResult>
  workDir: string
  signal: AbortSignal
  limitMs?: number
  analysisLimitMs?: number
  now?: () => number
  onProgress: (text: string) => void
}

export interface CheckedGroup {
  kind: ShotGroup['kind']
  short: string
  title: string
  from: number
  to: number
}

export type RunOutcome =
  | { ok: true; text: string; failed: number; groups?: CheckedGroup[]; duration?: number }
  | { ok: false; error: string }

interface Captured {
  chunks: ChunkCapture[]
  timedOut: boolean
  stopped: string | null
}

function covered(spans: readonly Span[], group: Pick<ShotGroup, 'from' | 'to'>) {
  let total = 0
  for (const span of spans) total += Math.max(0, Math.min(span.to, group.to) - Math.max(span.from, group.from))
  return total
}

function contiguousRuns(chunks: readonly ChunkCapture[]) {
  const runs: ChunkCapture[][] = []
  for (const chunk of chunks) {
    const run = runs.at(-1)
    const last = run?.at(-1)
    if (run && last && Math.abs(last.to - chunk.from) < 1e-6) run.push(chunk)
    else runs.push([chunk])
  }
  return runs
}

function limited(signal: AbortSignal, ms: number) {
  return AbortSignal.any([signal, AbortSignal.timeout(ms)])
}

async function capture(
  chunks: readonly Chunk[],
  request: CheckRequest,
  context: RunContext,
  deadline: number,
): Promise<Captured> {
  const now = context.now ?? Date.now
  const needs = {
    video: request.kinds.includes('brightness') || request.kinds.includes('motion'),
    audio: request.kinds.includes('loudness') || request.kinds.includes('voice') || request.kinds.includes('cuts'),
    layout: request.kinds.includes('layout'),
  }
  const done: ChunkCapture[] = []
  for (const [index, chunk] of chunks.entries()) {
    if (context.signal.aborted) return { chunks: done, timedOut: false, stopped: say().k177 }
    const left = deadline - now()
    if (left <= 0) return { chunks: done, timedOut: true, stopped: null }
    context.onProgress(say().k176(index + 1, chunks.length, chunk.from.toFixed(2), chunk.to.toFixed(2)))
    try {
      done.push(
        await context.session.capture({
          chunk,
          index,
          needs,
          dir: context.workDir,
          signal: context.signal,
          timeoutMs: left,
        }),
      )
    } catch (error) {
      if (now() >= deadline - 1000) return { chunks: done, timedOut: true, stopped: null }
      throw error
    }
  }
  return { chunks: done, timedOut: false, stopped: null }
}

async function frameStats(chunks: readonly ChunkCapture[], discovery: Discovery, signal: AbortSignal) {
  const size = analysisSize(discovery.width, discovery.height)
  const analyzer = new FrameAnalyzer(size)
  const stats: FrameStat[] = []
  let previousEnd: number | null = null
  for (const chunk of chunks) {
    if (!chunk.video) continue
    if (previousEnd === null || Math.abs(previousEnd - chunk.from) > 1e-6) analyzer.reset()
    const read = await grayFrames(
      chunk.video,
      size,
      (pixels, index) => {
        const t = chunk.from + index / discovery.fps
        if (t < chunk.to - 1e-6) stats.push(analyzer.push(pixels, t))
      },
      signal,
    )
    if (!read.ok) throw new CheckFailure(read.error)
    previousEnd = chunk.to
  }
  return stats
}

interface AudioData {
  mix: LoudnessBlock[]
  voice: LoudnessBlock[] | null
  background: LoudnessBlock[] | null
  pauses: Pause[]
  pick: VoicePick
  notes: string[]
}

async function audioData(
  chunks: readonly ChunkCapture[],
  request: CheckRequest,
  context: RunContext,
  signal: AbortSignal,
): Promise<AudioData> {
  const mix: LoudnessBlock[] = []
  const runs = contiguousRuns(chunks.filter((chunk) => chunk.audio))
  for (const run of runs) {
    const files: string[] = []
    for (const chunk of run) if (chunk.audio && (await hasAudio(chunk.audio, signal))) files.push(chunk.audio)
    if (files.length !== run.length) continue
    const measured = await loudnessBlocks(files, run[0]?.from ?? 0, signal)
    if (!measured.ok) throw new CheckFailure(measured.error)
    mix.push(...measured.blocks)
  }
  const listed = await context.session.clips()
  const pick = pickVoice(listed.clips, request.voice)
  const result: AudioData = { mix, voice: null, background: null, pauses: [], pick, notes: listed.notes }
  if (!request.kinds.includes('voice') && !request.kinds.includes('cuts')) return result
  const voice: LoudnessBlock[] = []
  const background: LoudnessBlock[] = []
  const thresholds = request.thresholds
  for (const [index, run] of runs.entries()) {
    const from = run[0]?.from ?? 0
    const to = run.at(-1)?.to ?? from
    if (pick.ok) {
      const stem = await buildStem(pick.voice, from, to, path.join(context.workDir, `voice-${index}.wav`), signal)
      if (!stem.ok) throw new CheckFailure(stem.error)
      if (stem.file) {
        const measured = await loudnessBlocks([stem.file], from, signal)
        if (!measured.ok) throw new CheckFailure(measured.error)
        voice.push(...measured.blocks)
        const pauses = await findPauses(
          stem.file,
          from,
          to - from,
          thresholds.pause_level.value ?? -40,
          thresholds.pause_min_seconds.value ?? 0.2,
          signal,
        )
        if (!pauses.ok) throw new CheckFailure(pauses.error)
        result.pauses.push(...pauses.pauses)
      } else result.pauses.push({ from, to })
    }
    const stem = await buildStem(
      pick.background,
      from,
      to,
      path.join(context.workDir, `background-${index}.wav`),
      signal,
    )
    if (!stem.ok) throw new CheckFailure(stem.error)
    if (stem.file) {
      const measured = await loudnessBlocks([stem.file], from, signal)
      if (!measured.ok) throw new CheckFailure(measured.error)
      background.push(...measured.blocks)
    }
  }
  result.voice = pick.ok ? voice : null
  result.background = background
  return result
}

function voiceLine(pick: VoicePick) {
  if (!pick.ok) return say().k175(pick.reason)
  const names = [...new Set(pick.voice.map((clip) => clip.label))].join(say().k174)
  const background = [...new Set(pick.background.map((clip) => clip.label))].join(say().k173) || say().k172
  return say().k179(pick.how === 'given' ? say().k171 : say().k170, names, background)
}

function placedCuts(
  group: ShotGroup,
  cuts: readonly number[],
  selected: ReadonlySet<ShotGroup>,
  all: readonly ShotGroup[],
  pauses: readonly Pause[],
  fps: number,
): PlacedCut[] {
  const placed: PlacedCut[] = []
  for (const cut of cuts) {
    if (Math.abs(cut - group.from) < 1e-4) placed.push({ ...alignCut(cut, pauses, fps), where: 'start' })
    else if (Math.abs(cut - group.to) < 1e-4) {
      const next = groupAt(all, cut)
      if (!next || !selected.has(next)) placed.push({ ...alignCut(cut, pauses, fps), where: 'end' })
    }
  }
  return placed
}

async function guarded<T>(work: () => Promise<T>): Promise<{ ok: true; value: T } | { ok: false; error: string }> {
  try {
    return { ok: true, value: await work() }
  } catch (error) {
    const text = failureText(error)
    return { ok: false, error: /abort/i.test(text) || (error as Error)?.name === 'TimeoutError' ? say().k169 : text }
  }
}

export async function runChecks(request: CheckRequest, context: RunContext): Promise<RunOutcome> {
  const now = context.now ?? Date.now
  const started = now()
  const deadline = started + (context.limitMs ?? CHECK_LIMIT_MS)
  const analysisLimit = context.analysisLimitMs ?? ANALYSIS_LIMIT_MS
  await rm(context.workDir, { recursive: true, force: true })
  await mkdir(context.workDir, { recursive: true })
  try {
    context.onProgress(say().k168)
    let discovery: Discovery
    try {
      discovery = await context.session.discover(context.signal, Math.min(DISCOVER_LIMIT_MS, deadline - now()))
    } catch (error) {
      return { ok: false, error: say().k273(failureText(error)) }
    }
    const panels = await context.panels()
    const groups = shotGroups(discovery, discovery.spans, panels.board)
    const scope = pickScope(groups, request.shots)
    if (!scope.ok) return { ok: false, error: scope.error }
    const selected = scope.groups
    const padding = request.kinds.includes('cuts') && !scope.whole ? CUT_CONTEXT_SECONDS : 0
    const ranges = captureRanges(selected, discovery.duration, padding)
    const chunks = planChunks(ranges, groups, discovery.fps, discovery.frames, CHUNK_SECONDS[request.engine])
    let captured: Captured
    try {
      captured = await capture(chunks, request, context, deadline)
    } catch (error) {
      return { ok: false, error: failureText(error) }
    }
    const spans = mergeSpans(captured.chunks.map((chunk) => ({ from: chunk.from, to: chunk.to })))
    context.onProgress(say().k167)
    const fps = discovery.fps
    const wants = (kind: CheckKind) => request.kinds.includes(kind)
    const pixels =
      wants('brightness') || wants('motion')
        ? await guarded(() => frameStats(captured.chunks, discovery, limited(context.signal, analysisLimit)))
        : null
    const stats = pixels?.ok ? pixels.value : []
    const flashList = pixels?.ok ? flashes(stats, fps, request.thresholds.flash_jump.value ?? 255) : []
    const layout: LayoutSample[] = captured.chunks.flatMap((chunk) => chunk.layout)
    const audio =
      wants('loudness') || wants('voice') || wants('cuts')
        ? await guarded(() => audioData(captured.chunks, request, context, limited(context.signal, analysisLimit)))
        : null
    const selectedSet = new Set(selected)
    const cuts = cutPoints(selected, groups, discovery.duration)
    const vertical = isVertical(discovery.width, discovery.height)
    const reports: GroupReport[] = selected.map((group) => {
      const seen = covered(spans, group)
      if (seen <= 1e-6) return { group, items: [], checkedTo: null }
      const part = { from: group.from, to: Math.min(group.to, Math.max(...spans.map((span) => span.to))) }
      const items: Item[] = []
      const failedOf = (kind: CheckKind, error: string): Item => ({ kind, verdict: 'skip', text: say().k166(error) })
      for (const kind of CHECK_KINDS) {
        if (!wants(kind)) continue
        if (kind === 'brightness')
          items.push(
            pixels?.ok
              ? brightnessItem(
                  stats.filter((stat) => stat.t >= group.from - 1e-6 && stat.t < group.to - 1e-6),
                  request.thresholds,
                  fps,
                )
              : failedOf(kind, pixels?.ok === false ? pixels.error : say().k165),
          )
        if (kind === 'motion')
          items.push(
            pixels?.ok
              ? motionItem(stats, group, flashList, request.thresholds, fps)
              : failedOf(kind, pixels?.ok === false ? pixels.error : say().k164),
          )
        if (kind === 'layout')
          items.push(
            layoutItem(
              layout.filter((sample) => sample.t >= group.from - 1e-6 && sample.t < group.to - 1e-6),
              request.thresholds,
              fps,
              vertical,
              discovery.width,
            ),
          )
        if (kind === 'loudness')
          items.push(
            audio?.ok
              ? shotLoudnessItem(audio.value.mix, group, request.thresholds, fps)
              : failedOf(kind, audio?.ok === false ? audio.error : say().k163),
          )
        if (kind === 'voice')
          items.push(
            audio?.ok
              ? voiceItem(
                  audio.value.voice,
                  audio.value.background,
                  part,
                  request.thresholds,
                  audio.value.pick.ok ? null : audio.value.pick.reason,
                )
              : failedOf(kind, audio?.ok === false ? audio.error : say().k162),
          )
        if (kind === 'cuts')
          items.push(
            audio?.ok
              ? cutsItem(
                  placedCuts(group, cuts, selectedSet, groups, audio.value.pauses, fps).filter(
                    (cut) => covered(spans, { from: cut.cut - 1e-3, to: cut.cut + 1e-3 }) > 0,
                  ),
                  request.thresholds,
                  fps,
                  audio.value.pick.ok ? null : audio.value.pick.reason,
                )
              : failedOf(kind, audio?.ok === false ? audio.error : say().k161),
          )
      }
      return { group, items, checkedTo: seen < group.to - group.from - 1e-3 ? part.to : group.to }
    })
    const film: Item[] = []
    const filmLines: string[] = []
    if (wants('loudness')) {
      if (audio?.ok) {
        const blocks = selected.flatMap((group) => blocksWithin(audio.value.mix, group))
        const peaks = selected.flatMap((group) => peakBlocksWithin(audio.value.mix, group))
        film.push(filmLoudnessItem(blocks, peaks, request.thresholds, fps))
      } else
        film.push({
          kind: 'loudness',
          verdict: 'skip',
          text: say().k178(audio?.ok === false ? audio.error : say().k160),
        })
    }
    if (audio?.ok && (wants('voice') || wants('cuts'))) filmLines.push(voiceLine(audio.value.pick))
    if (audio?.ok) filmLines.push(...audio.value.notes)
    if (panels.note) filmLines.push(panels.note)
    const report: CheckReport = {
      label: context.session.label,
      discovery,
      whole: scope.whole,
      groups: reports,
      film,
      filmLines,
      kinds: request.kinds,
      thresholds: request.thresholds,
      timedOut: captured.timedOut ? (context.limitMs ?? CHECK_LIMIT_MS) : null,
      stopped: captured.stopped,
      checkedTo: spans.length ? Math.max(...spans.map((span) => span.to)) : null,
      seconds: (now() - started) / 1000,
    }
    return {
      ok: true,
      ...renderReport(report),
      groups: selected.map((group) => ({
        kind: group.kind,
        short: group.short,
        title: group.title,
        from: group.from,
        to: group.to,
      })),
      duration: discovery.duration,
    }
  } finally {
    await rm(context.workDir, { recursive: true, force: true }).catch(() => {})
  }
}
