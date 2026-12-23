import { type ChildProcess, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, realpath, rm } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import path from 'node:path'
import {
  copyOf,
  engineProjectSlug,
  ROOT_ENGINE_DIR,
  shotOfMarker,
  WEB_ENTRY,
  type WebVideo,
  webVideoFrames,
} from '@dfs/contracts'
import { filmBrowser } from '@dfs/plugin-server/render-browser'
import { type ChromePage, openPage } from '../checks/cdp.ts'
import { webCopy } from '../copy/web.ts'
import { loadEdit } from '../edit/store.ts'
import { sandboxBase, serveSandbox } from '../frame-site.ts'
import { readFilm } from '../renders/engine.ts'
import { SandboxPasses, STANDALONE_GRANT } from '../sandbox.ts'
import { decodeSegments, statPublicFile } from '../static.ts'
import { FILM_WAIT_MS, FRAME_WAIT_MS } from './driver.ts'

const say = () => copyOf(webCopy)
const OPEN_TIMEOUT_MS = FILM_WAIT_MS + 50_000
const SHOOT_TIMEOUT_MS = FRAME_WAIT_MS + 10_000
const SAMPLE_RATE = 48_000
const ERROR_LIMIT = 2000
const CHROME_ARGS = [
  '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1',
  '--force-color-profile=srgb',
  '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding',
  '--disable-extensions',
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--disable-accelerated-2d-canvas',
]
export interface FilmMedia {
  src: string
  url: string
  start: number
  duration: number
  from: number
  volume: number
  rate?: number
  fadeIn?: number
  fadeOut?: number
  layer?: string | null
  label?: string
  kind: 'video' | 'audio'
}

export interface FilmSound extends Omit<FilmMedia, 'url' | 'kind' | 'layer' | 'label'> {
  layer?: string | null
  label?: string
  file: string | null
}

export interface MixedSound extends FilmSound {
  file: string
  channels: number | null
}

export interface FilmMark {
  name: string
  time: number
}

export interface FilmOptions {
  engineDir: string
  tempDir: string
  fps?: number | null
  shortSide?: number | null
  pages?: number
  group?: boolean
  signal?: AbortSignal
}

export interface Encoding {
  crf: number
  x264Preset: string
}

export interface RecordOptions {
  output: string
  encoding: Encoding
  from?: number
  to?: number
  sound?: string | null
  scale?: number
  alpha?: boolean
  onPng?: (png: Buffer) => void
  onFrame?: (done: number, total: number) => void
}

function even(value: number) {
  return Math.max(2, Math.round(value / 2) * 2)
}

function reasonOf(error: unknown) {
  return (error instanceof Error ? error.message : String(error)).replace(/^Error: /, '')
}

export function outputSize(video: Pick<WebVideo, 'width' | 'height'>, shortSide: number | null = null) {
  const scale = shortSide === null ? 1 : shortSide / Math.min(video.width, video.height)
  return { scale, width: Math.round(video.width * scale), height: Math.round(video.height * scale) }
}

function tempo(rate: number) {
  const steps: number[] = []
  let left = rate
  while (left < 0.5) {
    steps.push(0.5)
    left /= 0.5
  }
  return left === 1 ? steps : [...steps, left]
}

