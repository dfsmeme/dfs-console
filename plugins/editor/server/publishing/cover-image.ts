import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { open, realpath } from 'node:fs/promises'
import path from 'node:path'
import { copyOf } from '@dfs/contracts'
import { COVER_MAX_BYTES, COVER_SIZES, type CoverRatio, type CoverSource } from '../../shared/publishing.ts'
import { publishingCopy } from '../copy/publishing.ts'

const TIMEOUT_MS = 30_000
const RATIO_TOLERANCE = 0.12
const MIN_SCALE = 0.5

function demuxerOf(bytes: Buffer) {
  if (bytes.toString('hex', 0, 8) === '89504e470d0a1a0a') return 'png_pipe'
  if (bytes.toString('hex', 0, 3) === 'ffd8ff') return 'jpeg_pipe'
  if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'webp_pipe'
  return null
}

function pipe(command: string, args: string[], input: Buffer) {
  return new Promise<Buffer | null>((resolve) => {
    const child = execFile(
      command,
      args,
      { windowsHide: true, timeout: TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024, encoding: 'buffer' },
      (error, stdout) => resolve(error || !stdout.length ? null : stdout),
    )
    child.stdin?.on('error', () => {})
    child.stdin?.end(input)
  })
}

function shownSize(probed: Buffer | null) {
  const { frames } = JSON.parse(probed?.toString('utf8') || '{}') as {
    frames?: { width?: number; height?: number; side_data_list?: { rotation?: number }[] }[]
  }
  const { width = 0, height = 0, side_data_list = [] } = frames?.[0] ?? {}
  const turned = side_data_list.some(({ rotation = 0 }) => Math.abs(rotation) % 180 === 90)
  return turned ? { width: height, height: width } : { width, height }
}

export type FittedCover = { ok: true; png: Buffer } | { ok: false; error: string }

export async function fitCover(bytes: Buffer, ratio: CoverRatio): Promise<FittedCover> {
  const copy = copyOf(publishingCopy)
  const demuxer = bytes.length <= COVER_MAX_BYTES ? demuxerOf(bytes) : null
  if (!demuxer) return { ok: false, error: copy.badImage }
  const probed = await pipe(
    'ffprobe',
    [
      ...['-v', 'error', '-f', demuxer, '-show_entries', 'frame=width,height:frame_side_data=rotation'],
      ...['-read_intervals', '%+#1', '-of', 'json', '-i', 'pipe:0'],
    ],
    bytes,
  )
  const { width, height } = shownSize(probed)
  if (!width || !height) return { ok: false, error: copy.readFailed }
  const size = COVER_SIZES[ratio]
  if (Math.abs(width / height / (size.width / size.height) - 1) > RATIO_TOLERANCE)
    return { ok: false, error: copy.wrongRatio(ratio, width, height) }
  if (width < size.width * MIN_SCALE || height < size.height * MIN_SCALE)
    return {
      ok: false,
      error: copy.tooSmall(width, height, `${size.width * MIN_SCALE}×${size.height * MIN_SCALE}`),
    }
  const png = await pipe(
    'ffmpeg',
    [
      ...['-v', 'error', '-f', demuxer, '-i', 'pipe:0', '-frames:v', '1'],
      '-vf',
      `scale=${size.width}:${size.height}:force_original_aspect_ratio=increase:flags=lanczos,crop=${size.width}:${size.height},setsar=1`,
      ...['-pix_fmt', 'rgb24', '-f', 'image2pipe', '-c:v', 'png', 'pipe:1'],
    ],
    bytes,
  )
  return png ? { ok: true, png } : { ok: false, error: copy.readFailed }
}

const GENERATED = /[\\/]generated_images[\\/][A-Za-z0-9_-]+[\\/][A-Za-z0-9_-]+\.png$/

export type AgentImage = { ok: true; bytes: Buffer; source: CoverSource } | { ok: false; error: string }

export async function readAgentImage(
  repoDir: string,
  file: string,
  isGenerated: (hash: string) => Promise<boolean>,
): Promise<AgentImage> {
  const copy = copyOf(publishingCopy)
  const wanted = path.resolve(repoDir, file)
  const [real, repo] = await Promise.all([realpath(wanted), realpath(repoDir)]).catch(() => [null, null])
  if (!real || !repo) return { ok: false, error: copy.readFailed }
  const inside = real.startsWith(repo + path.sep)
  if (!inside && !(real === wanted && GENERATED.test(real))) return { ok: false, error: copy.outside }
  const handle = await open(real, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)).catch(() => null)
  if (!handle) return { ok: false, error: copy.readFailed }
  try {
    const info = await handle.stat()
    if (!info.isFile() || info.nlink !== 1) return { ok: false, error: copy.outside }
    if (info.size > COVER_MAX_BYTES) return { ok: false, error: copy.badImage }
    const bytes = await handle.readFile()
    const generated = await isGenerated(createHash('sha256').update(bytes).digest('hex')).catch(() => false)
    if (!inside && !generated) return { ok: false, error: copy.notGenerated }
    return { ok: true, bytes, source: generated ? 'codex' : 'file' }
  } finally {
    await handle.close()
  }
}
