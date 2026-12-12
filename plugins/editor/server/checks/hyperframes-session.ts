import { existsSync } from 'node:fs'
import { mkdir, readFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { createRequire } from 'node:module'
import path from 'node:path'
import { shotOfMarker } from '@dfs/contracts'
import { killChildTree, spawnCommand } from '@dfs/contracts/process'
import { agentCopy } from '@dfs/plugin-server/agent-language'
import { checksText } from '../agent-text/checks.ts'
import { MEASURE_SOURCE } from '../frames/probe.ts'
import { GUARD_FILE, preparePage, RUNTIME_FILE } from '../hyperframes-page.ts'
import { hyperframesCommand, hyperframesRoot } from '../renders/engine.ts'
import { HYPERFRAMES_ENV } from '../renders/engine-args.ts'
import { sendFile, statPublicFile } from '../static.ts'
import { type ChromePage, openPage } from './cdp.ts'
import {
  type CaptureRequest,
  CheckFailure,
  type CheckSession,
  type ClipList,
  failureText,
  LAYOUT_SECONDS,
} from './session.ts'
import type { AudioClip, ChunkCapture, CodeSpan, Discovery, LayoutSample } from './types.ts'

const say = () => agentCopy(checksText)

const RUNTIME_SCRIPT = createRequire(import.meta.url).resolve('@hyperframes/core/runtime')
const OUTPUT_LIMIT = 64 * 1024
const READY_TIMEOUT_MS = 45_000
const COMMAND_TIMEOUT_MS = 60_000
const ENTRY = 'index.html'

const PAGE_PROBE = `(function () {
  window.__dfsTimeline = null
  window.addEventListener('message', function (event) {
    var data = event.data
    if (data && data.source === 'hf-preview' && data.type === 'timeline') window.__dfsTimeline = data
  })
  window.__dfsMeasure = ${MEASURE_SOURCE}
})()
`

const sampleScript = () => `async function (times) {
  var root = document.querySelector('[data-composition-id]')
  if (!root) throw new Error(${JSON.stringify(say().k101)})
  var out = []
  for (var i = 0; i < times.length; i++) {
    await window.__player.renderSeek(times[i])
    await new Promise(function (resolve) { requestAnimationFrame(function () { requestAnimationFrame(resolve) }) })
    var sample = window.__dfsMeasure(root, root.getBoundingClientRect())
    sample.t = times[i]
    out.push(sample)
  }
  return out
}`

const factsScript = () => `(async function () {
  var started = Date.now()
  while (!window.__playerReady) {
    if (Date.now() - started > ${READY_TIMEOUT_MS}) throw new Error(${JSON.stringify(say().k100(READY_TIMEOUT_MS / 1000))})
    await new Promise(function (resolve) { setTimeout(resolve, 50) })
  }
  if (document.fonts && document.fonts.ready) await document.fonts.ready
  var waited = Date.now()
  while (!window.__dfsTimeline && Date.now() - waited < 3000) await new Promise(function (resolve) { setTimeout(resolve, 50) })
  var root = document.querySelector('[data-composition-id]')
  var rootId = root ? root.getAttribute('data-composition-id') : null
  var timeline = rootId && window.__timelines ? window.__timelines[rootId] : null
  var labels = timeline && timeline.labels ? timeline.labels : {}
  var info = window.__dfsTimeline
  var muted = Array.prototype.map.call(document.querySelectorAll('video, audio'), function (el) {
    return { id: el.id || null, src: el.getAttribute('src'), muted: el.muted || el.hasAttribute('muted') }
  })
  return {
    duration: window.__player.getDuration(),
    labels: labels,
    width: info ? info.compositionWidth : null,
    height: info ? info.compositionHeight : null,
    fps: info && info.fps ? info.fps.numerator / info.fps.denominator : null,
    scenes: info && Array.isArray(info.scenes) ? info.scenes : [],
    media: muted
  }
})()`

interface PageFacts {
  duration: number
  labels: Record<string, number>
  width: number | null
  height: number | null
  fps: number | null
  scenes: { id?: unknown; start?: unknown; duration?: unknown }[]
  media: { id: string | null; src: string | null; muted: boolean }[]
}

interface TimelineRow {
  id?: unknown
  kind?: unknown
  src?: unknown
  absStart?: unknown
  absEnd?: unknown
  mediaStart?: unknown
  volume?: unknown
  playbackRate?: unknown
  lanes?: unknown
  muted?: unknown
}

export interface CommandResult {
  code: number | null
  stdout: string
  stderr: string
  timedOut: boolean
  aborted: boolean
}

export function runCommand(
  command: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv; timeoutMs: number; signal?: AbortSignal },
) {
  return new Promise<CommandResult>((resolve) => {
    const [file, ...args] = command
    const child = spawnCommand(file as string, args, {
      cwd: options.cwd,
      env: options.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      group: true,
    })
    let stdout = ''
    let stderr = ''
    let timedOut = false
    let aborted = false
    const keep = (current: string, chunk: Buffer) => (current + chunk.toString()).slice(-OUTPUT_LIMIT)
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout = keep(stdout, chunk)
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr = keep(stderr, chunk)
    })
    const kill = () => {
      killChildTree(child, 'SIGKILL')
    }
    const timer = setTimeout(() => {
      timedOut = true
      kill()
    }, options.timeoutMs)
    const abort = () => {
      aborted = true
      kill()
    }
    options.signal?.addEventListener('abort', abort, { once: true })
    const done = (code: number | null) => {
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', abort)
      resolve({ code, stdout, stderr, timedOut, aborted })
    }
    child.on('error', (error) => {
      stderr += error.message
      done(null)
    })
    child.on('close', done)
  })
}

