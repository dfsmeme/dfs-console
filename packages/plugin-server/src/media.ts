import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { copyOf } from '@dfs/contracts'
import { mediaCopy } from './copy/media.ts'
import type { LibraryClient } from './host-client.ts'
import { findProjectFile, type MediaType, mediaTypeOf } from './project-files.ts'

const MEDIA_HEADERS = {
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin',
}

export const MEDIA_STATE_HEADER = 'X-Frame-Media'
type MediaState = 'late' | 'absent'

const GONE_CODES = new Set(['ENOENT', 'ENOTDIR'])
const GRAB_TIMEOUT_MS = 20_000
const FIT_WEBP_QUALITY = 85
const FIT_RUNNING = 2
const UNFIT_TYPES = new Set(['image/svg+xml', 'image/gif'])

export type Grabbed = 'ok' | 'bad' | 'late'
export type FrameGrabber = (file: string, at: number, out: string) => Promise<Grabbed>

interface PictureSize {
  width: number
  height: number
}

export interface Shrinker {
  size(file: string): Promise<PictureSize | null>
  shrink(file: string, side: number, out: string): Promise<boolean>
}

function run(command: string, args: string[]): Promise<{ ok: boolean; out: string }> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
      cwd: tmpdir(),
      timeout: GRAB_TIMEOUT_MS,
    })
    let out = ''
    child.stdout.on('data', (chunk: Buffer) => {
      out += chunk.toString('utf8')
    })
    child.on('error', () => resolve({ ok: false, out }))
    child.on('close', (code) => resolve({ ok: code === 0, out }))
  })
}

export const shrinkWithFfmpeg: Shrinker = {
  async size(file) {
    const { ok, out } = await run('ffprobe', [
      '-v',
      'error',
      '-protocol_whitelist',
      'file',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=width,height',
      '-of',
      'csv=p=0:s=x',
      file,
    ])
    const [width, height] = out.trim().split('x').map(Number)
    return ok && width && height ? { width, height } : null
  },
  async shrink(file, side, out) {
    const { ok } = await run('ffmpeg', [
      '-v',
      'error',
      '-nostdin',
      '-y',
      '-protocol_whitelist',
      'file',
      '-i',
      file,
      '-frames:v',
      '1',
      '-vf',
      `scale=w='min(iw,${side})':h='min(ih,${side})':force_original_aspect_ratio=decrease`,
      '-c:v',
      'libwebp',
      '-quality',
      String(FIT_WEBP_QUALITY),
      '-f',
      'webp',
      out,
    ])
    return ok && existsSync(out)
  },
}

const grabWithFfmpeg: FrameGrabber = (file, at, out) =>
  new Promise((resolve) => {
    const child = spawn(
      'ffmpeg',
      [
        '-v',
        'error',
        '-y',
        '-protocol_whitelist',
        'file',
        '-ss',
        String(at),
        '-i',
        file,
        '-frames:v',
        '1',
        '-q:v',
        '3',
        out,
      ],
      { windowsHide: true, stdio: 'ignore', cwd: tmpdir(), timeout: GRAB_TIMEOUT_MS },
    )
    child.on('error', () => resolve('late'))
    child.on('close', (code) => resolve(code === null ? 'late' : code === 0 && existsSync(out) ? 'ok' : 'bad'))
  })

