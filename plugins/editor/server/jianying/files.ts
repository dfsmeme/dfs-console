import { spawn } from 'node:child_process'
import { constants } from 'node:fs'
import { copyFile, readdir, stat } from 'node:fs/promises'
import path from 'node:path'

const VIDEO = new Set(['.mp4', '.mov', '.m4v', '.avi', '.mkv', '.flv'])
const PHOTO = new Set(['.png', '.jpg', '.jpeg', '.bmp'])
const SOUND = new Set(['.mp3', '.wav', '.m4a', '.aac', '.flac'])
const NAME_LIMIT = 60

export type Use = 'video' | 'photo' | 'audio'

export function safeName(name: string) {
  const text = name
    .replace(/[\\/:*?"<>|\p{Cc}]/gu, '_')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, NAME_LIMIT)
    .trim()
  return text || 'dfs'
}

export function conversion(file: string, use: Use, hasVideo: boolean): { ext: string; args: string[] } | null {
  const ext = path.extname(file).toLowerCase()
  if (use === 'video')
    return VIDEO.has(ext)
      ? null
      : {
          ext: '.mp4',
          args: ['-map', '0:v:0', '-map', '0:a:0?', '-c:v', 'libx264', '-crf', '16', '-preset', 'veryfast'].concat([
            '-pix_fmt',
            'yuv420p',
            '-vf',
            'scale=trunc(iw/2)*2:trunc(ih/2)*2',
            '-c:a',
            'aac',
            '-b:a',
            '320k',
          ]),
        }
  if (use === 'photo') return PHOTO.has(ext) ? null : { ext: '.png', args: ['-frames:v', '1'] }
  return SOUND.has(ext) && !hasVideo ? null : { ext: '.wav', args: ['-map', '0:a:0', '-vn', '-c:a', 'pcm_s16le'] }
}

export function runFfmpeg(input: string, args: readonly string[], output: string, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn('ffmpeg', ['-hide_banner', '-nostats', '-v', 'error', '-y', '-i', input, ...args, output], {
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
      signal,
      killSignal: 'SIGKILL',
    })
    let errors = ''
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => {
      errors = (errors + chunk).slice(-1000)
    })
    child.once('error', reject)
    child.once('close', (code) => (code === 0 ? resolve() : reject(new Error(errors.trim() || String(code)))))
  })
}

export async function placeFile(from: string, to: string) {
  await copyFile(from, to, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE)
}

export async function sizeOf(dir: string): Promise<number> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true })
  const sizes = await Promise.all(
    entries
      .filter((entry) => entry.isFile())
      .map((entry) => stat(path.join(entry.parentPath, entry.name)).then(({ size }) => size)),
  )
  return sizes.reduce((sum, size) => sum + size, 0)
}
