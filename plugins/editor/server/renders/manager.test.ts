import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { EngineProject, StoreRenderRequest, StoreRenderResponse } from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  ENGINE_DEFAULTS,
  type RenderSettings,
  type RendersState,
  type StartRenderRequest,
} from '../../shared/renders.ts'
import type { RunnerJob } from './job.ts'
import { BUSY, RenderManager, type RenderManagerOptions } from './manager.ts'
import { isAlive, spawnRender } from './process.ts'

const FAKE_RUNNER = `
import { readFileSync, writeFileSync, renameSync, mkdirSync, linkSync, rmSync } from 'node:fs'
import path from 'node:path'
const job = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const mode = process.env.FAKE_MODE
const progress = { stage: null, stageStartedAt: null, frames: null, total: null, videoStartedAt: null, videoStartFrames: 0, stages: {}, failure: null }
const save = () => { writeFileSync(job.progressFile + '.tmp', JSON.stringify(progress)); renameSync(job.progressFile + '.tmp', job.progressFile) }
const stage = (name, frames = null, total = null) => {
  const now = Date.now()
  if (progress.stage && progress.stage !== name) progress.stages[progress.stage] = now - progress.stageStartedAt
  if (progress.stage !== name) { progress.stage = name; progress.stageStartedAt = now; if (name === 'video') progress.videoStartedAt = now }
  if (frames !== null) progress.frames = frames
  if (total !== null) progress.total = total
  save()
}
for (const note of job.notes) console.log(note)
writeFileSync(path.join(job.workDir, 'pid'), String(process.pid))
writeFileSync(path.join(process.env.TMPDIR, 'x'), 'tmp')
stage('prepare')
stage('video', 0, 100)
console.log('渲 ' + job.composition)
if (mode === 'slow') await new Promise((resolve) => setTimeout(resolve, 30000))
stage('video', 50, 100)
if (mode === 'fail') {
  progress.failure = { stage: 'video', code: 'engine', reason: 'Remotion 渲染出错停了：报错在日志的最后几行' }
  console.log('Error: 第 50 帧出错')
  save()
  process.exit(1)
}
if (mode === 'crash') process.exit(3)
stage('video', 100, 100)
stage('audio')
mkdirSync(path.dirname(job.part), { recursive: true })
writeFileSync(job.part, 'video')
stage('finish')
linkSync(job.part, job.out)
rmSync(job.part)
progress.stages.finish = 1
progress.stage = null
save()
console.log('done ' + job.out)
`

let root: string
let repoDir: string
let remotionDir: string
let hyperframesDir: string
let dataDir: string
let cacheDir: string
let runnerFile: string
let managers: RenderManager[]
let stored: StoreRenderRequest[]
let storeAnswer: StoreRenderResponse
let spawned: number[]
let project: EngineProject

const REMOTION: EngineProject = { engine: 'remotion', dir: 'remotion' }
const HYPERFRAMES: EngineProject = { engine: 'hyperframes', dir: 'hf' }

function write(file: string, text: string) {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, text)
}

function request(name: string, patch: Partial<StartRenderRequest> = {}): StartRenderRequest {
  return { ...REMOTION, composition: 'Main', name, note: '', settings: ENGINE_DEFAULTS, ...patch }
}

function makeManager(mode = 'ok', extra: Partial<RenderManagerOptions> = {}) {
  const states: RendersState[] = []
  const manager = new RenderManager({
    repoDir,
    dataDir,
    cacheDir,
    engine: () => project,
    library: {
      store: async (entry) => {
        stored.push(entry)
        return storeAnswer
      },
    },
    onChange: (state) => states.push(state),
    probe: async (file) => ({
      duration: 7.8,
      width: 1920,
      height: 1080,
      fps: 30,
      size: readFileSync(file).length,
      lufs: -16,
      truePeak: -1.6,
    }),
    revision: async () => ({ commit: 'c1', dirty: false, fingerprint: 'v4:f1' }),
    target: (project) => ({
      ...project,
      outDir: `${project.dir}/out`,
      canChangeFps: project.engine === 'hyperframes',
      runner: 'fake',
      network: null,
      problem: null,
    }),
    hyperframesSize: () => ({ id: 'index.html', width: 1080, height: 1920, fps: 30, durationInFrames: 300 }),
    freeBytes: async () => 100 * 1024 ** 3,
    env: { ...process.env, FAKE_MODE: mode, PATH: `${path.join(root, 'bin')}:${process.env.PATH}` },
    runner: [process.execPath, runnerFile],
    spawn: async (options) => {
      const started = await spawnRender(options)
      spawned.push(started.pid)
      return started
    },
    pollMs: 20,
    sourceDebounceMs: 10,
    ...extra,
  })
  managers.push(manager)
  return { manager, states }
}

