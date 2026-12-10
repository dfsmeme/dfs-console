import { mkdirSync, realpathSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { copyOf } from '@dfs/contracts'
import { frameWorkerCopy } from '../copy/frames/worker.ts'
import { bundleProblems, problemsFromMessage } from './bundle-problems.ts'
import { type ProbeFrame, parseProbeLog, probeEnv } from './probe.ts'
import type {
  BundleRequest,
  CheckCapture,
  CheckRenderRequest,
  CheckSpansRequest,
  CompositionInfo,
  CompositionRequest,
  FrameOutcome,
  StillsRequest,
  WorkerFailure,
  WorkerMessage,
  WorkerReply,
  WorkerRequest,
} from './protocol.ts'
import { describeTarget, frameOf, pickComposition, stillScale, stillSize } from './targets.ts'

interface Browser {
  close(options: { silent: boolean }): Promise<void>
}

interface VideoConfig {
  id: string
  width: number
  height: number
  fps: number
  durationInFrames: number
}

interface WebpackCompiler {
  options: { cache?: unknown }
  hooks: { done: { tap(name: string, callback: (stats: { compilation: { errors: unknown[] } }) => void): void } }
}

interface WebpackConfig {
  plugins?: unknown[]
  entry?: unknown
}

interface BrowserLog {
  text: string
}

interface CheckOptions {
  serveUrl: string
  composition: VideoConfig
  puppeteerInstance: Browser
  inputProps: object
  envVariables: Record<string, string>
  onBrowserLog: (log: BrowserLog) => void
  timeoutInMilliseconds: number
  logLevel: 'error'
}

interface Bundler {
  bundle(options: {
    entryPoint: string
    outDir: string
    publicDir: string
    rootDir: string
    enableCaching: boolean
    symlinkPublicDir: boolean
    onProgress: () => void
    webpackOverride: (config: WebpackConfig) => WebpackConfig
  }): Promise<string>
}

interface Renderer {
  openBrowser(browser: 'chrome', options: { browserExecutable: null; logLevel: 'error' }): Promise<Browser>
  getCompositions(
    serveUrl: string,
    options: { puppeteerInstance: Browser; inputProps: object; logLevel: 'error'; timeoutInMilliseconds: number },
  ): Promise<VideoConfig[]>
  selectComposition(options: {
    serveUrl: string
    id: string
    puppeteerInstance: Browser
    inputProps: object
    logLevel: 'error'
    timeoutInMilliseconds: number
  }): Promise<VideoConfig>
  renderStill(options: {
    serveUrl: string
    composition: VideoConfig
    frame: number
    output: null
    imageFormat: 'jpeg'
    jpegQuality: number
    scale: number
    puppeteerInstance: Browser
    inputProps: object
    timeoutInMilliseconds: number
    overwrite: boolean
    logLevel: 'error'
  }): Promise<{ buffer: Buffer | null }>
  renderFrames(
    options: CheckOptions & {
      frames: number[]
      imageFormat: 'none'
      outputDir: null
      onStart: () => void
      onFrameUpdate: () => void
    },
  ): Promise<unknown>
  renderMedia(
    options: CheckOptions & {
      codec: 'h264' | 'wav'
      outputLocation: string
      separateAudioTo: string | null
      frameRange: [number, number]
      scale: number
      imageFormat: 'jpeg' | 'none'
      crf: number | null
      x264Preset: 'ultrafast' | null
      overwrite: boolean
    },
  ): Promise<unknown>
}

interface Remotion {
  bundler: Bundler
  renderer: Renderer
}

class Failure extends Error {
  readonly failure: WorkerFailure

  constructor(failure: WorkerFailure) {
    super(failure.message)
    this.failure = failure
  }
}

const BROWSER_CLOSE_MS = 5000
const WATCHDOG_MARGIN_MS = 5000
const BROWSER_GONE =
  /target closed|session closed|browser has disconnected|browser closed|protocol error|connection closed/i
const MISSING_REMOTION = (): string => copyOf(frameWorkerCopy).noBundler

const remotionDir = process.argv[2] ?? process.cwd()
let remotion: Remotion | null = null
let browser: Browser | null = null

function loadRemotion(): Remotion {
  if (remotion) return remotion
  const anchors = [
    path.join(remotionDir, 'node_modules', '@remotion', 'cli', 'package.json'),
    path.join(remotionDir, 'package.json'),
  ]
  for (const anchor of anchors) {
    try {
      const load = createRequire(realpathSync(anchor))
      remotion = { bundler: load('@remotion/bundler') as Bundler, renderer: load('@remotion/renderer') as Renderer }
      return remotion
    } catch {}
  }
  throw new Failure({ kind: 'dependencies', message: MISSING_REMOTION() })
}

function messageOf(error: unknown) {
  if (error instanceof Error) return error.message
  return String(error)
}

function describeRenderError(error: unknown) {
  const message = messageOf(error).split('\n')[0] ?? ''
  const frames = (error as { symbolicatedStackFrames?: unknown })?.symbolicatedStackFrames
  const first = Array.isArray(frames)
    ? (frames as { originalFileName?: string | null; originalLineNumber?: number | null }[]).find(
        (frame) => frame.originalFileName && !frame.originalFileName.includes('node_modules'),
      )
    : undefined
  if (!first?.originalFileName) return message
  const file = first.originalFileName.replace(/^webpack:\/\/[^/]*\//, '').replace(/^\.\//, '')
  return copyOf(frameWorkerCopy).messageAt(
    message,
    file,
    first.originalLineNumber ? `:${first.originalLineNumber}` : '',
  )
}

function withTimeout<T>(work: Promise<T>, ms: number, message: string) {
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms)
  })
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer))
}