export function soundArgs(sounds: readonly MixedSound[], seconds: number, output: string) {
  const chains = sounds.map(({ from, duration, start, volume, channels, rate = 1, fadeIn = 0, fadeOut = 0 }, index) =>
    [
      `[${index}:a:0]atrim=start=${from}:duration=${duration * rate}`,
      'asetpts=PTS-STARTPTS',
      `aformat=sample_fmts=fltp:sample_rates=${SAMPLE_RATE}`,
      channels === 1 ? 'pan=stereo|c0=c0|c1=c0' : 'aformat=channel_layouts=stereo',
      ...tempo(rate).map((step) => `atempo=${step}`),
      ...(fadeIn > 0 ? [`afade=t=in:st=0:d=${fadeIn}`] : []),
      ...(fadeOut > 0 ? [`afade=t=out:st=${Math.max(0, duration - fadeOut)}:d=${fadeOut}`] : []),
      `volume=${volume}`,
      `adelay=${Math.round(start * SAMPLE_RATE)}S:all=1[s${index}]`,
    ].join(','),
  )
  const inputs = sounds.map((_, index) => `[s${index}]`).join('')
  const mix = `${inputs}amix=inputs=${sounds.length}:duration=longest:normalize=0,apad,atrim=duration=${seconds}[out]`
  return [
    '-hide_banner',
    '-nostats',
    '-y',
    ...sounds.flatMap(({ file }) => ['-i', file]),
    '-filter_complex',
    [...chains, mix].join(';'),
    '-map',
    '[out]',
    '-c:a',
    'pcm_f32le',
    output,
  ]
}