async function until(check: () => boolean, ms = 4_000) {
  const end = Date.now() + ms
  while (!check()) {
    if (Date.now() > end) throw new Error(`${ms}ms 内没等到：${check.toString()}`)
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

function lastJob() {
  const dir = path.join(dataDir, 'renders', 'jobs')
  const [name] = readdirSync(dir)
  return JSON.parse(readFileSync(path.join(dir, name as string), 'utf8')) as RunnerJob
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'dfs-renders-'))
  repoDir = path.join(root, '003_demo')
  remotionDir = path.join(repoDir, 'remotion')
  hyperframesDir = path.join(repoDir, 'hf')
  dataDir = path.join(root, 'data')
  cacheDir = path.join(root, 'cache')
  runnerFile = path.join(root, 'runner.mjs')
  write(runnerFile, FAKE_RUNNER)
  write(path.join(remotionDir, 'package.json'), JSON.stringify({ dependencies: { remotion: '4.0.537' } }))
  write(path.join(remotionDir, 'src', 'index.ts'), '')
  write(path.join(hyperframesDir, 'hyperframes.json'), '{}')
  write(path.join(hyperframesDir, 'index.html'), '<div data-width="1080" data-height="1920"></div>')
  write(
    path.join(hyperframesDir, 'package.json'),
    JSON.stringify({ scripts: { render: 'npx hyperframes@0.10.4 render' } }),
  )
  write(path.join(root, 'bin', 'npx'), '#!/bin/sh\n')
  chmodSync(path.join(root, 'bin', 'npx'), 0o755)
  write(path.join(remotionDir, 'node_modules', '@remotion', 'renderer', 'package.json'), '{"version":"4.0.537"}')
  write(path.join(remotionDir, 'node_modules', '@remotion', 'renderer', 'index.js'), '')
  write(path.join(remotionDir, 'node_modules', '@remotion', 'bundler', 'package.json'), '{"version":"4.0.537"}')
  write(path.join(remotionDir, 'node_modules', '@remotion', 'bundler', 'index.js'), '')
  project = REMOTION
  managers = []
  spawned = []
  stored = []
  storeAnswer = {
    ok: true,
    duplicate: false,
    asset: {
      id: 'ast_01ARYZ6S41TSV4RRFFQ69G5FAV',
      name: 'demo_r1.mp4',
      kind: 'render',
      mimeType: 'video/mp4',
      size: 5,
      duration: 7.8,
      width: 1920,
      height: 1080,
      projectId: null,
      uploadedAt: 1,
      hash: 'a'.repeat(64),
      ext: '.mp4',
      projectName: null,
      originalPlayable: true,
    },
  } as StoreRenderResponse
})

afterEach(async () => {
  for (const manager of managers) manager.close()
  project = null as unknown as EngineProject
  for (const manager of managers) await manager.start(request('settled'), 'owner')
  for (const pid of spawned) {
    try {
      process.kill(-pid, 'SIGKILL')
    } catch {}
  }
  await new Promise((resolve) => setTimeout(resolve, 50))
  rmSync(root, { recursive: true, force: true })
})