function lastLines(text: string, count = 3) {
  return text.trim().split('\n').filter(Boolean).slice(-count).join('\n')
}

function number(value: unknown, fallback: number) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

export function markerSpans(labels: Record<string, unknown>, duration: number): CodeSpan[] {
  const marks = Object.entries(labels)
    .flatMap(([name, at]) => {
      const shot = shotOfMarker(name)
      return shot && typeof at === 'number' && Number.isFinite(at) ? [{ name: shot, at }] : []
    })
    .sort((a, b) => a.at - b.at)
  return marks.map((mark, index) => ({
    name: mark.name,
    start: mark.at,
    end: marks[index + 1]?.at ?? duration,
    kind: 'marker' as const,
  }))
}

export function sceneSpans(scenes: PageFacts['scenes']): CodeSpan[] {
  return scenes.flatMap((scene) => {
    const start = number(scene.start, Number.NaN)
    const length = number(scene.duration, Number.NaN)
    if (typeof scene.id !== 'string' || !scene.id || scene.id === 'captions') return []
    if (!Number.isFinite(start) || !Number.isFinite(length) || length <= 0) return []
    return [{ name: scene.id, start, end: start + length, kind: 'segment' as const }]
  })
}

export function timelineRows(stdout: string): TimelineRow[] {
  const at = stdout.search(/^\{/m)
  if (at < 0) return []
  try {
    const parsed = JSON.parse(stdout.slice(at)) as { timeline?: { tracks?: { rows?: unknown }[] } }
    return (parsed.timeline?.tracks ?? []).flatMap((track) =>
      Array.isArray(track.rows) ? (track.rows as TimelineRow[]) : [],
    )
  } catch {
    return []
  }
}

export async function rowClips(
  rows: readonly TimelineRow[],
  engineDir: string,
  media: PageFacts['media'],
): Promise<ClipList> {
  const clips: AudioClip[] = []
  const notes = new Set<string>()
  for (const [index, row] of rows.entries()) {
    if (row.kind !== 'audio' && row.kind !== 'video') continue
    const src = typeof row.src === 'string' ? row.src : null
    const id = typeof row.id === 'string' ? row.id : null
    const element = media.find((entry) => (id && entry.id === id) || (src && entry.src === src))
    if (row.kind === 'video' && (row.muted === true || element?.muted)) continue
    if (!src) continue
    const label = id ? say().k99(id, src) : src
    const found = /^[a-z]+:/i.test(src) ? null : await statPublicFile(engineDir, src.replace(/^\.?\//, ''))
    if (!found?.ok) notes.add(say().k98(label))
    if (Array.isArray(row.lanes) && row.lanes.length) notes.add(say().k97(label))
    clips.push({
      key: id ?? `${src}@${index}`,
      label,
      file: found?.ok ? found.source.file : null,
      start: number(row.absStart, 0),
      end: number(row.absEnd, 0),
      mediaStart: number(row.mediaStart, 0),
      rate: number(row.playbackRate, 1) || 1,
      volume: number(row.volume, 1),
    })
  }
  return { clips: clips.filter((clip) => clip.end > clip.start), notes: [...notes] }
}

export class HyperframesSession implements CheckSession {
  readonly label: string
  readonly #engineDir: string
  readonly #tempDir: string
  #command: string[] | null = null
  #server: Server | null = null
  #page: ChromePage | null = null
  #facts: PageFacts | null = null
  #rows: Promise<TimelineRow[]> | null = null

  constructor(engineDir: string, tempDir: string, label: string) {
    this.#engineDir = engineDir
    this.#tempDir = tempDir
    this.label = label
  }

  #env() {
    return { ...process.env, ...HYPERFRAMES_ENV, TMPDIR: this.#tempDir }
  }

  async #run(args: string[], timeoutMs: number, signal?: AbortSignal) {
    const command = this.#command
    if (!command) throw new CheckFailure(say().k96)
    return runCommand([...command, ...args], { cwd: this.#engineDir, env: this.#env(), timeoutMs, signal })
  }

  async #serve(req: IncomingMessage, res: ServerResponse) {
    const pathname = decodeURI(new URL(req.url ?? '/', 'http://localhost').pathname)
    if (pathname === '/' || pathname === `/${ENTRY}`) {
      const source = await readFile(path.join(this.#engineDir, ENTRY), 'utf8')
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(preparePage(source, '/'))
      return
    }
    if (pathname === `/${GUARD_FILE}`) {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(PAGE_PROBE)
      return
    }
    if (pathname === `/${RUNTIME_FILE}`) return sendFile(req, res, RUNTIME_SCRIPT)
    const found = await statPublicFile(this.#engineDir, (req.url ?? '/').split('?')[0]?.slice(1) ?? '')
    if (!found.ok) {
      res.writeHead(found.status)
      res.end()
      return
    }
    return sendFile(req, res, found.source.file)
  }

  async #startServer() {
    const server = createServer((req, res) => {
      this.#serve(req, res).catch(() => {
        if (!res.headersSent) res.writeHead(500)
        res.end()
      })
    })
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => resolve())
    })
    this.#server = server
    const address = server.address()
    if (!address || typeof address === 'string') throw new CheckFailure(say().k95)
    return `http://127.0.0.1:${address.port}/`
  }

  async #browser(signal: AbortSignal) {
    const ran = await this.#run(['browser', 'path'], COMMAND_TIMEOUT_MS, signal)
    const line = ran.stdout
      .trim()
      .split('\n')
      .map((entry) => entry.trim())
      .reverse()
      .find((entry) => entry.startsWith('/') && existsSync(entry))
    if (!line) throw new CheckFailure(say().k269(say().k94(lastLines(ran.stderr || ran.stdout))))
    return line
  }

  async discover(signal: AbortSignal): Promise<Discovery> {
    const command = hyperframesCommand(this.#engineDir)
    if (!command.ok) throw new CheckFailure(command.message)
    this.#command = command.command
    await mkdir(this.#tempDir, { recursive: true })
    const root = hyperframesRoot(this.#engineDir)
    if (!root) throw new CheckFailure(say().k93)
    this.#rows = this.#run(['timeline', '--json'], COMMAND_TIMEOUT_MS, signal).then((ran) => timelineRows(ran.stdout))
    const executable = await this.#browser(signal)
    const url = await this.#startServer()
    const page = await openPage(executable, this.#tempDir, { width: root.width, height: root.height }).catch(
      (error: unknown) => {
        throw new CheckFailure(say().k269(failureText(error)))
      },
    )
    this.#page = page
    const facts = await this.#open(page, url)
    this.#facts = facts
    const duration = number(facts.duration, 0)
    if (duration <= 0) throw new CheckFailure(say().k92)
    const fps = number(facts.fps, root.fps) || root.fps
    const markers = markerSpans(facts.labels ?? {}, duration)
    return {
      width: number(facts.width, root.width),
      height: number(facts.height, root.height),
      fps,
      duration,
      frames: Math.round(duration * fps),
      spans: markers.length ? markers : sceneSpans(facts.scenes ?? []),
    }
  }

  async #open(page: ChromePage, url: string) {
    let started = Date.now()
    const waited = () => Math.round((Date.now() - started) / 1000)
    try {
      const opened = await page.send<{ errorText?: string }>('Page.navigate', { url })
      if (opened.errorText) throw new Error(opened.errorText)
    } catch (error) {
      throw new CheckFailure(say().k270(waited(), failureText(error)))
    }
    started = Date.now()
    try {
      return await page.evaluate<PageFacts>(factsScript(), READY_TIMEOUT_MS + 10_000)
    } catch (error) {
      throw new CheckFailure(say().k271(waited(), failureText(error), page.lastReport ?? say().k272))
    }
  }

  async #layout(from: number, to: number, timeoutMs: number): Promise<LayoutSample[]> {
    const page = this.#page
    if (!page) throw new CheckFailure(say().k90)
    const times: number[] = []
    for (let t = Math.ceil(from / LAYOUT_SECONDS - 1e-6) * LAYOUT_SECONDS; t < to - 1e-6; t += LAYOUT_SECONDS)
      times.push(Math.round(t * 1000) / 1000)
    if (!times.length) return []
    try {
      return await page.evaluate<LayoutSample[]>(`(${sampleScript()})(${JSON.stringify(times)})`, timeoutMs)
    } catch (error) {
      throw new CheckFailure(say().k89(failureText(error)))
    }
  }

  async #render(from: number, to: number, output: string, timeoutMs: number, signal: AbortSignal) {
    const ran = await this.#run(
      [
        'render',
        this.#engineDir,
        '--output',
        output,
        '--format',
        'mp4',
        '--quality',
        'draft',
        '--start',
        String(Math.round(from * 1000) / 1000),
        '--end',
        String(Math.round(to * 1000) / 1000),
      ],
      timeoutMs,
      signal,
    )
    if (ran.aborted) throw new CheckFailure(say().k88)
    if (ran.timedOut) throw new CheckFailure(say().k87(Math.round(timeoutMs / 1000)))
    if (ran.code !== 0 || !existsSync(output))
      throw new CheckFailure(say().k86(ran.code, lastLines(ran.stderr || ran.stdout)))
    return output
  }

  async capture({ chunk, index, needs, dir, signal, timeoutMs }: CaptureRequest): Promise<ChunkCapture> {
    const started = Date.now()
    const layout = needs.layout ? await this.#layout(chunk.from, chunk.to, timeoutMs) : []
    const left = Math.max(1000, timeoutMs - (Date.now() - started))
    const rendered =
      needs.video || needs.audio
        ? await this.#render(chunk.from, chunk.to, path.join(dir, `chunk-${index}.mp4`), left, signal)
        : null
    return {
      from: chunk.from,
      to: chunk.to,
      video: needs.video ? rendered : null,
      audio: needs.audio ? rendered : null,
      layout,
    }
  }

  async clips(): Promise<ClipList> {
    const rows = (await this.#rows?.catch(() => [])) ?? []
    return rowClips(rows, this.#engineDir, this.#facts?.media ?? [])
  }

  async close() {
    await this.#page?.close()
    this.#page = null
    const server = this.#server
    this.#server = null
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()))
  }
}
