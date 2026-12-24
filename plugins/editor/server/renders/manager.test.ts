import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { type EngineProject, ProjectId, type StoreRenderRequest, type StoreRenderResponse } from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  ENGINE_DEFAULTS,
  type RenderSettings,
  type RendersState,
  type StartRenderRequest,
} from '../../shared/renders.ts'
import type { RunnerJob } from './job.ts'
import { BUSY, RenderManager, type RenderManagerOptions, RUNNER_FILE } from './manager.ts'
import { isAlive, spawnRender } from './process.ts'
import { readRevision } from './revision.ts'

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
  root = realpathSync(mkdtempSync(path.join(tmpdir(), 'dfs-renders-')))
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
    write(
      path.join(root, 'bin', 'npx'),
      `#!/usr/bin/env node
const fs = require('node:fs')
const temp = process.env.TMPDIR
const out = process.argv[process.argv.indexOf('--output') + 1]
if (process.platform === 'linux' && Buffer.byteLength(temp + '/com.google.Chrome.XXXXXX/SingletonSocket') > 107) process.exit(1)
fs.mkdirSync(require('node:path').dirname(out), {recursive:true})
fs.writeFileSync(out,fs.realpathSync(temp))
`,
    )
    const { manager } = makeManager('ok', { runner: [process.execPath, RUNNER_FILE] })
    const settings: RenderSettings = { resolution: 2160, fps: 60, quality: 'draft', loudness: null }
    const started = await manager.start(request('demo_r1', { ...HYPERFRAMES, composition: 'x', settings }), 'agent')
    expect(started).toMatchObject({ ok: true, job: { engine: 'hyperframes', dir: 'hf', composition: 'index.html' } })
    const job = lastJob()
    const part = path.join(hyperframesDir, 'out', `.${path.basename(job.workDir)}.part.mp4`)
    expect(job.engineOutput).toBe(part)
    if (job.engine !== 'hyperframes') throw new Error(job.engine)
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
    expect(readFileSync(path.join(hyperframesDir, 'out', 'demo_r1.mp4'), 'utf8')).toBe(path.join(job.workDir, 'tmp'))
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
        '远程出片不联网，剪辑电脑 上缺少 hyperframes@0.10.4：先在 剪辑电脑 上本地出片一次，或安装 hyperframes 0.10.4',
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
      error: expect.stringContaining('剪辑电脑 上缺少 hyperframes 所需的 Chrome'),
    })
    mkdirSync(path.join(root, 'node-only'), { recursive: true })
    symlinkSync(process.execPath, path.join(root, 'node-only', 'node'))
    const noFfmpeg = makeManager('ok', {
      ...remoteEnv('/opt/chrome'),
      env: { PATH: `${path.join(root, 'bin')}:${path.join(root, 'node-only')}`, npm_config_cache: cache },
    }).manager
    expect(await noFfmpeg.start(request('demo_r1', { ...HYPERFRAMES, settings }), 'agent', remote)).toMatchObject({
      ok: false,
      error: expect.stringContaining('剪辑电脑 上未找到 FFmpeg'),
    })
    project = REMOTION
    expect(await noChrome.start(request('demo_r1'), 'agent', remote)).toMatchObject({
      ok: false,
      error: expect.stringContaining('Remotion 工程不支持远程出片'),
    })
    project = HYPERFRAMES
    const { manager } = makeManager('slow', remoteEnv('/opt/chrome'))
    const started = await manager.start(request('demo_r1', { ...HYPERFRAMES, settings }), 'agent', remote)
    expect(started).toMatchObject({ ok: true })
    const job = lastJob()
    const snapshot = job.engineDir
    expect(snapshot.startsWith(path.join(cacheDir, 'renders'))).toBe(true)
    if (job.engine !== 'hyperframes') throw new Error(job.engine)
    expect(job.hyperframes.command[1]).toBe(bin)
    expect(job.notes.join('\n')).toContain(bin)
    expect(job.notes.join('\n')).toContain('/opt/chrome')
    expect(job.hyperframes.args.slice(0, 2)).toEqual(['render', snapshot])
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
    expect(await manager.cancel({ threadPrefix: 'codex:prj_a:thread' })).toMatchObject({
      error: expect.stringContaining('不是这个对话'),
    })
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
    const switched = makeManager('ok', {
      revision: async () => {
        project = REMOTION
        return { commit: null, dirty: false, fingerprint: null }
      },
    }).manager
    await switched.load()
    expect(await switched.start(request('demo_r1', HYPERFRAMES), 'owner')).toMatchObject({
      ok: false,
      error: expect.stringContaining('不是 hf'),
    })
    expect(switched.state().active).toBeNull()
    expect(spawned).toEqual([])
  })

  it('出片前依赖被移走，更新目标说明并拒绝启动', async () => {
    const { manager } = makeManager()
    await manager.load()
    rmSync(path.join(remotionDir, 'node_modules'), { recursive: true })
    const result = await manager.start(request('demo_r1'), 'owner')
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/未安装依赖.*install/) })
    expect(manager.state().targets[0]?.problem).toEqual(!result.ok && result.error)
    expect(spawned).toEqual([])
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
    const { part, out } = lastJob()
    write(part, 'half')
    write(out, 'another video')
    expect(await manager.cancel()).toEqual({ ok: true })
    const record = manager.state().records[0]
    expect(record).toMatchObject({ result: 'canceled', failure: null, store: { state: 'unavailable' } })
    expect(isAlive(runnerPid, null)).toBe(false)
    expect(existsSync(workDir)).toBe(false)
    expect(existsSync(part)).toBe(false)
    expect(readFileSync(out, 'utf8')).toBe('another video')
    for (const kind of ['exit', 'progress', 'jobs'])
      expect(readdirSync(path.join(dataDir, 'renders', kind))).toEqual([])
    expect(stored).toEqual([])
    expect(manager.state().nextRound).toBe(2)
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

  it('同路径换项目后各自收尾，原项目回来仍能接管退出的任务', async () => {
    const a = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'
    const b = 'prj_01BX5ZZKBKACTAV9WEVGEMMVRZ'
    const identify = (id: string) => write(path.join(repoDir, '.dfs/project.json'), JSON.stringify({ id }))
    identify(a)
    const first = makeManager('ok', { projectId: a }).manager
    await first.start(request('demo_r1', { note: 'A' }), 'owner')
    first.close()
    const job = lastJob()
    await until(() => readdirSync(path.join(dataDir, 'renders', 'exit')).some((name) => !name.endsWith('.tmp')))
    renameSync(repoDir, path.join(root, 'original'))
    identify(b)
    cpSync(path.join(root, 'original', 'remotion'), remotionDir, { recursive: true })
    write(job.out, 'B')
    const other = makeManager('ok', { projectId: b }).manager
    await other.load()
    expect(other.state()).toMatchObject({ records: [], active: null })
    expect(await other.start(request('demo_r2', { note: 'B' }), 'owner')).toMatchObject({ ok: true })
    await until(() => !other.rendering && other.state().records[0]?.store.state === 'stored')
    other.close()
    expect(readFileSync(job.out, 'utf8')).toBe('B')
    expect(existsSync(job.workDir)).toBe(true)
    renameSync(repoDir, path.join(root, 'other'))
    renameSync(path.join(root, 'original'), repoDir)
    const second = makeManager('ok', { projectId: a }).manager
    await second.load()
    await until(() => !second.rendering && second.state().records[0]?.store.state === 'stored')
    expect(second.state().records).toMatchObject([{ result: 'done', round: 1, note: 'A' }])
    expect(stored.map((row) => row.note)).toEqual(['B', 'A'])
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
    await until(() => manager.state().records[0]?.store.state === 'failed' && !manager.rendering)
    expect(existsSync(path.join(dataDir, 'renders', 'storing.json'))).toBe(false)
    const record = manager.state().records[0]
    if (!record) throw new Error('missing record')
    expect(record).toMatchObject({ outExists: true, store: { error: '素材库的盘满了' } })
    const file = path.join(repoDir, record.out)
    renameSync(file, `${file}.saved`)
    write(file, 'replacement')
    expect(manager.outPath(record.id)).toBeNull()
    expect(await manager.storeRecord(record.id)).toMatchObject({ ok: false })
    expect(stored).toHaveLength(1)
    renameSync(`${file}.saved`, file)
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
    expect(manager.rendering).toBe(true)
    expect(existsSync(path.join(dataDir, 'renders', 'storing.json'))).toBe(true)
    const retry = manager.storeRecord(manager.state().records[0]?.id as string)
    release({ ok: false, reason: 'full', error: '素材库的盘满了' })
    expect(await retry).toEqual({ ok: true })
    expect(manager.rendering).toBe(false)
    expect(existsSync(path.join(dataDir, 'renders', 'storing.json'))).toBe(false)
    expect(stored).toHaveLength(2)
    expect(manager.state().records[0]?.store).toMatchObject({ state: 'stored' })
  })

  it('keeps the project busy until both rounds have finished storing and clears a stale marker on restart', async () => {
    const releases: ((answer: StoreRenderResponse) => void)[] = []
    const { manager } = makeManager('ok', {
      library: { store: () => new Promise((resolve) => releases.push(resolve)) },
    })
    const marker = path.join(dataDir, 'renders', 'storing.json')
    await manager.start(request('first'), 'owner')
    await until(() => releases.length === 1)
    await manager.start(request('second'), 'owner')
    await until(() => releases.length === 2)
    const last = readFileSync(marker, 'utf8')
    releases[0]?.(storeAnswer)
    expect(await manager.storeRecord(manager.state().records[1]?.id as string)).toEqual({ ok: true })
    expect(readFileSync(marker, 'utf8')).toBe(last)
    releases[1]?.(storeAnswer)
    await until(() => !manager.rendering)
    expect(existsSync(marker)).toBe(false)
    manager.close()
    writeFileSync(marker, last)
    const next = makeManager()
    await next.manager.load()
    expect(next.manager.state().records.map((record) => record.store.state)).toEqual(['stored', 'stored'])
    expect(next.manager.rendering).toBe(false)
    expect(existsSync(marker)).toBe(false)
    expect(stored).toHaveLength(0)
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

  it('旧记录按素材库的成片来源逐条核对，暂时查不到可重开，不能带上无标记的待入库记录', async () => {
    const projectId = ProjectId.parse('prj_01ARYZ6S41TSV4RRFFQ69G5FAV')
    write(path.join(repoDir, '.dfs/project.json'), JSON.stringify({ id: projectId }))
    const origin = { projectId, round: 4, renderedAt: 10, note: 'draft', composition: 'remotion/Main' }
    const row = {
      ...REMOTION,
      id: 'rnd_old',
      revision: { commit: null, dirty: false, fingerprint: null },
      round: 4,
      result: 'done',
      finishedAt: 10,
      note: 'draft',
      name: 'clip',
      out: 'remotion/out/clip.mp4',
      composition: 'Main',
      settings: { ...ENGINE_DEFAULTS, quality: 'draft' },
      store: { state: 'stored', assetId: 'ast_01ARYZ6S41TSV4RRFFQ69G5FAV' },
    }
    const file = path.join(dataDir, 'renders', 'records.json')
    const original = JSON.stringify({
      version: 1,
      records: [
        { ...row, id: 'rnd_missing', store: { state: 'stored', assetId: 'ast_01ARYZ6S41TSV4RRFFQ69G5FAX' } },
        { ...row, id: 'rnd_other', round: 3 },
        row,
        { ...row, id: 'rnd_pending', store: { state: 'pending' } },
      ],
    })
    write(file, original)
    const offline = makeManager('ok', { projectId }).manager
    await offline.load()
    expect(offline.state().records).toEqual([])
    offline.close()
    const asked: string[] = []
    const library = {
      origins: async (id: string) => {
        asked.push(id)
        if (id !== row.store.assetId) throw new Error('素材详情读取失败')
        return [{ ...origin, projectId: ProjectId.parse('prj_01BX5ZZKBKACTAV9WEVGEMMVRZ'), round: 3 }, origin]
      },
      store: async () => storeAnswer,
    }
    const manager = makeManager('ok', { projectId, library }).manager
    await manager.load()
    expect(asked.filter((id) => id === row.store.assetId)).toHaveLength(1)
    expect(manager.state()).toMatchObject({
      records: [{ id: 'rnd_old' }],
      nextRound: 5,
      settings: { quality: 'draft' },
    })
    expect(readFileSync(file, 'utf8')).toBe(original)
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

  it('counts changes in the rendered project but not its own unignored output', async () => {
    execFileSync('git', ['init', '-q'], { cwd: repoDir })
    const { manager } = makeManager('ok', { revision: undefined })
    project = HYPERFRAMES
    await manager.start(request('demo_r1', HYPERFRAMES), 'owner')
    await until(() => manager.state().records[0]?.store.state === 'stored')
    expect(manager.state().lastDone).toEqual({ engine: 'hyperframes', dir: 'hf', changed: false })
    write(path.join(remotionDir, 'src', 'index.ts'), 'other project')
    expect(await manager.revisionOf(project)).toEqual(manager.state().records[0]?.revision)
    const source = path.join(hyperframesDir, 'index.html')
    const original = readFileSync(source, 'utf8')
    write(source, 'edited')
    manager.noteSourceChange()
    await until(() => manager.state().lastDone?.changed === true)
    write(source, original)
    manager.noteSourceChange()
    await until(() => manager.state().lastDone?.changed === false)
    const motion = path.join(hyperframesDir, '.hyperframes', 'studio-motion.json')
    write(path.join(hyperframesDir, '.hyperframes', 'video-state.json'), '{}')
    await manager.recheck()
    expect(manager.state().lastDone?.changed).toBe(false)
    write(motion, '{}')
    await manager.recheck()
    expect(manager.state().lastDone?.changed).toBe(true)
    rmSync(motion)
    await manager.recheck()
    expect(manager.state().lastDone?.changed).toBe(false)
    write(path.join(hyperframesDir, 'out', 'demo_r1.mp4'), 'replacement')
    manager.noteSourceChange()
    await until(() => manager.state().lastDone?.changed === true)
    project = REMOTION
    manager.noteEnginesChange()
    expect(manager.state().lastDone).toBeNull()
    expect(manager.state().records[0]?.dir).toBe('hf')
  })

  it('compares a v4 render with earlier outputs still in its fingerprint', async () => {
    execFileSync('git', ['init', '-q'], { cwd: repoDir })
    const { manager } = makeManager('ok', {
      revision: () => readRevision(repoDir, remotionDir, undefined, { legacy: true, files: new Set() }),
    })
    for (const name of ['first', 'second']) {
      expect(await manager.start(request(name), 'owner')).toMatchObject({ ok: true })
      await until(() => !manager.rendering)
    }
    manager.close()
    const reopened = makeManager('ok', { revision: undefined }).manager
    await reopened.load()
    expect(reopened.state().records[0]).toMatchObject({ name: 'second', result: 'done' })
    expect(reopened.state().lastDone?.changed).toBe(false)
    write(path.join(remotionDir, 'public', 'out', 'second.mp4'), 'input')
    reopened.noteSourceChange()
    await until(() => reopened.state().lastDone?.changed === true)
  })
})