describe('RenderManager', () => {
  it('renders, records the round, the engine project and the settings, and stores the output in the library', async () => {
    const { manager } = makeManager()
    await manager.load()
    expect(manager.state()).toMatchObject({ nextRound: 1, defaultName: '003_demo_r1', projectName: '003_demo' })
    expect(manager.state().targets.map(({ engine, dir }) => `${engine}:${dir}`)).toEqual(['remotion:remotion'])
    const settings: RenderSettings = { resolution: 720, fps: 60, quality: 'high', loudness: -14 }
    const started = await manager.start(request('demo_r1', { note: ' 改了\n开头 ', settings }), 'owner')
    expect(started).toMatchObject({
      ok: true,
      job: { round: 1, name: 'demo_r1', out: 'remotion/out/demo_r1.mp4', engine: 'remotion', dir: 'remotion' },
    })
    const job = lastJob()
    expect(job).toMatchObject({
      engine: 'remotion',
      composition: 'Main',
      settings: { ...settings, fps: null },
      remotion: { entryFile: path.join(remotionDir, 'src', 'index.ts') },
      hyperframes: null,
    })
    expect(job.engineOutput).toBe(path.join(job.workDir, 'engine.mp4'))
    await until(() => manager.state().records[0]?.store.state === 'stored')
    const record = manager.state().records[0]
    expect(record).toMatchObject({
      round: 1,
      result: 'done',
      by: 'owner',
      note: '改了 开头',
      engine: 'remotion',
      dir: 'remotion',
      settings: { resolution: 720, fps: null, quality: 'high', loudness: -14 },
      outExists: true,
      media: { width: 1920, lufs: -16 },
      store: { state: 'stored', assetId: 'ast_01ARYZ6S41TSV4RRFFQ69G5FAV' },
      revision: { fingerprint: 'v4:f1' },
    })
    expect(record?.logTail).toContain('渲 Main')
    expect(Object.keys(record?.stages ?? {})).toEqual(['prepare', 'video', 'audio', 'finish'])
    expect(stored).toEqual([
      expect.objectContaining({
        file: path.join(remotionDir, 'out', 'demo_r1.mp4'),
        name: 'demo_r1.mp4',
        round: 1,
        composition: 'remotion/Main',
      }),
    ])
    expect(readdirSync(path.join(cacheDir, 'renders'))).toEqual([])
    expect(manager.state()).toMatchObject({ active: null, nextRound: 2, defaultName: '003_demo_r2', settings })
    const saved = JSON.parse(readFileSync(path.join(dataDir, 'renders', 'records.json'), 'utf8'))
    expect(saved.records).toHaveLength(1)
    expect(JSON.parse(readFileSync(path.join(dataDir, 'renders', 'settings.json'), 'utf8'))).toEqual(settings)
    expect(manager.outPath(record?.id as string)).toBe(path.join(remotionDir, 'out', 'demo_r1.mp4'))
  })

  it('runs HyperFrames through the version the project pins, with its own flags', async () => {
    project = HYPERFRAMES
    const { manager } = makeManager()
    const settings: RenderSettings = { resolution: 2160, fps: 60, quality: 'draft', loudness: null }
    const started = await manager.start(request('demo_r1', { ...HYPERFRAMES, composition: 'x', settings }), 'agent')
    expect(started).toMatchObject({ ok: true, job: { engine: 'hyperframes', dir: 'hf', composition: 'index.html' } })
    const job = lastJob()
    const part = path.join(hyperframesDir, 'out', '.demo_r1.part.mp4')
    expect(job.engineOutput).toBe(part)
    expect(job.hyperframes).toEqual({
      command: [path.join(root, 'bin', 'npx'), '--yes', 'hyperframes@0.10.4'],
      args: [
        'render',
        hyperframesDir,
        '--output',
        part,
        '--format',
        'mp4',
        '--fps',
        '60',
        '--quality',
        'draft',
        '--resolution',
        'portrait-4k',
      ],
    })
    await until(() => manager.state().records[0]?.store.state === 'stored')
    expect(existsSync(path.join(hyperframesDir, 'out', 'demo_r1.mp4'))).toBe(true)
    expect(stored[0]).toMatchObject({ composition: 'hf/index.html' })
  })

  it('远程会话出片：只用本机已装的 hyperframes 和 Chrome，不替它下载；先做只读快照再出，出完快照删掉', async () => {
    project = HYPERFRAMES
    const cache = path.join(root, 'npm-cache')
    const remoteEnv = (browser: string | null) => ({
      env: {
        ...process.env,
        FAKE_MODE: 'ok',
        PATH: `${path.join(root, 'bin')}:${process.env.PATH}`,
        npm_config_cache: cache,
      },
      findBrowser: () => browser,
    })
    write(path.join(hyperframesDir, 'node_modules', 'left-pad', 'index.js'), '')
    write(path.join(hyperframesDir, 'out', 'old.mp4'), 'old')
    write(path.join(hyperframesDir, '.git', 'HEAD'), 'ref')
    write(path.join(hyperframesDir, 'assets', 'logo.svg'), '<svg/>')
    const settings: RenderSettings = { resolution: null, fps: null, quality: null, loudness: null }
    const remote = { remote: true, thread: 'remote:peer_a:thr_1', machine: '剪辑电脑' }
    const none = makeManager('ok', remoteEnv('/opt/chrome')).manager
    expect(await none.start(request('demo_r1', { ...HYPERFRAMES, settings }), 'agent', remote)).toEqual({
      ok: false,
      error:
        '远程出片不联网，剪辑电脑 上没有现成的 hyperframes@0.10.4：在 剪辑电脑 本机先出一次片，或装好 hyperframes 0.10.4',
    })
    expect(spawned).toEqual([])
    expect(none.state().active).toBeNull()
    const bin = path.join(cache, '_npx', 'abc', 'node_modules', 'hyperframes', 'bin', 'hyperframes.mjs')
    write(bin, '')
    write(
      path.join(cache, '_npx', 'abc', 'node_modules', 'hyperframes', 'package.json'),
      JSON.stringify({ name: 'hyperframes', version: '0.10.4', bin: { hyperframes: 'bin/hyperframes.mjs' } }),
    )
    const noChrome = makeManager('ok', remoteEnv(null)).manager
    expect(await noChrome.start(request('demo_r1', { ...HYPERFRAMES, settings }), 'agent', remote)).toMatchObject({
      ok: false,
      error: expect.stringContaining('剪辑电脑 上没有 hyperframes 要的 Chrome'),
    })
    mkdirSync(path.join(root, 'node-only'), { recursive: true })
    symlinkSync(process.execPath, path.join(root, 'node-only', 'node'))
    const noFfmpeg = makeManager('ok', {
      ...remoteEnv('/opt/chrome'),
      env: { PATH: `${path.join(root, 'bin')}:${path.join(root, 'node-only')}`, npm_config_cache: cache },
    }).manager
    expect(await noFfmpeg.start(request('demo_r1', { ...HYPERFRAMES, settings }), 'agent', remote)).toMatchObject({
      ok: false,
      error: expect.stringContaining('剪辑电脑 上没找到 FFmpeg'),
    })
    project = REMOTION
    expect(await noChrome.start(request('demo_r1'), 'agent', remote)).toMatchObject({
      ok: false,
      error: expect.stringContaining('只支持 HyperFrames'),
    })
    project = HYPERFRAMES
    const { manager } = makeManager('slow', remoteEnv('/opt/chrome'))
    const started = await manager.start(request('demo_r1', { ...HYPERFRAMES, settings }), 'agent', remote)
    expect(started).toMatchObject({ ok: true })
    const job = lastJob()
    const snapshot = job.engineDir
    expect(snapshot.startsWith(path.join(cacheDir, 'renders'))).toBe(true)
    expect(job.hyperframes?.command[1]).toBe(bin)
    expect(job.notes.join('\n')).toContain(bin)
    expect(job.notes.join('\n')).toContain('/opt/chrome')
    expect(job.hyperframes?.args.slice(0, 2)).toEqual(['render', snapshot])
    expect(readdirSync(snapshot).sort()).toEqual([
      'assets',
      'hyperframes.json',
      'index.html',
      'node_modules',
      'package.json',
    ])
    expect(() => writeFileSync(path.join(snapshot, 'index.html'), 'x')).toThrow()
    write(path.join(hyperframesDir, 'index.html'), '<div>后来改的</div>')
    expect(readFileSync(path.join(snapshot, 'index.html'), 'utf8')).toContain('data-width')
    expect(existsSync(path.join(snapshot, 'node_modules', 'left-pad', 'index.js'))).toBe(true)
    expect(await manager.cancel({ threadPrefix: 'remote:peer_b:' })).toMatchObject({ ok: false })
    expect(await manager.cancel({ threadPrefix: 'remote:peer_a:' })).toEqual({ ok: true })
    expect(existsSync(snapshot)).toBe(false)
    expect(existsSync(path.join(hyperframesDir, 'node_modules', 'left-pad', 'index.js'))).toBe(true)
  })

  it('refuses a resolution HyperFrames cannot render and an engine project that is not there', async () => {
    project = HYPERFRAMES
    const { manager } = makeManager()
    const wrong = await manager.start(
      request('demo_r1', { ...HYPERFRAMES, settings: { ...ENGINE_DEFAULTS, resolution: 720 } }),
      'owner',
    )
    expect(wrong).toMatchObject({ ok: false, error: expect.stringContaining('不支持 720p') })
    expect(await manager.start(request('demo_r1', { ...HYPERFRAMES, dir: 'gone' }), 'owner')).toMatchObject({
      ok: false,
      error: expect.stringContaining('不是 gone'),
    })
    expect(manager.state().records).toEqual([])
  })

  it('says what to do when the engine cannot run', async () => {
    const { manager } = makeManager('ok', {
      target: (project) => ({
        ...project,
        outDir: `${project.dir}/out`,
        canChangeFps: false,
        runner: null,
        network: null,
        problem: 'remotion 还没装依赖：在剪辑里打开这份工程点"安装依赖"',
      }),
    })
    expect(await manager.start(request('demo_r1'), 'owner')).toEqual({
      ok: false,
      error: 'remotion 还没装依赖：在剪辑里打开这份工程点"安装依赖"',
    })
  })

  it('reports the stage and frames while rendering and allows only one render', async () => {
    const { manager } = makeManager('slow')
    await manager.start(request('demo_r1'), 'agent')
    await until(() => manager.state().active?.frames === 0 && manager.state().active?.stage === 'video')
    expect(manager.state().active).toMatchObject({
      stage: 'video',
      total: 100,
      percent: 0,
      by: 'agent',
      phase: 'rendering',
    })
    expect(await manager.start(request('demo_r9'), 'owner')).toMatchObject({
      ok: false,
      error: expect.stringContaining(BUSY()),
    })
    await manager.cancel()
  })

  it('lets only one of two starts fired at once spawn, the other gets busy', async () => {
    const calls: string[] = []
    const { manager } = makeManager('ok', {
      revision: async () => {
        await new Promise((resolve) => setTimeout(resolve, 30))
        return { commit: 'c1', dirty: false, fingerprint: 'v4:f1' }
      },
      spawn: async (options) => {
        calls.push(options.command.at(-1) as string)
        return { pid: 2 ** 22 + 1, startTicks: null }
      },
      alive: () => true,
      kill: async () => {},
    })
    await manager.load()
    const starts = Promise.all([manager.start(request('demo_r1'), 'owner'), manager.start(request('demo_r2'), 'agent')])
    expect(manager.state().active).toBeNull()
    const answers = await starts
    expect(answers.filter((answer) => answer.ok)).toHaveLength(1)
    expect(answers.find((answer) => !answer.ok)).toMatchObject({ ok: false, error: expect.stringContaining(BUSY()) })
    expect(calls).toHaveLength(1)
    expect(manager.state().active).toMatchObject({ name: 'demo_r1' })
    await manager.cancel()
    expect(await manager.start(request('demo_r3'), 'owner')).toMatchObject({ ok: true })
    await manager.cancel()
  })

  it('frees the start slot when a start gives up early', async () => {
    const { manager } = makeManager('ok', { freeBytes: async () => 1024 })
    for (let attempt = 0; attempt < 2; attempt++) {
      expect(await manager.start(request('demo_r1'), 'owner')).toMatchObject({
        ok: false,
        error: expect.stringContaining('请先清理空间'),
      })
    }
  })

  it('cancels: kills the process group, removes temp files and the half output', async () => {
    const { manager } = makeManager('slow')
    await manager.start(request('demo_r1'), 'owner')
    await until(() => manager.state().active?.stage === 'video')
    const workDir = path.join(cacheDir, 'renders', manager.state().active?.id as string)
    await until(() => existsSync(path.join(workDir, 'pid')))
    const runnerPid = Number(readFileSync(path.join(workDir, 'pid'), 'utf8'))
    expect(existsSync(path.join(workDir, 'tmp', 'x'))).toBe(true)
    write(path.join(remotionDir, 'out', '.demo_r1.part.mp4'), 'half')
    expect(await manager.cancel()).toEqual({ ok: true })
    const record = manager.state().records[0]
    expect(record).toMatchObject({ result: 'canceled', failure: null, store: { state: 'unavailable' } })
    expect(isAlive(runnerPid, null)).toBe(false)
    expect(existsSync(workDir)).toBe(false)
    expect(existsSync(path.join(remotionDir, 'out', '.demo_r1.part.mp4'))).toBe(false)
    expect(existsSync(path.join(remotionDir, 'out', 'demo_r1.mp4'))).toBe(false)
    for (const kind of ['exit', 'progress', 'jobs'])
      expect(readdirSync(path.join(dataDir, 'renders', kind))).toEqual([])
    expect(stored).toEqual([])
    expect(manager.state().nextRound).toBe(1)
  })

  it('returns from cancel only after a wrap-up the poll already began has written the record', async () => {
    let alive = true
    let holding = false
    let entered = false
    let release = () => {}
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    let killed = false
    const { manager } = makeManager('slow', {
      alive: () => alive,
      freeBytes: async () => {
        if (holding) {
          entered = true
          await held
        }
        return 100 * 1024 ** 3
      },
      kill: async (pid) => {
        process.kill(-pid, 'SIGKILL')
        killed = true
      },
    })
    await manager.start(request('demo_r1'), 'owner')
    await until(() => manager.state().active?.stage === 'video')
    const id = manager.state().active?.id as string
    const workDir = path.join(cacheDir, 'renders', id)
    holding = true
    alive = false
    await until(() => entered)
    alive = true
    expect(manager.state().active?.phase).toBe('finishing')
    let seen: { records: number; workDir: boolean } | null = null
    const canceling = manager.cancel().then((result) => {
      seen = { records: manager.state().records.length, workDir: existsSync(workDir) }
      return result
    })
    await until(() => killed)
    const busy = manager.start(request('demo_r2'), 'owner')
    expect(seen).toBeNull()
    release()
    expect(await canceling).toEqual({ ok: true })
    expect(seen).toEqual({ records: 1, workDir: false })
    expect(manager.state().records[0]).toMatchObject({ id })
    expect(await busy).toMatchObject({ ok: true })
  })

  it('leaves the next render alone when a poll that saw the last one end wakes up after it started', async () => {
    let dead: number | null = null
    let graceEntered = false
    let release = () => {}
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    const { manager } = makeManager('slow', {
      alive: (pid) => pid !== dead,
      exitGrace: () => {
        graceEntered = true
        return held
      },
      kill: async (pid) => {
        process.kill(-pid, 'SIGKILL')
      },
    })
    await manager.start(request('demo_r1'), 'owner')
    await until(() => manager.state().active?.stage === 'video')
    const first = manager.state().active?.id
    dead = spawned.at(-1) as number
    await until(() => graceEntered)
    expect(await manager.cancel()).toEqual({ ok: true })
    expect(manager.state().records[0]).toMatchObject({ id: first, result: 'canceled' })
    expect(await manager.start(request('demo_r2'), 'owner')).toMatchObject({ ok: true })
    const second = manager.state().active?.id
    expect(second).not.toBe(first)
    release()
    await until(() => !manager.state().active || manager.state().active?.stage === 'video')
    expect(manager.state().active).toMatchObject({ id: second, stage: 'video' })
    expect(manager.state().records).toHaveLength(1)
  })

  it('numbers every attempt so a canceled render and the one that later takes its round are told apart', async () => {
    const { manager } = makeManager('slow')
    await manager.start(request('demo_r1'), 'owner')
    await until(() => manager.state().active?.stage === 'video')
    await manager.cancel()
    const again = makeManager()
    await again.manager.start(request('demo_r1'), 'agent')
    await until(() => again.manager.state().records[0]?.result === 'done')
    expect(again.manager.state().records.map(({ round, attempt, result }) => ({ round, attempt, result }))).toEqual([
      { round: 1, attempt: 2, result: 'done' },
      { round: 1, attempt: 1, result: 'canceled' },
    ])
  })

  it('records the failure the runner reports with the last log lines; the round is not used up', async () => {
    const { manager } = makeManager('fail')
    await manager.start(request('demo_r1'), 'owner')
    await until(() => manager.state().records.length === 1)
    expect(manager.state().records[0]).toMatchObject({
      result: 'failed',
      round: 1,
      failure: { stage: 'video', code: 'engine', exitCode: 1, reason: expect.stringContaining('Remotion 渲染出错') },
      logTail: expect.arrayContaining(['Error: 第 50 帧出错']),
      outExists: false,
    })
    expect(manager.state()).toMatchObject({ nextRound: 1, defaultName: '003_demo_r1' })
    expect(await manager.logText(manager.state().records[0]?.id as string)).toContain('渲 Main')
  })

  it('names the stage and exit code when the runner dies without saying why, and a full disk', async () => {
    const { manager, states } = makeManager('crash')
    await manager.start(request('demo_r1'), 'owner')
    await until(() => states.some((state) => state.records.length === 1))
    expect(manager.state().records[0]?.failure).toMatchObject({
      code: 'exit',
      stage: 'video',
      exitCode: 3,
      reason: expect.stringContaining('「画面」'),
    })
    const full = makeManager('crash', {
      freeBytes: async (dir) => (dir.startsWith(cacheDir) ? 1024 : 10 * 1024 ** 3),
    })
    await full.manager.load()
    const busy = await full.manager.start(request('demo_r2'), 'owner')
    expect(busy).toMatchObject({ ok: false, error: expect.stringContaining('临时文件所在磁盘') })
  })

  it('continues a render after the editor restarts and finishes it', async () => {
    const first = makeManager('slow')
    await first.manager.start(request('demo_r1'), 'owner')
    await until(() => first.manager.state().active?.stage === 'video')
    const id = first.manager.state().active?.id
    first.manager.close()
    const second = makeManager('slow')
    await second.manager.load()
    await until(() => second.manager.state().active?.total === 100)
    expect(second.manager.state().active).toMatchObject({ id, stage: 'video', total: 100, engine: 'remotion' })
    await second.manager.cancel()
    expect(second.manager.state().records[0]).toMatchObject({ id, result: 'canceled' })
  })

  it('recognises a render that ended while the editor was down', async () => {
    const first = makeManager()
    await first.manager.start(request('demo_r1'), 'owner')
    first.manager.close()
    await new Promise((resolve) => setTimeout(resolve, 600))
    const second = makeManager()
    await second.manager.load()
    await until(() => second.manager.state().records[0]?.store.state === 'stored')
    expect(second.manager.state().records[0]).toMatchObject({ result: 'done', round: 1 })
  })

  it('marks a render whose process vanished as failed', async () => {
    const { manager } = makeManager('slow', { alive: () => false })
    await manager.start(request('demo_r1'), 'owner')
    await until(() => manager.state().records.length === 1)
    expect(manager.state().records[0]?.failure).toMatchObject({ code: 'lost' })
  })

  it('numbers rounds after the outputs already in the project engine’s out/ and refuses to overwrite them', async () => {
    write(path.join(remotionDir, 'out', 'demo_r14.mp4'), 'x')
    write(path.join(remotionDir, 'out', 'demo_r15_short.mp4'), 'x')
    write(path.join(hyperframesDir, 'out', 'demo_r30.mp4'), 'x')
    const { manager } = makeManager()
    await manager.load()
    expect(manager.state()).toMatchObject({ nextRound: 16, defaultName: '003_demo_r16' })
    expect(await manager.start(request('demo_r14'), 'owner')).toMatchObject({
      ok: false,
      error: expect.stringContaining('已存在'),
    })
    expect(await manager.start(request('../x'), 'owner')).toMatchObject({ ok: false })
  })

  it('keeps the output in the project and lets it be stored again when the library fails', async () => {
    storeAnswer = { ok: false, reason: 'full', error: '素材库的盘满了' }
    const { manager } = makeManager()
    await manager.start(request('demo_r1'), 'owner')
    await until(() => manager.state().records[0]?.store.state === 'failed')
    expect(manager.state().records[0]).toMatchObject({ outExists: true, store: { error: '素材库的盘满了' } })
    storeAnswer = { ok: true, duplicate: false, asset: { id: 'ast_01ARYZ6S41TSV4RRFFQ69G5FAW' } as never }
    expect(await manager.storeRecord(manager.state().records[0]?.id as string)).toEqual({ ok: true })
    expect(manager.state().records[0]?.store).toMatchObject({
      state: 'stored',
      assetId: 'ast_01ARYZ6S41TSV4RRFFQ69G5FAW',
    })
  })

  it('waits for a store still in flight before trying again, instead of saying it is stored', async () => {
    let release: (answer: StoreRenderResponse) => void = () => {}
    const first = new Promise<StoreRenderResponse>((resolve) => {
      release = resolve
    })
    const { manager } = makeManager('ok', {
      library: {
        store: async (entry) => {
          stored.push(entry)
          return stored.length === 1 ? first : storeAnswer
        },
      },
    })
    await manager.start(request('demo_r1'), 'owner')
    await until(() => stored.length === 1)
    const retry = manager.storeRecord(manager.state().records[0]?.id as string)
    release({ ok: false, reason: 'full', error: '素材库的盘满了' })
    expect(await retry).toEqual({ ok: true })
    expect(stored).toHaveLength(2)
    expect(manager.state().records[0]?.store).toMatchObject({ state: 'stored' })
  })

  it('stores outputs left unstored when the editor stopped', async () => {
    storeAnswer = { ok: false, reason: 'failed', error: '连不上素材库' }
    const first = makeManager()
    await first.manager.start(request('demo_r1'), 'owner')
    const file = path.join(dataDir, 'renders', 'records.json')
    const onDisk = () => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null)
    await until(() => onDisk()?.records[0]?.store.state === 'failed')
    const saved = onDisk()
    saved.records[0].store = { state: 'storing', assetId: null, error: null, at: null }
    writeFileSync(file, JSON.stringify(saved))
    first.manager.close()
    storeAnswer = { ok: true, duplicate: false, asset: { id: 'ast_01ARYZ6S41TSV4RRFFQ69G5FAX' } as never }
    const second = makeManager()
    await second.manager.load()
    await until(() => second.manager.state().records[0]?.store.state === 'stored')
    expect(stored).toHaveLength(2)
  })

  it('reads records written before engine projects and settings were recorded', async () => {
    write(
      path.join(dataDir, 'renders', 'records.json'),
      JSON.stringify({
        version: 1,
        records: [
          {
            id: 'rnd_old',
            round: 4,
            name: 'demo_r4',
            composition: 'Main',
            note: '',
            by: 'owner',
            startedAt: 0,
            finishedAt: 1,
            result: 'failed',
            revision: { commit: null, dirty: false, fingerprint: 'v3:x' },
            out: 'remotion/out/demo_r4.mp4',
            failure: { stage: 'prerender', code: 'gpu', reason: '显卡用不了', exitCode: 1 },
            logTail: [],
            hasLog: false,
            stages: { bundle: 1 },
            media: null,
            store: { state: 'unavailable', assetId: null, error: null, at: null },
          },
        ],
      }),
    )
    const { manager } = makeManager()
    await manager.load()
    expect(manager.state().records[0]).toMatchObject({ id: 'rnd_old', engine: null, dir: null, settings: null })
    expect(manager.state().lastDone).toBeNull()
  })

  it('tells whether the engine project changed after the last output', async () => {
    let fingerprint = 'v4:f1'
    const asked: string[] = []
    const { manager } = makeManager('ok', {
      revision: async (project) => {
        asked.push(project.dir)
        return { commit: 'c1', dirty: true, fingerprint }
      },
    })
    project = HYPERFRAMES
    await manager.start(request('demo_r1', HYPERFRAMES), 'owner')
    await until(() => manager.state().records[0]?.store.state === 'stored')
    expect(manager.state().lastDone).toEqual({ engine: 'hyperframes', dir: 'hf', changed: false })
    fingerprint = 'v4:f2'
    manager.noteSourceChange()
    await until(() => manager.state().lastDone?.changed === true)
    expect(new Set(asked)).toEqual(new Set(['hf']))
  })
})
