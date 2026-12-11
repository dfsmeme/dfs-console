import { spawn } from 'node:child_process'
import { setPriority } from 'node:os'
import { fileURLToPath } from 'node:url'
import { copyOf } from '@dfs/contracts'
import type { MediaKind } from '../../shared/api.ts'
import { encodersCopy } from '../copy/compression/encoders.ts'
import type { Profile } from './kinds.ts'

const ERROR_TAIL = 2000
const BACKGROUND_NICENESS = 10
export const WOFF2_WORKER = fileURLToPath(new URL('./woff2-worker.ts', import.meta.url))

export interface EncodeJob {
  kind: MediaKind
  src: string
  out: string
  profile: Profile
}

export type EncodeResult = { ok: true } | { ok: false; error: string }
export type Encoder = (job: EncodeJob, signal: AbortSignal) => Promise<EncodeResult>

export function tail(text: string) {
  return text.length > ERROR_TAIL ? text.slice(-ERROR_TAIL) : text
}

const INPUT = ['-v', 'error', '-nostdin', '-y']

export function ffmpegArgs(profile: Exclude<Profile, { kind: 'font' }>, src: string, out: string): string[] {
  switch (profile.kind) {
    case 'video':
      return [
        ...INPUT,
        '-i',
        src,
        '-map',
        '0:v:0',
        '-map',
        '0:a:0?',
        '-vf',
        `scale='min(${profile.width},trunc(iw/2)*2)':-2`,
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '28',
        '-maxrate',
        `${profile.videoBitrate}k`,
        '-bufsize',
        `${profile.videoBitrate * 2}k`,
        '-g',
        '10',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        `${profile.audioBitrate}k`,
        '-movflags',
        '+faststart',
        '-f',
        'mp4',
        out,
      ]
    case 'audio':
      return [
        ...INPUT,
        '-i',
        src,
        '-map',
        '0:a:0',
        '-vn',
        '-c:a',
        'aac',
        '-b:a',
        `${profile.audioBitrate}k`,
        '-movflags',
        '+faststart',
        '-f',
        'mp4',
        out,
      ]
    case 'image':
      return [
        ...INPUT,
        '-i',
        src,
        '-map',
        '0:v:0',
        '-frames:v',
        '1',
        '-vf',
        `scale='min(iw,${profile.maxSide})':'min(ih,${profile.maxSide})':force_original_aspect_ratio=decrease`,
        '-c:v',
        'libwebp',
        '-quality',
        '80',
        '-f',
        'webp',
        out,
      ]
  }
}

function run(command: string, args: string[], signal: AbortSignal, failure: string): Promise<EncodeResult> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], signal })
    if (child.pid) {
      try {
        setPriority(child.pid, BACKGROUND_NICENESS)
      } catch {}
    }
    let stderr = ''
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr = tail(stderr + chunk.toString())
    })
    child.on('error', (error) => resolve({ ok: false, error: tail(`${stderr}\n${error.message}`.trim()) }))
    child.on('close', (code) => {
      resolve(code === 0 ? { ok: true } : { ok: false, error: stderr.trim() || `${failure} ${code}` })
    })
  })
}

export const defaultEncoder: Encoder = (job, signal) => {
  if (job.profile.kind === 'font') {
    return run(process.execPath, [WOFF2_WORKER, job.src, job.out], signal, copyOf(encodersCopy).woff2Exit)
  }
  return run('ffmpeg', ffmpegArgs(job.profile, job.src, job.out), signal, copyOf(encodersCopy).ffmpegExit)
}
