import { spawn } from 'node:child_process'
import { linkSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { copyOf } from '@dfs/contracts'
import { spawnCommand } from '@dfs/contracts/process'
import type { RenderFailureCode, RenderStage } from '../../shared/renders.ts'
import { renderRunnerCopy } from '../copy/renders/runner.ts'
import {
  HF_PROGRESS_BAR,
  HYPERFRAMES_ENV,
  hyperframesUpdate,
  loudnessPasses,
  measuredSilence,
  parseLoudnorm,
  remotionEncoding,
  remotionScale,
} from './engine-args.ts'
import { advance, emptyProgress, finishProgress, type ProgressUpdate, type RunnerJob } from './job.ts'

interface VideoConfig {
  id: string
  width: number
  height: number
  fps: number
  durationInFrames: number
}

interface RenderMediaProgress {
  renderedFrames: number
  encodedFrames: number
  renderedDoneIn: number | null
  stitchStage: 'encoding' | 'muxing'
}

interface Bundler {
  bundle(options: {
    entryPoint: string
    outDir: string
    publicDir: string
    rootDir: string
    enableCaching: boolean
    onProgress: (percent: number) => void
    webpackOverride: (config: { plugins?: unknown[] }) => { plugins?: unknown[] }
  }): Promise<string>
}

interface Renderer {
  selectComposition(options: {
    serveUrl: string
    id: string
    inputProps: object
    logLevel: 'info'
  }): Promise<VideoConfig>
  renderMedia(options: {
    serveUrl: string
    composition: VideoConfig
    codec: 'h264'
    outputLocation: string
    inputProps: object
    overwrite: boolean
    scale: number
    crf?: number
    x264Preset?: string
    logLevel: 'info'
    onProgress: (progress: RenderMediaProgress) => void
  }): Promise<unknown>
}

class Failure extends Error {
  readonly code: RenderFailureCode

  constructor(code: RenderFailureCode, message: string) {
    super(message)
    this.code = code
  }
}

const PROGRESS_INTERVAL_MS = 250
const job = JSON.parse(readFileSync(process.argv[2] as string, 'utf8')) as RunnerJob
let progress = emptyProgress()
let writtenAt = 0

function saveProgress(force = false) {
  const now = Date.now()
  if (!force && now - writtenAt < PROGRESS_INTERVAL_MS) return
  writtenAt = now
  const temp = `${job.progressFile}.tmp`
  writeFileSync(temp, JSON.stringify(progress))
  renameSync(temp, job.progressFile)
}

function update(next: ProgressUpdate) {
  const changed = next.stage !== progress.stage
  progress = advance(progress, next, Date.now())
  saveProgress(changed)
}

function log(line: string) {
  process.stdout.write(`${line}\n`)
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

class WebpackCacheDirectory {
  readonly dir: string

  constructor(dir: string) {
    this.dir = dir
  }

  apply(compiler: { options: { cache?: unknown } }) {
    const cache = compiler.options.cache
    if (cache && typeof cache === 'object') (cache as { cacheDirectory?: string }).cacheDirectory = this.dir
  }
}

function loadRemotion() {
  const anchors = [
    path.join(job.engineDir, 'node_modules', '@remotion', 'cli', 'package.json'),
    path.join(job.engineDir, 'package.json'),
  ]
  for (const anchor of anchors) {
    try {
      const load = createRequire(realpathSync(anchor))
      const renderer = load('@remotion/renderer') as Renderer
      const bundler = load('@remotion/bundler') as Bundler
      const version = (load('@remotion/renderer/package.json') as { version?: string }).version ?? '?'
      return { renderer, bundler, version }
    } catch {}
  }
  throw new Failure('dependencies', copyOf(renderRunnerCopy).notInstalled)
}

async function renderRemotion(output: string) {
  const options = job.remotion
  if (!options) throw new Failure('start', copyOf(renderRunnerCopy).noEntry)
  const { renderer, bundler, version } = loadRemotion()
  log(copyOf(renderRunnerCopy).remotionVersion(version))
  log(copyOf(renderRunnerCopy).bundling)
  let serveUrl: string
  try {
    serveUrl = await bundler.bundle({
      entryPoint: options.entryFile,
      outDir: path.join(job.workDir, 'bundle'),
      publicDir: options.publicDir,
      rootDir: job.engineDir,
      enableCaching: true,
      onProgress: () => {},
      webpackOverride: (config) => ({
        ...config,
        plugins: [...(config.plugins ?? []), new WebpackCacheDirectory(options.webpackCacheDir)],
      }),
    })
  } catch (error) {
    log(messageOf(error))
    throw new Failure('composition', copyOf(renderRunnerCopy).bundleFailed)
  } finally {
    process.chdir(job.engineDir)
  }
  let composition: VideoConfig
  try {
    composition = await renderer.selectComposition({
      serveUrl,
      id: job.composition,
      inputProps: {},
      logLevel: 'info',
    })
  } catch (error) {
    log(messageOf(error))
    throw new Failure('composition', copyOf(renderRunnerCopy).compositionFailed(job.composition))
  }
  const size = remotionScale(composition.width, composition.height, job.settings.resolution)
  if (!Number.isInteger(size.width) || !Number.isInteger(size.height) || size.width % 2 || size.height % 2) {
    throw new Failure(
      'settings',
      copyOf(renderRunnerCopy).oddSize(composition.width, composition.height, job.settings.resolution),
    )
  }
  log(
    copyOf(renderRunnerCopy).compositionInfo(
      composition.id,
      composition.width,
      composition.height,
      composition.fps,
      composition.durationInFrames,
      size.width,
      size.height,
    ),
  )
  update({ stage: 'video', frames: 0, total: composition.durationInFrames })
  try {
    await renderer.renderMedia({
      serveUrl,
      composition,
      codec: 'h264',
      outputLocation: output,
      inputProps: {},
      overwrite: true,
      scale: size.scale,
      ...remotionEncoding(job.settings),
      logLevel: 'info',
      onProgress: (state) => {
        if (state.stitchStage === 'muxing' && state.renderedDoneIn !== null) update({ stage: 'audio' })
        else update({ stage: 'video', frames: state.renderedFrames, total: composition.durationInFrames })
      },
    })
  } catch (error) {
    log(messageOf(error))
    throw new Failure('engine', copyOf(renderRunnerCopy).renderFailed)
  }
}

function forward(chunk: string, rest: string, onLine: (line: string) => void) {
  const parts = (rest + chunk).split(/\r\n|\r|\n/)
  const tail = parts.pop() ?? ''
  for (const line of parts) onLine(line)
  return tail
}

async function renderHyperframes() {
  const options = job.hyperframes
  if (!options) throw new Failure('start', copyOf(renderRunnerCopy).noHfCommand)
  const [command, ...prefix] = options.command as [string, ...string[]]
  const args = [...prefix, ...options.args]
  log(`$ ${[command, ...args].join(' ')}`)
  let capturing = false
  const env: NodeJS.ProcessEnv = { ...process.env, ...HYPERFRAMES_ENV }
  delete env.HYPERFRAMES_STDOUT_IS_TTY
  const code = await new Promise<number | null>((resolve, reject) => {
    const child = spawnCommand(command, args, { cwd: job.engineDir, env, stdio: ['ignore', 'pipe', 'pipe'] })
    let rest = ''
    let errRest = ''
    const onLine = (line: string) => {
      const next = hyperframesUpdate(line, capturing)
      if (!next) {
        if (line.trim() && !HF_PROGRESS_BAR.test(line)) log(line)
        return
      }
      if (next.stage === 'video' && next.frames !== undefined) capturing = true
      update(next)
    }
    child.stdout?.setEncoding('utf8')
    child.stderr?.setEncoding('utf8')
    child.stdout?.on('data', (chunk: string) => {
      rest = forward(chunk, rest, onLine)
    })
    child.stderr?.on('data', (chunk: string) => {
      errRest = forward(chunk, errRest, (line) => {
        if (line.trim()) log(line)
      })
    })
    child.once('error', reject)
    child.once('close', (exit) => {
      if (rest) onLine(rest)
      if (errRest.trim()) log(errRest)
      resolve(exit)
    })
  }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') throw new Failure('command', copyOf(renderRunnerCopy).noCommand(command))
    throw new Failure('engine', copyOf(renderRunnerCopy).hfStartFailed(error.message))
  })
  if (code !== 0) throw new Failure('engine', copyOf(renderRunnerCopy).hfExit(code))
}

function run(command: string, args: string[]) {
  return new Promise<{ code: number | null; stderr: string }>((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk
      if (stderr.length > 1 << 20) stderr = stderr.slice(-(1 << 19))
    })
    child.once('error', reject)
    child.once('close', (code) => resolve({ code, stderr }))
  })
}