function xml(text: string) {
  return text.replace(/[<>&"']/g, (char) => `&#${char.charCodeAt(0)};`).replace(/\p{Cc}/gu, ' ')
}

function rows(text: string, width: number) {
  const chars = [...text]
  const out: string[] = []
  for (let at = 0; at < chars.length && out.length < 4; at += width) out.push(chars.slice(at, at + width).join(''))
  return out
}

function missingPicture(label: string) {
  const lines = rows(label, 14)
  const tspans = lines.map((line, index) => `<tspan x="50%" dy="${index ? '1.4em' : 0}">${xml(line)}</tspan>`)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%"><rect width="100%" height="100%" fill="#3a2f1c"/><rect x="4" y="4" width="calc(100% - 8px)" height="calc(100% - 8px)" fill="none" stroke="#f5b942" stroke-width="4" stroke-dasharray="18 14"/><text x="50%" y="50%" transform="translate(0 ${-(lines.length - 1) * 22})" text-anchor="middle" font-family="sans-serif" font-size="32" fill="#f5d79a">${tspans.join('')}</text></svg>`
}

interface MediaOptions {
  projectDir: string
  cacheDir: string
  library: LibraryClient
  forSnapshots: boolean
  side: () => number
  grab?: FrameGrabber
  shrinker?: Shrinker
}

interface Picture {
  file: string
  contentType: string
}

type Still = { file: string } | { state: MediaState }

const stateOf = (error: unknown): MediaState =>
  GONE_CODES.has((error as NodeJS.ErrnoException).code ?? '') ? 'absent' : 'late'

export class Media {
  readonly #options: MediaOptions
  readonly #grab: FrameGrabber
  readonly #shrinker: Shrinker
  readonly #grabs = new Map<string, Promise<Still>>()
  readonly #fits = new Map<string, Promise<Picture | null>>()
  readonly #fitting: (() => void)[] = []
  readonly #fitted = new Set<string>()
  #running = 0

  constructor(options: MediaOptions) {
    this.#options = options
    this.#grab = options.grab ?? grabWithFfmpeg
    this.#shrinker = options.shrinker ?? shrinkWithFfmpeg
  }

  missing(label: string, state?: MediaState): Response {
    return new Response(missingPicture(label), {
      headers: {
        ...MEDIA_HEADERS,
        'Content-Type': 'image/svg+xml; charset=utf-8',
        'Cache-Control': 'no-store',
        ...(state && this.#options.forSnapshots ? { [MEDIA_STATE_HEADER]: state } : {}),
      },
    })
  }

  async file(relative: string, at: number | null, cached: boolean, signal?: AbortSignal): Promise<Response> {
    const found = findProjectFile(this.#options.projectDir, relative)
    const type = mediaTypeOf(relative)
    if (!found || !type) return this.missing(copyOf(mediaCopy).missing(relative), 'absent')
    const real = mediaTypeOf(found.real)
    if (real?.kind !== type.kind) return this.missing(copyOf(mediaCopy).cantOpen(relative), 'absent')
    return this.#send(found.real, type, at, cached, relative, signal)
  }

  async asset(id: string, at: number | null, cached: boolean, signal?: AbortSignal): Promise<Response> {
    const { library } = this.#options
    const content = await library.content(id)
    if (!content?.asset || !content.localPath)
      return this.missing(
        copyOf(mediaCopy).missingAsset(content?.asset?.name ?? id),
        !content && library.available ? 'late' : 'absent',
      )
    const type = assetType(content.asset.mimeType, content.asset.ext)
    if (!type) return this.missing(copyOf(mediaCopy).notMedia(content.asset.name), 'absent')
    const { width, height } = content.asset
    const size = width && height && type.kind === 'image' ? { width, height } : null
    return this.#send(content.localPath, type, at, cached, content.asset.name, signal, size)
  }

  async #send(
    file: string,
    type: MediaType,
    at: number | null,
    cached: boolean,
    label: string,
    signal?: AbortSignal,
    known: PictureSize | null = null,
  ): Promise<Response> {
    const still: Still = type.kind === 'video' ? await this.#still(file, at ?? 0) : { file }
    if ('state' in still) return this.missing(copyOf(mediaCopy).cantGrab(label), still.state)
    const target = still.file
    const picture =
      type.kind === 'font' ? { file: target, contentType: type.contentType } : await this.#fit(target, type, known)
    try {
      const { size } = statSync(picture.file)
      const stream = createReadStream(picture.file, { signal })
      stream.on('error', () => {})
      return new Response(Readable.toWeb(stream) as ReadableStream, {
        headers: {
          ...MEDIA_HEADERS,
          'Content-Type': picture.contentType,
          'Content-Length': String(size),
          'Cache-Control': cached ? 'private, max-age=3600' : 'no-store',
        },
      })
    } catch (error) {
      return this.missing(copyOf(mediaCopy).missing(label), stateOf(error))
    }
  }

  async #fit(file: string, type: MediaType, known: PictureSize | null): Promise<Picture> {
    const original = { file, contentType: type.contentType }
    const side = this.#options.side()
    if (!side || UNFIT_TYPES.has(type.contentType)) return original
    let print: string
    try {
      const stat = statSync(file)
      print = `${file}\n${stat.size}\n${Math.floor(stat.mtimeMs)}\n${side}`
    } catch {
      return original
    }
    const name = createHash('sha256').update(print).digest('hex').slice(0, 32)
    if (this.#fitted.has(name)) return original
    const out = path.join(this.#options.cacheDir, 'fit', `${name}.webp`)
    if (existsSync(out)) return { file: out, contentType: 'image/webp' }
    let running = this.#fits.get(name)
    if (!running) {
      running = this.#fitNow(file, side, known, out, name).finally(() => this.#fits.delete(name))
      this.#fits.set(name, running)
    }
    return (await running) ?? original
  }

  async #fitNow(file: string, side: number, known: PictureSize | null, out: string, name: string) {
    await this.#turn()
    try {
      const size = known ?? (await this.#shrinker.size(file))
      if (!size || Math.max(size.width, size.height) <= side) {
        this.#fitted.add(name)
        return null
      }
      mkdirSync(path.dirname(out), { recursive: true })
      const part = `${out.slice(0, -5)}.${process.pid}.part.webp`
      if (!(await this.#shrinker.shrink(file, side, part))) {
        rmSync(part, { force: true })
        this.#fitted.add(name)
        return null
      }
      renameSync(part, out)
      return { file: out, contentType: 'image/webp' }
    } finally {
      const next = this.#fitting.shift()
      if (next) next()
      else this.#running--
    }
  }

  async #turn() {
    if (this.#running < FIT_RUNNING) {
      this.#running++
      return
    }
    await new Promise<void>((resolve) => this.#fitting.push(resolve))
  }

  #still(file: string, at: number): Promise<Still> {
    let print: string
    try {
      const stat = statSync(file)
      print = `${file}\n${stat.size}\n${Math.floor(stat.mtimeMs)}\n${at}`
    } catch (error) {
      return Promise.resolve({ state: stateOf(error) })
    }
    const name = createHash('sha256').update(print).digest('hex').slice(0, 32)
    const dir = path.join(this.#options.cacheDir, 'stills')
    const out = path.join(dir, `${name}.jpg`)
    if (existsSync(out)) return Promise.resolve({ file: out })
    const running = this.#grabs.get(out)
    if (running) return running
    const run = this.#grabTo(file, at, dir, out).finally(() => this.#grabs.delete(out))
    this.#grabs.set(out, run)
    return run
  }

  async #grabTo(file: string, at: number, dir: string, out: string): Promise<Still> {
    mkdirSync(dir, { recursive: true })
    const part = `${out.slice(0, -4)}.${process.pid}.part.jpg`
    let grabbed = await this.#grab(file, at, part)
    if (at > 0 && (grabbed === 'bad' || (grabbed === 'late' && !this.#options.forSnapshots)))
      grabbed = await this.#grab(file, 0, part)
    if (grabbed !== 'ok') {
      rmSync(part, { force: true })
      return { state: grabbed === 'late' ? 'late' : 'absent' }
    }
    renameSync(part, out)
    return { file: out }
  }
}

function assetType(mimeType: string, ext: string): MediaType | null {
  const byName = mediaTypeOf(`x${ext}`)
  if (byName) return byName
  if (mimeType.startsWith('video/')) return { kind: 'video', contentType: 'image/jpeg' }
  return null
}
