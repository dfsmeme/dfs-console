import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, open, readFile, rename, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { copyOf } from '@dfs/contracts'
import { remotePreviewCopy } from './copy/remote-preview.ts'
import { type FfmpegRun, lastLine, runFfmpeg } from './derive.ts'
import type { AssetRecord } from './library.ts'

export const REMOTE_PREVIEW_SECONDS = 120
export const REMOTE_PREVIEW_SIDE = 640
export const REMOTE_PREVIEW_VIDEO_KBPS = 400
export const REMOTE_PREVIEW_AUDIO_KBPS = 64
export const REMOTE_PREVIEW_CHUNK = 1024 * 1024
export const REMOTE_PREVIEW_WAIT_MS = 15_000
const FAILED_KEPT_MS = 60_000

export type PreviewMedia = 'video' | 'audio'

export type PreviewFailCode = 'no-ffmpeg' | 'failed' | 'not-media'

export interface PreviewFailure {
  state: 'failed'
  reason: string
  code?: PreviewFailCode
  detail?: string
}

export type PreviewState =
  | { state: 'ready'; file: string; size: number; sha256: string; media: PreviewMedia; seconds: number | null }
  | { state: 'making' }
  | PreviewFailure

export interface PreviewChunk {
  state: 'ready'
  media: PreviewMedia
  size: number
  sha256: string
  seconds: number | null
  offset: number
  data: string
}

export type PreviewAnswer = PreviewChunk | { state: 'making' } | PreviewFailure

export function previewMedia(record: Pick<AssetRecord, 'mimeType'>): PreviewMedia | null {
  if (record.mimeType.startsWith('video/')) return 'video'
  if (record.mimeType.startsWith('audio/')) return 'audio'
  return null
}

export function remotePreviewArgs(src: string, out: string, media: PreviewMedia) {
  const head = ['-v', 'error', '-nostdin', '-y', '-i', src, '-t', String(REMOTE_PREVIEW_SECONDS)]
  const audio = ['-c:a', 'aac', '-b:a', `${REMOTE_PREVIEW_AUDIO_KBPS}k`, '-ac', '1']
  const tail = ['-movflags', '+faststart', '-f', 'mp4', out]
  if (media === 'audio') return [...head, '-map', '0:a:0', '-vn', ...audio, ...tail]
  const side = REMOTE_PREVIEW_SIDE
  return [
    ...head,
    '-map',
    '0:v:0',
    '-map',
    '0:a:0?',
    '-vf',
    `scale='if(gte(iw,ih),min(${side},iw),-2)':'if(gte(iw,ih),-2,min(${side},ih))',format=yuv420p`,
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '30',
    '-maxrate',
    `${REMOTE_PREVIEW_VIDEO_KBPS}k`,
    '-bufsize',
    `${REMOTE_PREVIEW_VIDEO_KBPS * 2}k`,
    ...audio,
    ...tail,
  ]
}

async function sha256Of(file: string) {
  return createHash('sha256')
    .update(await readFile(file))
    .digest('hex')
}

export class RemotePreviews {
  readonly #dir: string
  readonly #source: (record: AssetRecord) => string
  readonly #run: FfmpegRun
  readonly #wait: number
  readonly #chunk: number
  readonly #making = new Map<string, Promise<PreviewState>>()
  readonly #failed = new Map<string, { failure: PreviewFailure; at: number }>()

  constructor(options: {
    cacheDir: string
    source: (record: AssetRecord) => string
    run?: FfmpegRun
    wait?: number
    chunk?: number
  }) {
    this.#dir = path.join(options.cacheDir, 'remote-previews')
    this.#source = options.source
    this.#run = options.run ?? runFfmpeg
    this.#wait = options.wait ?? REMOTE_PREVIEW_WAIT_MS
    this.#chunk = options.chunk ?? REMOTE_PREVIEW_CHUNK
  }

  #file(record: AssetRecord, media: PreviewMedia) {
    return path.join(this.#dir, `${record.hash}-${media}-${REMOTE_PREVIEW_SECONDS}.mp4`)
  }

  async #make(record: AssetRecord, media: PreviewMedia, machine: string): Promise<PreviewState> {
    const file = this.#file(record, media)
    await mkdir(this.#dir, { recursive: true })
    const part = `${file}.${process.pid}.part`
    const result = await this.#run(remotePreviewArgs(this.#source(record), part, media), {})
    if (!result.ok) {
      await rm(part, { force: true })
      const missing = /ENOENT/.test(result.error) && /spawn/.test(result.error)
      const say = copyOf(remotePreviewCopy)
      const detail = lastLine(result.error)
      const failure: PreviewFailure = missing
        ? { state: 'failed', reason: say.noFfmpeg(machine), code: 'no-ffmpeg' }
        : { state: 'failed', reason: say.failed(machine, detail), code: 'failed', detail }
      this.#failed.set(file, { failure, at: Date.now() })
      return failure
    }
    await rename(part, file)
    return this.#ready(file, media, record.duration)
  }

  async #ready(file: string, media: PreviewMedia, duration: number | null): Promise<PreviewState> {
    const info = await stat(file)
    const seconds = duration === null ? null : Math.min(duration, REMOTE_PREVIEW_SECONDS)
    return { state: 'ready', file, size: info.size, sha256: await sha256Of(file), media, seconds }
  }

  async ensure(record: AssetRecord, machine: string): Promise<PreviewState> {
    const media = previewMedia(record)
    if (!media) return { state: 'failed', reason: copyOf(remotePreviewCopy).notMedia, code: 'not-media' }
    const file = this.#file(record, media)
    if (existsSync(file)) return this.#ready(file, media, record.duration)
    const failed = this.#failed.get(file)
    if (failed && Date.now() - failed.at < FAILED_KEPT_MS) return failed.failure
    let making = this.#making.get(file)
    if (!making) {
      making = this.#make(record, media, machine).finally(() => this.#making.delete(file))
      this.#making.set(file, making)
    }
    let timer: NodeJS.Timeout | undefined
    const later = new Promise<PreviewState>((resolve) => {
      timer = setTimeout(() => resolve({ state: 'making' }), this.#wait)
    })
    return Promise.race([making, later]).finally(() => clearTimeout(timer))
  }

  async chunk(record: AssetRecord, machine: string, offset: number): Promise<PreviewAnswer> {
    const state = await this.ensure(record, machine)
    if (state.state !== 'ready') return state
    const start = Math.max(0, Math.min(state.size, Math.floor(offset) || 0))
    const length = Math.min(this.#chunk, state.size - start)
    const handle = await open(state.file, 'r')
    try {
      const buffer = Buffer.alloc(length)
      await handle.read(buffer, 0, length, start)
      const { file: _file, ...rest } = state
      return { ...rest, offset: start, data: buffer.toString('base64') }
    } finally {
      await handle.close()
    }
  }
}