export function videoArgs(
  {
    fps,
    size,
    sound,
    encoding,
    seconds,
    alpha = false,
  }: Omit<RecordOptions, 'output'> & {
    fps: number
    seconds: number
    size: { width: number; height: number }
  },
  output: string,
) {
  const convert = `scale=${size.width}:${size.height}:flags=lanczos:out_color_matrix=bt709:out_range=tv,format=${alpha ? 'yuva444p10le' : 'yuv420p'}`
  const codec = alpha
    ? ['-c:v', 'prores_ks', '-profile:v', '4444', '-vendor', 'apl0', '-alpha_bits', '16']
    : ['-c:v', 'libx264', '-preset', encoding.x264Preset, '-crf', String(encoding.crf)]
  return [
    '-hide_banner',
    '-nostats',
    '-y',
    ...['-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'png', '-i', 'pipe:0'],
    ...(sound ? ['-i', sound] : []),
    ...['-map', '0:v:0', '-vf', convert],
    ...codec,
    ...['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'],
    ...(sound ? ['-map', '1:a:0', '-c:a', 'aac', '-b:a', '320k', '-t', String(seconds)] : []),
    ...['-movflags', '+faststart', output],
  ]
}

function startFfmpeg(args: string[], stdin: 'pipe' | 'ignore') {
  const child = spawn('ffmpeg', args, { windowsHide: true, stdio: [stdin, 'ignore', 'pipe'] })
  let stderr = ''
  child.stderr?.setEncoding('utf8')
  child.stderr?.on('data', (chunk: string) => {
    stderr = (stderr + chunk).slice(-ERROR_LIMIT)
  })
  const done = new Promise<void>((resolve, reject) => {
    child.once('error', (error: NodeJS.ErrnoException) =>
      reject(new Error(error.code === 'ENOENT' ? say().noFfmpeg : error.message)),
    )
    child.once('close', (code) =>
      code === 0 ? resolve() : reject(new Error(stderr.trim().split('\n').slice(-3).join('\n') || String(code))),
    )
  })
  done.catch(() => {})
  return { child, done }
}

function channelsOf(file: string) {
  return new Promise<number | null>((resolve) => {
    const child = spawn(
      'ffprobe',
      ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=channels', '-of', 'csv=p=0', file],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] },
    )
    let out = ''
    child.stdout.on('data', (chunk) => {
      out += chunk
    })
    child.once('error', () => resolve(null))
    child.once('close', () => resolve(Number.parseInt(out, 10) || 0))
  })
}

export class WebFilm {
  readonly video: WebVideo
  readonly frames: number
  readonly duration: number
  readonly size: { scale: number; width: number; height: number }
  readonly #options: FilmOptions
  readonly #pages: ChromePage[] = []
  readonly #running = new Set<ChildProcess>()
  #server: Server | null = null
  #url = ''
  #media: FilmMedia[] = []
  #marks: FilmMark[] = []
  #outside: string | null = null
  #closed = false

  constructor(video: WebVideo, options: FilmOptions) {
    this.video = { ...video, fps: options.fps ?? video.fps }
    this.frames = webVideoFrames(this.video)
    this.duration = this.frames / this.video.fps
    this.size = outputSize(video, options.shortSide)
    this.#options = options
  }

  static async open(options: FilmOptions) {
    const read = readFilm(options.engineDir)
    if (!read.ok) throw new Error(read.error)
    const edit = await loadEdit(options.engineDir)
    if (!edit.ok) throw new Error(say().brokenEdit(edit.error))
    const film = new WebFilm(read.video, options)
    const abort = () => void film.close()
    options.signal?.addEventListener('abort', abort, { once: true })
    try {
      options.signal?.throwIfAborted()
      await film.#serve()
      await mkdir(options.tempDir, { recursive: true })
      const browser = filmBrowser()
      if (!browser) throw new Error(say().noBrowser)
      await Promise.all(Array.from({ length: options.pages ?? 1 }, () => film.#openPage(browser)))
      return film
    } catch (error) {
      await film.close()
      throw error
    }
  }

  get marks(): readonly FilmMark[] {
    return this.#marks
  }

  get page() {
    const [page] = this.#pages
    if (!page) throw new Error(say().pageFailed(''))
    return page
  }

  spans() {
    const marks = this.#marks
      .flatMap(({ name, time }) => {
        const shot = shotOfMarker(name)
        return shot ? [{ name: shot, start: time }] : []
      })
      .sort((a, b) => a.start - b.start)
    return marks.map((mark, index) => ({
      ...mark,
      end: marks[index + 1]?.start ?? this.duration,
      kind: 'marker' as const,
    }))
  }

  async #serve() {
    const engineDir = await realpath(this.#options.engineDir)
    const passes = new SandboxPasses(() => 0)
    const { pass } = passes.issue(null, STANDALONE_GRANT)
    const base = `/${randomBytes(18).toString('base64url')}/`
    const modules = await realpath(path.join(engineDir, 'node_modules')).then(path.dirname, () => undefined)
    const project = { engine: 'web' as const, dir: ROOT_ENGINE_DIR }
    const server = createServer((req, res) => {
      const url = req.url ?? '/'
      if (!url.startsWith(base)) {
        res.writeHead(404).end()
        return
      }
      serveSandbox(req, res, url.slice(base.length - 1), {
        base,
        repoDir: engineDir,
        passes,
        modules,
        fps: this.#options.fps,
        find: (slug) => (slug === engineProjectSlug(ROOT_ENGINE_DIR) ? project : null),
      }).catch(() => {
        if (!res.headersSent) res.writeHead(500)
        res.end()
      })
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    this.#server = server
    const address = server.address()
    const port = typeof address === 'object' && address ? address.port : 0
    this.#url = `http://127.0.0.1:${port}${sandboxBase(base, STANDALONE_GRANT, pass, ROOT_ENGINE_DIR)}`
  }

  async #openPage(browser: string) {
    const { tempDir, group } = this.#options
    const { width, height } = this.video
    const scale = Math.max(1, this.size.scale)
    const page = await openPage(browser, tempDir, { width, height }, { args: CHROME_ARGS, group, scale }).catch(
      (error) => {
        throw new Error(say().pageFailed(reasonOf(error)))
      },
    )
    this.#pages.push(page)
    if (this.#closed) return page.close()
    page.on('Fetch.requestPaused', (params) => {
      const { requestId, request } = params as { requestId: string; request: { url: string } }
      const inside = request.url.startsWith(this.#url)
      if (!inside) this.#outside = request.url
      void page
        .send(inside ? 'Fetch.continueRequest' : 'Fetch.failRequest', {
          requestId,
          ...(inside ? {} : { errorReason: 'BlockedByClient' }),
        })
        .catch(() => {})
    })
    try {
      await page.send('Fetch.enable', { patterns: [{ urlPattern: '*', resourceType: 'Document' }] })
      await page.send('Page.navigate', { url: this.#url + WEB_ENTRY })
      const facts = await page.evaluate<{ media: FilmMedia[]; marks: FilmMark[] }>(
        `(async () => {
          while (!window.__dfsFilm) await new Promise((resolve) => setTimeout(resolve, 10))
          window.postMessage({ source: 'dfs-host', type: 'media', files: [], versions: {}, original: true }, '*')
          return window.__dfsFilm.open()
        })()`,
        OPEN_TIMEOUT_MS,
      )
      this.#media = facts.media
      this.#marks = facts.marks
    } catch (error) {
      if (this.#outside) throw new Error(say().outside(this.#outside))
      const reason = reasonOf(error)
      const report = page.lastReport
      throw new Error(say().pageFailed(report && !reason.includes(report) ? `${reason}\n${report}` : reason))
    }
  }

  async pose(frame: number, page = this.page) {
    try {
      await page.evaluate(`window.__dfsFilm.shoot(${frame})`, SHOOT_TIMEOUT_MS)
    } catch (error) {
      throw new Error(this.#outside ? say().outside(this.#outside) : say().captureFailed(frame, reasonOf(error)))
    }
  }

  async shoot(frame: number, page = this.page, scale = 1) {
    await this.pose(frame, page)
    const { data } = await page.send<{ data: string }>('Page.captureScreenshot', {
      format: 'png',
      optimizeForSpeed: true,
      ...(scale === 1 ? {} : { clip: { x: 0, y: 0, width: this.video.width, height: this.video.height, scale } }),
    })
    return Buffer.from(data, 'base64')
  }

  async sounds(): Promise<FilmSound[]> {
    return Promise.all(
      this.#media
        .filter(({ volume }) => volume > 0)
        .map(async ({ url, kind: _, ...media }) => {
          const inside = url.startsWith(this.#url) ? url.slice(this.#url.length).split(/[?#]/, 1)[0] : null
          const found = inside && decodeSegments(inside) ? await statPublicFile(this.#options.engineDir, inside) : null
          return { ...media, file: found?.ok ? found.source.file : null }
        }),
    )
  }

  async mix(output: string): Promise<string | null> {
    const sounds: MixedSound[] = []
    for (const { file, ...sound } of await this.sounds()) {
      if (!file) throw new Error(say().soundOutside(sound.src))
      const channels = await channelsOf(file)
      if (channels !== 0) sounds.push({ ...sound, file, channels })
    }
    if (!sounds.length) return null
    const { done } = this.#ffmpeg(soundArgs(sounds, this.duration, output), 'ignore')
    await done.catch((error) => {
      throw new Error(say().soundFailed(reasonOf(error)))
    })
    return output
  }

  async cutSound(input: string, from: number, to: number, output: string) {
    const { done } = this.#ffmpeg(
      ['-hide_banner', '-nostats', '-y', '-ss', String(from), '-t', String(to - from), '-i', input, output],
      'ignore',
    )
    await done.catch((error) => {
      throw new Error(say().soundFailed(reasonOf(error)))
    })
    return output
  }

  #ffmpeg(args: string[], stdin: 'pipe' | 'ignore') {
    this.#options.signal?.throwIfAborted()
    const started = startFfmpeg(args, stdin)
    this.#running.add(started.child)
    started.child.once('close', () => this.#running.delete(started.child))
    return started
  }

  async record({
    output,
    encoding,
    from = 0,
    to = this.frames,
    sound = null,
    scale = 1,
    alpha = false,
    onPng,
    onFrame,
  }: RecordOptions) {
    const total = to - from
    const { fps } = this.video
    const size =
      scale === 1 ? this.size : { width: even(this.size.width * scale), height: even(this.size.height * scale) }
    const args = videoArgs({ fps, size, encoding, sound, seconds: total / fps, alpha }, output)
    const { child, done } = this.#ffmpeg(args, 'pipe')
    const { stdin } = child
    if (!stdin) throw new Error(say().encodeFailed(''))
    let broken = false
    stdin.on('error', () => {
      broken = true
    })
    const shots = new Map<number, Promise<Buffer>>()
    const lanes = this.#pages.map(() => Promise.resolve())
    const ahead = this.#pages.length * 2
    let queued = from
    const queue = () => {
      while (queued < to && shots.size < ahead) {
        const frame = queued++
        const lane = (frame - from) % lanes.length
        const page = this.#pages[lane] as ChromePage
        const shot = (lanes[lane] as Promise<void>).then(() => this.shoot(frame, page, scale))
        shot.catch(() => {})
        lanes[lane] = shot.then(() => {})
        lanes[lane]?.catch(() => {})
        shots.set(frame, shot)
      }
    }
    try {
      for (let frame = from; frame < to; frame++) {
        queue()
        const png = await (shots.get(frame) as Promise<Buffer>)
        shots.delete(frame)
        if (broken) break
        onPng?.(png)
        if (!stdin.write(png)) await Promise.race([once(stdin, 'drain'), done])
        onFrame?.(frame - from + 1, total)
      }
    } catch (error) {
      child.kill('SIGKILL')
      throw error
    }
    stdin.end()
    await done.catch((error) => {
      throw new Error(say().encodeFailed(reasonOf(error)))
    })
  }

  async show(ids: readonly string[] | null, { page = false, plain = false } = {}) {
    const given = JSON.stringify([ids, page, plain]).slice(1, -1)
    const color = ids && !page ? { color: { r: 0, g: 0, b: 0, a: 0 } } : {}
    await Promise.all(
      this.#pages.map(async (each) => {
        await each.send('Emulation.setDefaultBackgroundColorOverride', color)
        await each.evaluate(`window.__dfsFilm.only(${given})`)
      }),
    )
  }

  async textBox(id: string) {
    return this.page.evaluate<{ x: number; y: number; width: number; height: number } | null>(
      `(() => {
        const text = document.querySelector('[data-dfs-layer="${id}"] > span')
        const { x, y, width, height } = text?.getBoundingClientRect() ?? {}
        return width > 0 && height > 0 ? { x, y, width, height } : null
      })()`,
    )
  }

  async naturalSize(src: string, kind: 'video' | 'image') {
    return this.page.evaluate<{ width: number; height: number } | null>(
      `new Promise((resolve) => {
        const kind = ${JSON.stringify(kind)}
        const element = document.createElement(kind === 'video' ? 'video' : 'img')
        const done = () => {
          const width = element.videoWidth ?? element.naturalWidth
          const height = element.videoHeight ?? element.naturalHeight
          resolve(width && height ? { width, height } : null)
          element.removeAttribute('src')
        }
        element.addEventListener(kind === 'video' ? 'loadedmetadata' : 'load', done, { once: true })
        element.addEventListener('error', () => resolve(null), { once: true })
        element.preload = 'metadata'
        element.src = ${JSON.stringify(src)}
      })`,
    )
  }

  async close() {
    this.#closed = true
    for (const child of this.#running) child.kill('SIGKILL')
    await Promise.all(this.#pages.splice(0).map((page) => page.close()))
    const server = this.#server
    this.#server = null
    server?.closeAllConnections()
    server?.close()
  }
}

export async function filmStills(engineDir: string, seconds: readonly number[], tempDir: string) {
  const film = await WebFilm.open({ engineDir, tempDir })
  try {
    const pngs: Uint8Array[] = []
    for (const at of seconds) {
      if (at >= film.duration) throw new Error(say().past(at, film.duration))
      const frame = Math.min(film.frames - 1, Math.floor(at * film.video.fps + 1e-6))
      pngs.push(new Uint8Array(await film.shoot(frame)))
    }
    return pngs
  } finally {
    await film.close()
    await rm(tempDir, { recursive: true, force: true }).catch(() => {})
  }
}