async function closeBrowser() {
  const open = browser
  browser = null
  if (!open) return
  try {
    await withTimeout(open.close({ silent: true }), BROWSER_CLOSE_MS, 'browser close timeout')
  } catch {
    process.exit(1)
  }
}

async function ensureBrowser() {
  if (browser) return browser
  const { renderer } = loadRemotion()
  try {
    browser = await renderer.openBrowser('chrome', { browserExecutable: null, logLevel: 'error' })
  } catch (error) {
    throw new Failure({ kind: 'render', message: copyOf(frameWorkerCopy).noBrowser(messageOf(error)) })
  }
  return browser
}

class WebpackCacheDirectory {
  readonly dir: string

  constructor(dir: string) {
    this.dir = dir
  }

  apply(compiler: WebpackCompiler) {
    const cache = compiler.options.cache
    if (cache && typeof cache === 'object') (cache as { cacheDirectory?: string }).cacheDirectory = this.dir
  }
}

class CaptureErrors {
  errors: unknown[] = []

  apply(compiler: WebpackCompiler) {
    compiler.hooks.done.tap('dfs-capture-errors', (stats) => {
      this.errors = [...stats.compilation.errors]
    })
  }
}

function withProbe(entry: unknown, probeFile: string | null) {
  if (!probeFile) return entry
  if (Array.isArray(entry)) return [probeFile, ...entry]
  if (typeof entry === 'string') return [probeFile, entry]
  return entry
}

async function bundle(request: BundleRequest) {
  const { bundler } = loadRemotion()
  rmSync(request.outDir, { recursive: true, force: true })
  mkdirSync(path.dirname(request.outDir), { recursive: true })
  const capture = new CaptureErrors()
  const cacheDirectory = new WebpackCacheDirectory(request.webpackCacheDir)
  try {
    await bundler.bundle({
      entryPoint: request.entryFile,
      outDir: request.outDir,
      publicDir: request.publicDir,
      rootDir: request.remotionDir,
      enableCaching: true,
      symlinkPublicDir: true,
      onProgress: () => {},
      webpackOverride: (config) => ({
        ...config,
        entry: withProbe(config.entry, request.probeFile),
        plugins: [...(config.plugins ?? []), cacheDirectory, capture],
      }),
    })
  } catch (error) {
    rmSync(request.outDir, { recursive: true, force: true })
    const problems = capture.errors.length
      ? bundleProblems(capture.errors, request.remotionDir)
      : problemsFromMessage(messageOf(error), request.remotionDir)
    throw new Failure({ kind: 'bundle', message: copyOf(frameWorkerCopy).bundleFailed, problems })
  } finally {
    process.chdir(remotionDir)
  }
  await closeBrowser()
  return { ok: true as const }
}

function toInfo(config: VideoConfig): CompositionInfo {
  return {
    id: config.id,
    width: config.width,
    height: config.height,
    fps: config.fps,
    durationInFrames: config.durationInFrames,
  }
}

