import { mkdir, readFile, rename, rm } from 'node:fs/promises'
import path from 'node:path'
import { MAX_THUMBNAIL_TILES, THUMBNAIL_TILE_HEIGHT, THUMBNAIL_TILE_WIDTH } from '../shared/api.ts'
import { derivedKey, type FfmpegResult, type JobQueue, probeDuration, runFfmpeg } from './media-jobs.ts'
import type { DerivedResult, SourceFile } from './waveform.ts'

const END_MARGIN_SECONDS = 0.05

export interface ThumbnailQuery {
  from: number
  to: number
  count: number
}

export function parseThumbnailQuery(params: URLSearchParams): ThumbnailQuery | null {
  const from = Number(params.get('from'))
  const to = Number(params.get('to'))
  const count = Number(params.get('count'))
  if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to <= from) return null
  if (!Number.isInteger(count) || count < 1 || count > MAX_THUMBNAIL_TILES) return null
  return { from, to, count }
}

export function tileTimes({ from, to, count }: ThumbnailQuery, duration: number | null) {
  const last = duration === null ? Number.POSITIVE_INFINITY : Math.max(0, duration - END_MARGIN_SECONDS)
  return Array.from({ length: count }, (_, index) => {
    const time = from + ((to - from) * index) / count
    return Math.round(Math.min(last, Math.max(0, time)) * 1000) / 1000
  })
}

export function thumbnailArgs(src: string, times: readonly number[], out: string) {
  const inputs = times.flatMap((time) => ['-ss', time.toFixed(3), '-i', src])
  const tile = `scale=${THUMBNAIL_TILE_WIDTH}:${THUMBNAIL_TILE_HEIGHT}:force_original_aspect_ratio=decrease,pad=${THUMBNAIL_TILE_WIDTH}:${THUMBNAIL_TILE_HEIGHT}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1`
  const single = times.length === 1
  const scaled = times.map((_, index) => `[${index}:v]${tile}[${single ? 'out' : `v${index}`}]`)
  const stack = single ? [] : [`${times.map((_, index) => `[v${index}]`).join('')}hstack=inputs=${times.length}[out]`]
  return [
    '-v',
    'error',
    '-nostdin',
    '-y',
    ...inputs,
    '-filter_complex',
    [...scaled, ...stack].join(';'),
    '-map',
    '[out]',
    '-frames:v',
    '1',
    '-q:v',
    '5',
    out,
  ]
}

export function thumbnailCacheFile(
  cacheDir: string,
  source: Pick<SourceFile, 'rel' | 'size' | 'mtimeMs'>,
  query: ThumbnailQuery,
) {
  const key = derivedKey([
    'thumbnails',
    THUMBNAIL_TILE_WIDTH,
    THUMBNAIL_TILE_HEIGHT,
    source.rel,
    source.size,
    Math.floor(source.mtimeMs),
    query.from,
    query.to,
    query.count,
  ])
  return path.join(cacheDir, 'thumbnails', `${key}.jpg`)
}

export type StripRenderer = (src: string, times: readonly number[], out: string) => Promise<FfmpegResult>

export const renderStrip: StripRenderer = (src, times, out) => runFfmpeg(thumbnailArgs(src, times, out))

export class ThumbnailMaker {
  private durations = new Map<string, Promise<number | null>>()
  private readonly cacheDir: string
  private readonly queue: JobQueue
  private readonly render: StripRenderer
  private readonly probe: (file: string) => Promise<number | null>

  constructor(cacheDir: string, queue: JobQueue, render = renderStrip, probe = probeDuration) {
    this.cacheDir = cacheDir
    this.queue = queue
    this.render = render
    this.probe = probe
  }

  async strip(source: SourceFile, decodeFile: string, query: ThumbnailQuery): Promise<DerivedResult> {
    const out = thumbnailCacheFile(this.cacheDir, source, query)
    const etag = `"${path.basename(out, '.jpg')}"`
    const cached = await readFile(out).catch(() => null)
    if (cached) return { ok: true, body: cached, etag }
    return this.queue.run(out, async (): Promise<DerivedResult> => {
      const again = await readFile(out).catch(() => null)
      if (again) return { ok: true, body: again, etag }
      const times = tileTimes(query, await this.durationOf(source))
      await mkdir(path.dirname(out), { recursive: true })
      const part = `${out.slice(0, -'.jpg'.length)}.part.jpg`
      const result = await this.render(decodeFile, times, part)
      if (!result.ok) {
        await rm(part, { force: true })
        return { ok: false, status: 404, error: result.error }
      }
      await rename(part, out)
      const body = await readFile(out).catch(() => null)
      return body ? { ok: true, body, etag } : { ok: false, status: 500, error: 'thumbnail missing' }
    })
  }

  private durationOf(source: SourceFile) {
    const key = `${source.rel}\0${source.size}\0${source.mtimeMs}`
    let duration = this.durations.get(key)
    if (!duration) {
      duration = this.probe(source.file)
      this.durations.set(key, duration)
    }
    return duration
  }
}
