import { existsSync } from 'node:fs'
import path from 'node:path'
import { shotOfMarker } from '@dfs/contracts'
import { agentCopy } from '@dfs/plugin-server/agent-language'
import { checksText } from '../agent-text/checks.ts'
import type { CheckRender, CheckResult } from '../frames/grabber.ts'
import type { ProbeAsset, ProbeFrame, ProbeSpan } from '../frames/probe.ts'
import { resolvePublicPath } from '../static.ts'
import { ANALYSIS_LONG_SIDE } from './pixels.ts'
import {
  type CaptureRequest,
  CheckFailure,
  type CheckSession,
  type ClipList,
  LAYOUT_SECONDS,
  SPAN_SCAN_SECONDS,
} from './session.ts'
import type { AudioClip, ChunkCapture, CodeSpan, Discovery, LayoutFrame, LayoutSample, VolumePoint } from './types.ts'

const say = () => agentCopy(checksText)

export interface RemotionCapture {
  publicDir: string
  describeFailure(result: Extract<CheckResult, { ok: false }>): string
  spans(request: { composition: string | null; everySeconds: number }, timeoutMs: number): Promise<CheckResult>
  render(request: CheckRender, timeoutMs: number): Promise<CheckResult>
}

interface Seen {
  frame: number
  asset: ProbeAsset
}

export function spansOf(frames: readonly ProbeFrame[], fps: number): CodeSpan[] {
  const found = new Map<string, ProbeSpan>()
  for (const frame of frames)
    for (const span of frame.k ?? []) {
      const key = `${span.k}|${span.n}|${span.s}`
      const known = found.get(key)
      if (!known || (span.x && !known.x)) found.set(key, span)
    }
  const all = [...found.values()]
  const markers = all.filter((span) => span.k === 'm')
  const picked = markers.length ? markers : all.filter((span) => span.k === 's')
  return picked.flatMap((span) => {
    const name = span.k === 'm' ? shotOfMarker(span.n) : span.n
    if (!name) return []
    return [{ name, start: span.s / fps, end: span.e / fps, kind: span.k === 'm' ? 'marker' : 'segment' } as CodeSpan]
  })
}

function isLayout(value: unknown): value is LayoutFrame {
  const frame = value as LayoutFrame
  return (
    typeof frame === 'object' &&
    frame !== null &&
    typeof frame.w === 'number' &&
    typeof frame.h === 'number' &&
    Array.isArray(frame.texts) &&
    Array.isArray(frame.media)
  )
}

export function layoutOf(frames: readonly ProbeFrame[], fps: number): LayoutSample[] {
  return frames.flatMap((frame) => (isLayout(frame.l) ? [{ ...frame.l, t: frame.f / fps }] : []))
}

function sameRun(previous: Seen, next: Seen) {
  if (next.frame !== previous.frame + 1) return false
  const step = next.asset.m - previous.asset.m
  return Math.abs(step - (previous.asset.r || 1)) <= 1.5
}

export async function clipsOf(seen: ReadonlyMap<string, Seen[]>, fps: number, publicDir: string): Promise<ClipList> {
  const clips: AudioClip[] = []
  const notes = new Set<string>()
  for (const [id, entries] of seen) {
    const sorted = [...entries].sort((a, b) => a.frame - b.frame)
    const runs: Seen[][] = []
    for (const entry of sorted) {
      const run = runs.at(-1)
      const last = run?.at(-1)
      if (run && last && sameRun(last, entry)) run.push(entry)
      else runs.push([entry])
    }
    for (const run of runs) {
      const first = run[0] as Seen
      const last = run.at(-1) as Seen
      const source = await sourceOf(first.asset.src, publicDir)
      if (source.note) notes.add(source.note)
      const points: VolumePoint[] = run.map((entry) => ({ t: entry.frame / fps, v: entry.asset.v }))
      const constant = points.every((point) => Math.abs(point.v - (points[0]?.v ?? 1)) < 1e-4)
      clips.push({
        key: `${id}@${first.frame}`,
        label: source.label,
        file: source.file,
        start: first.frame / fps,
        end: (last.frame + 1) / fps,
        mediaStart: first.asset.m / fps,
        rate: first.asset.r || 1,
        volume: constant ? (points[0]?.v ?? 1) : points,
      })
    }
  }
  return { clips: clips.sort((a, b) => a.start - b.start), notes: [...notes] }
}

