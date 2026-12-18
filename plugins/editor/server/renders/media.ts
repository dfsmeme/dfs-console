import { execFile } from 'node:child_process'
import { stat, statfs } from 'node:fs/promises'
import type { RenderMedia } from '../../shared/renders.ts'

const PROBE_TIMEOUT_MS = 30_000
const LOUDNESS_TIMEOUT_MS = 10 * 60_000

function run(command: string, args: string[], timeout: number) {
  return new Promise<{ stdout: string; stderr: string } | null>((resolve) => {
    execFile(command, args, { windowsHide: true, timeout, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) =>
      resolve(error ? null : { stdout, stderr }),
    )
  })
}

function fpsOf(rate: string | undefined) {
  const [num, den] = (rate ?? '').split('/').map(Number)
  if (!num || !den) return null
  return Math.round((num / den) * 1000) / 1000
}

export function parseProbe(json: string) {
  try {
    const parsed = JSON.parse(json) as {
      format?: { duration?: string }
      streams?: { codec_type?: string; width?: number; height?: number; avg_frame_rate?: string }[]
    }
    const video = parsed.streams?.find((stream) => stream.codec_type === 'video')
    const duration = Number(parsed.format?.duration)
    return {
      duration: Number.isFinite(duration) ? duration : null,
      width: video?.width ?? null,
      height: video?.height ?? null,
      fps: fpsOf(video?.avg_frame_rate),
      audio: Boolean(parsed.streams?.some((stream) => stream.codec_type === 'audio')),
    }
  } catch {
    return null
  }
}

export function parseLoudness(stderr: string) {
  const summary = stderr.slice(stderr.lastIndexOf('Summary:'))
  const integrated = /I:\s+(-?[\d.]+|-inf) LUFS/.exec(summary)?.[1]
  const peak = /Peak:\s+(-?[\d.]+|-inf) dBFS/.exec(summary)?.[1]
  const value = (text: string | undefined) => (text === undefined || text === '-inf' ? null : Number(text))
  return { lufs: value(integrated), truePeak: value(peak) }
}

export async function probeRender(file: string): Promise<RenderMedia | null> {
  const info = await stat(file).catch(() => null)
  if (!info?.isFile()) return null
  const probed = await run(
    'ffprobe',
    [
      '-v',
      'error',
      '-print_format',
      'json',
      '-show_entries',
      'format=duration:stream=codec_type,width,height,avg_frame_rate',
      file,
    ],
    PROBE_TIMEOUT_MS,
  )
  const media = probed ? parseProbe(probed.stdout) : null
  const loudness = media?.audio
    ? await run(
        'ffmpeg',
        ['-nostats', '-hide_banner', '-i', file, '-map', '0:a', '-af', 'ebur128=peak=true', '-f', 'null', '-'],
        LOUDNESS_TIMEOUT_MS,
      )
    : null
  const { lufs, truePeak } = loudness ? parseLoudness(loudness.stderr) : { lufs: null, truePeak: null }
  return {
    duration: media?.duration ?? null,
    width: media?.width ?? null,
    height: media?.height ?? null,
    fps: media?.fps ?? null,
    size: info.size,
    lufs,
    truePeak,
  }
}

const THUMBNAIL_HEIGHT = 360

export function lastFrameThumbnail(file: string) {
  return new Promise<Buffer | null>((resolve) => {
    execFile(
      'ffmpeg',
      [
        '-v',
        'error',
        '-sseof',
        '-0.5',
        '-i',
        file,
        '-frames:v',
        '1',
        '-vf',
        `scale=-2:${THUMBNAIL_HEIGHT}`,
        '-f',
        'image2pipe',
        '-c:v',
        'mjpeg',
        '-q:v',
        '5',
        'pipe:1',
      ],
      { windowsHide: true, timeout: PROBE_TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024, encoding: 'buffer' },
      (error, stdout) => resolve(error || !stdout.length ? null : stdout),
    )
  })
}

export async function freeBytes(dir: string) {
  const info = await statfs(dir).catch(() => null)
  return info ? info.bavail * info.bsize : null
}