async function compositions(serveUrl: string, timeoutMs: number) {
  const { renderer } = loadRemotion()
  const opened = await ensureBrowser()
  try {
    const list = await withTimeout(
      renderer.getCompositions(serveUrl, {
        puppeteerInstance: opened,
        inputProps: {},
        logLevel: 'error',
        timeoutInMilliseconds: timeoutMs,
      }),
      timeoutMs + WATCHDOG_MARGIN_MS,
      copyOf(frameWorkerCopy).listTimeout(timeoutMs / 1000),
    )
    return list.map(toInfo)
  } catch (error) {
    if (
      BROWSER_GONE.test(messageOf(error)) ||
      messageOf(error) === copyOf(frameWorkerCopy).listTimeout(timeoutMs / 1000)
    )
      await closeBrowser()
    throw new Failure({ kind: 'render', message: copyOf(frameWorkerCopy).listFailed(describeRenderError(error)) })
  }
}

const UNKNOWN_COMPOSITION = /could not find composition with id/i

async function pickId(request: CompositionRequest) {
  const listed = await compositions(request.serveUrl, request.frameTimeoutMs)
  const picked = pickComposition(
    listed.map((item) => item.id),
    request.composition,
  )
  if (!picked.ok) throw new Failure({ kind: 'composition', message: picked.message })
  return picked.id
}

async function selectComposition(request: CompositionRequest) {
  const { renderer } = loadRemotion()
  const id = request.composition ?? (await pickId(request))
  const opened = await ensureBrowser()
  try {
    return await withTimeout(
      renderer.selectComposition({
        serveUrl: request.serveUrl,
        id,
        puppeteerInstance: opened,
        inputProps: {},
        logLevel: 'error',
        timeoutInMilliseconds: request.frameTimeoutMs,
      }),
      request.frameTimeoutMs + WATCHDOG_MARGIN_MS,
      copyOf(frameWorkerCopy).readTimeout(id, request.frameTimeoutMs / 1000),
    )
  } catch (error) {
    if (UNKNOWN_COMPOSITION.test(messageOf(error))) await pickId(request)
    await closeBrowser()
    throw new Failure({ kind: 'render', message: copyOf(frameWorkerCopy).readFailed(id, describeRenderError(error)) })
  }
}

async function renderFrame(request: StillsRequest, config: VideoConfig, frame: number) {
  const { renderer } = loadRemotion()
  const opened = await ensureBrowser()
  const scale = stillScale(config, request.maxSide)
  const seconds = request.frameTimeoutMs / 1000
  try {
    const { buffer } = await withTimeout(
      renderer.renderStill({
        serveUrl: request.serveUrl,
        composition: config,
        frame,
        output: null,
        imageFormat: 'jpeg',
        jpegQuality: request.jpegQuality,
        scale,
        puppeteerInstance: opened,
        inputProps: {},
        timeoutInMilliseconds: request.frameTimeoutMs,
        overwrite: true,
        logLevel: 'error',
      }),
      request.frameTimeoutMs + WATCHDOG_MARGIN_MS,
      copyOf(frameWorkerCopy).renderTimeout(seconds),
    )
    if (!buffer) return { ok: false as const, error: copyOf(frameWorkerCopy).noImage }
    return { ok: true as const, jpeg: new Uint8Array(buffer), ...stillSize(config, scale) }
  } catch (error) {
    const message = messageOf(error)
    if (BROWSER_GONE.test(message) || message.includes(copyOf(frameWorkerCopy).over(seconds))) await closeBrowser()
    return { ok: false as const, error: describeRenderError(error) }
  }
}

async function stills(request: StillsRequest) {
  const config = await selectComposition(request)
  const info = toInfo(config)
  const rendered = new Map<number, Awaited<ReturnType<typeof renderFrame>>>()
  const frames: FrameOutcome[] = []
  for (const target of request.targets) {
    const resolved = frameOf(target, info)
    if (!resolved.ok) {
      frames.push({ frame: resolved.frame, ok: false, target, error: resolved.error })
      continue
    }
    const outcome = rendered.get(resolved.frame) ?? (await renderFrame(request, config, resolved.frame))
    rendered.set(resolved.frame, outcome)
    frames.push(
      outcome.ok
        ? { frame: resolved.frame, ok: true, jpeg: outcome.jpeg, width: outcome.width, height: outcome.height }
        : {
            frame: resolved.frame,
            ok: false,
            target,
            error: copyOf(frameWorkerCopy).targetError(describeTarget(target), outcome.error),
          },
    )
  }
  return { composition: info, frames }
}

function probeLogs() {
  const frames = new Map<number, ProbeFrame>()
  return {
    frames,
    onBrowserLog: (log: BrowserLog) => {
      const frame = parseProbeLog(log.text)
      if (frame) frames.set(frame.f, frame)
    },
  }
}