async function sourceOf(src: string, publicDir: string) {
  let url: URL | null = null
  try {
    url = new URL(src, 'http://localhost/')
  } catch {
    url = null
  }
  const base = url ? decodeURIComponent(url.pathname.split('/').at(-1) ?? '') || src : src
  const local = url && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')
  if (url && local && url.pathname.startsWith('/public/')) {
    const resolved = await resolvePublicPath(publicDir, url.pathname.slice('/public/'.length))
    if (resolved.ok) return { label: resolved.rel, file: resolved.file, note: null }
  }
  return { label: base, file: null, note: say().k129(base) }
}

export class RemotionSession implements CheckSession {
  readonly #dir: string
  #id: string | null
  readonly #capture: RemotionCapture
  readonly #composition: string | null
  #fps = 30
  #width = 0
  #height = 0
  readonly #seen = new Map<string, Seen[]>()

  constructor(capture: RemotionCapture, composition: string | null, dir: string) {
    this.#capture = capture
    this.#composition = composition
    this.#id = composition
    this.#dir = dir
  }

  get label() {
    return say().k131(this.#dir, this.#id ?? say().k128)
  }

  #unwrap(result: CheckResult) {
    if (!result.ok) throw new CheckFailure(this.#capture.describeFailure(result))
    return result
  }

  async discover(_signal: AbortSignal, timeoutMs: number): Promise<Discovery> {
    const result = this.#unwrap(
      await this.#capture.spans({ composition: this.#composition, everySeconds: SPAN_SCAN_SECONDS }, timeoutMs),
    )
    if (!result.probed) throw new CheckFailure(say().k130)
    const { composition } = result
    this.#id = composition.id
    this.#fps = composition.fps
    this.#width = composition.width
    this.#height = composition.height
    return {
      width: composition.width,
      height: composition.height,
      fps: composition.fps,
      frames: composition.durationInFrames,
      duration: composition.durationInFrames / composition.fps,
      spans: spansOf(result.frames, composition.fps),
    }
  }

  async capture({ chunk, index, needs, dir, timeoutMs }: CaptureRequest): Promise<ChunkCapture> {
    const video = needs.video ? path.join(dir, `chunk-${index}.mp4`) : null
    const audio = needs.audio ? path.join(dir, `chunk-${index}.wav`) : null
    const result = this.#unwrap(
      await this.#capture.render(
        {
          composition: this.#composition,
          firstFrame: chunk.firstFrame,
          lastFrame: chunk.endFrame - 1,
          every: Math.max(1, Math.round(this.#fps * LAYOUT_SECONDS)),
          layout: needs.layout,
          scale: Math.min(1, ANALYSIS_LONG_SIDE / Math.max(this.#width, this.#height, 1)),
          video,
          audio,
        },
        timeoutMs,
      ),
    )
    if (!result.probed && (needs.layout || needs.audio)) throw new CheckFailure(say().k130)
    for (const frame of result.frames)
      for (const asset of frame.a) {
        const list = this.#seen.get(asset.id) ?? []
        if (!list.some((entry) => entry.frame === frame.f)) list.push({ frame: frame.f, asset })
        this.#seen.set(asset.id, list)
      }
    return {
      from: chunk.from,
      to: chunk.to,
      video: video && existsSync(video) ? video : null,
      audio: audio && existsSync(audio) ? audio : null,
      layout: layoutOf(result.frames, this.#fps),
    }
  }

  clips() {
    return clipsOf(this.#seen, this.#fps, this.#capture.publicDir)
  }

  async close() {}
}