async function hasAudio(file: string) {
  const probe = await new Promise<string>((resolve) => {
    const child = spawn(
      'ffprobe',
      ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', file],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] },
    )
    let out = ''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      out += chunk
    })
    child.once('error', () => resolve(''))
    child.once('close', () => resolve(out))
  })
  return probe.trim().length > 0
}

async function normalizeLoudness(input: string, output: string, target: number) {
  update({ stage: 'audio' })
  if (!(await hasAudio(input))) {
    log(copyOf(renderRunnerCopy).silent)
    renameSync(input, output)
    return
  }
  log(copyOf(renderRunnerCopy).normalizing(target))
  const first = await run('ffmpeg', loudnessPasses(input, output, target)).catch((error: Error) => {
    throw new Failure('loudness', copyOf(renderRunnerCopy).ffmpegFailed(error.message))
  })
  const measured = first.code === 0 ? parseLoudnorm(first.stderr) : null
  if (!measured) {
    log(first.stderr.split('\n').slice(-15).join('\n'))
    throw new Failure('loudness', copyOf(renderRunnerCopy).measureFailed)
  }
  log(copyOf(renderRunnerCopy).measured(measured.input_i, measured.input_tp, measured.input_lra))
  if (measuredSilence(measured)) {
    log(copyOf(renderRunnerCopy).mute)
    renameSync(input, output)
    return
  }
  const second = await run('ffmpeg', loudnessPasses(input, output, target, measured))
  if (second.code !== 0) {
    log(second.stderr.split('\n').slice(-15).join('\n'))
    throw new Failure('loudness', copyOf(renderRunnerCopy).normalizeFailed)
  }
  log(copyOf(renderRunnerCopy).normalized)
}

function placeOutput() {
  update({ stage: 'finish' })
  try {
    linkSync(job.part, job.out)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST')
      throw new Failure('start', copyOf(renderRunnerCopy).exists(path.basename(job.out)))
    throw error
  }
  rmSync(job.part, { force: true })
}

async function main() {
  mkdirSync(job.workDir, { recursive: true })
  mkdirSync(path.dirname(job.part), { recursive: true })
  for (const note of job.notes) log(note)
  update({ stage: 'prepare' })
  if (job.engine === 'remotion') await renderRemotion(job.engineOutput)
  else await renderHyperframes()
  if (job.settings.loudness !== null) await normalizeLoudness(job.engineOutput, job.part, job.settings.loudness)
  placeOutput()
  progress = finishProgress(progress, Date.now())
  saveProgress(true)
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    const failure =
      error instanceof Failure
        ? { stage: progress.stage as RenderStage | null, code: error.code, reason: error.message }
        : { stage: progress.stage, code: 'engine' as const, reason: copyOf(renderRunnerCopy).failed(messageOf(error)) }
    log(failure.reason)
    progress = { ...finishProgress(progress, Date.now()), failure }
    saveProgress(true)
    process.exit(1)
  },
)