function checkFailure(error: unknown, what: string) {
  const message = messageOf(error)
  return {
    gone: BROWSER_GONE.test(message),
    message: copyOf(frameWorkerCopy).whatFailed(what, describeRenderError(error)),
  }
}

function capture(config: VideoConfig, frames: Map<number, ProbeFrame>): CheckCapture {
  return {
    composition: toInfo(config),
    frames: [...frames.values()].sort((a, b) => a.f - b.f),
    probed: frames.size > 0,
  }
}

async function checkSpans(request: CheckSpansRequest) {
  const { renderer } = loadRemotion()
  const config = await selectComposition(request)
  const last = config.durationInFrames - 1
  const step = Math.max(1, Math.round(config.fps * request.everySeconds))
  const frames = Array.from({ length: Math.floor(last / step) + 1 }, (_, index) => index * step)
  if (frames.at(-1) !== last) frames.push(last)
  const logs = probeLogs()
  const opened = await ensureBrowser()
  try {
    await renderer.renderFrames({
      serveUrl: request.serveUrl,
      composition: config,
      frames,
      imageFormat: 'none',
      outputDir: null,
      onStart: () => {},
      onFrameUpdate: () => {},
      puppeteerInstance: opened,
      inputProps: {},
      envVariables: probeEnv({ every: 1, layout: false, spans: true }),
      onBrowserLog: logs.onBrowserLog,
      timeoutInMilliseconds: request.frameTimeoutMs,
      logLevel: 'error',
    })
  } catch (error) {
    const failed = checkFailure(error, copyOf(frameWorkerCopy).findShots)
    if (failed.gone) await closeBrowser()
    throw new Failure({ kind: 'render', message: failed.message })
  }
  return capture(config, logs.frames)
}

async function checkRender(request: CheckRenderRequest) {
  const { renderer } = loadRemotion()
  const config = await selectComposition(request)
  const last = Math.min(request.lastFrame, config.durationInFrames - 1)
  const logs = probeLogs()
  const opened = await ensureBrowser()
  const common = {
    serveUrl: request.serveUrl,
    composition: config,
    puppeteerInstance: opened,
    inputProps: {},
    envVariables: probeEnv({ every: Math.max(1, request.every), layout: request.layout, spans: false }),
    onBrowserLog: logs.onBrowserLog,
    timeoutInMilliseconds: request.frameTimeoutMs,
    logLevel: 'error' as const,
  }
  try {
    if (request.video || request.audio) {
      await renderer.renderMedia({
        ...common,
        codec: request.video ? 'h264' : 'wav',
        outputLocation: (request.video ?? request.audio) as string,
        separateAudioTo: request.video ? request.audio : null,
        frameRange: [request.firstFrame, last],
        scale: request.scale,
        imageFormat: request.video ? 'jpeg' : 'none',
        crf: request.video ? 18 : null,
        x264Preset: request.video ? 'ultrafast' : null,
        overwrite: true,
      })
    } else {
      const step = Math.max(1, request.every)
      const frames: number[] = []
      for (let frame = Math.ceil(request.firstFrame / step) * step; frame <= last; frame += step) frames.push(frame)
      if (frames.length)
        await renderer.renderFrames({
          ...common,
          frames,
          imageFormat: 'none',
          outputDir: null,
          onStart: () => {},
          onFrameUpdate: () => {},
        })
    }
  } catch (error) {
    const failed = checkFailure(error, copyOf(frameWorkerCopy).render)
    if (failed.gone) await closeBrowser()
    throw new Failure({ kind: 'render', message: failed.message })
  }
  return capture(config, logs.frames)
}

async function handle(request: WorkerRequest) {
  switch (request.kind) {
    case 'bundle':
      return bundle(request)
    case 'compositions':
      return compositions(request.serveUrl, 30_000)
    case 'stills':
      return stills(request)
    case 'check-spans':
      return checkSpans(request)
    case 'check-render':
      return checkRender(request)
  }
}

function reply(message: WorkerReply) {
  process.send?.(message)
}

let queue = Promise.resolve()

process.on('message', (message: WorkerMessage) => {
  queue = queue.then(async () => {
    if ('kind' in message) {
      await closeBrowser()
      process.exit(0)
    }
    try {
      reply({ id: message.id, ok: true, result: await handle(message.request) })
    } catch (error) {
      const failure: WorkerFailure =
        error instanceof Failure ? error.failure : { kind: 'render', message: messageOf(error) }
      reply({ id: message.id, ok: false, failure })
    }
  })
})

process.on('disconnect', () => {
  void closeBrowser().finally(() => process.exit(0))
})
