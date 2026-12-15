import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FrameGrabber, type FrameWorker, missingDependenciesMessage, WorkerError } from './grabber.ts'
import type { StillsRequest, WorkerFailure, WorkerRequest, WorkerResults } from './protocol.ts'

const composition = { id: 'Main', width: 1080, height: 1920, fps: 30, durationInFrames: 900 }

class FakeWorker implements FrameWorker {
  readonly requests: WorkerRequest[] = []
  alive = true
  closed = false
  bundleFailure: WorkerFailure | null = null
  tempDir = ''

  async request<K extends WorkerRequest['kind']>(typed: Extract<WorkerRequest, { kind: K }>) {
    const request: WorkerRequest = typed
    this.requests.push(request)
    if (request.kind === 'bundle') {
      if (this.bundleFailure) throw new WorkerError(this.bundleFailure)
      mkdirSync(request.outDir, { recursive: true })
      writeFileSync(path.join(request.outDir, 'index.html'), '<html>')
      return { ok: true } as WorkerResults[K]
    }
    if (request.kind === 'compositions') return [composition] as WorkerResults[K]
    if (request.kind === 'check-spans' || request.kind === 'check-render')
      return { composition, frames: [], probed: true } as unknown as WorkerResults[K]
    const stills: StillsRequest = request
    return {
      composition,
      frames: stills.targets.map((target) =>
        'frame' in target && target.frame === 13
          ? { frame: 13, ok: false, target, error: '帧 13：boom' }
          : {
              frame: 'frame' in target ? target.frame : 0,
              ok: true,
              jpeg: new Uint8Array([1]),
              width: 540,
              height: 960,
            },
      ),
    } as WorkerResults[K]
  }

  async close() {
    this.closed = true
    this.alive = false
  }
}

let cacheDir: string
let workers: FakeWorker[]
let fingerprint: string
let missing: string[]

let maxImageSide: number

function grabber(options: { idleMs?: number } = {}) {
  return new FrameGrabber({
    layout: { remotionDir: '/work/video/remotion', entryFile: '/work/video/remotion/src/index.ts', publicDir: '/p' },
    cacheDir,
    missingDependencies: () => missing,
    maxImageSide: () => maxImageSide,
    fingerprint: async () => fingerprint,
    spawn: (_remotionDir, tempDir) => {
      const worker = new FakeWorker()
      worker.tempDir = tempDir
      workers.push(worker)
      return worker
    },
    ...options,
  })
}

function kinds(worker: FakeWorker | undefined) {
  return worker?.requests.map((request) => request.kind)
}

beforeEach(() => {
  cacheDir = mkdtempSync(path.join(tmpdir(), 'editor-frames-'))
  workers = []
  fingerprint = 'v1'
  missing = []
  maxImageSide = 960
})

afterEach(() => rmSync(cacheDir, { recursive: true, force: true }))

describe('截帧前打包', () => {
  it('第一次截帧先打包到缓存目录，打包结果放在剪辑插件的缓存里', async () => {
    const frames = grabber()
    const result = await frames.grab({ composition: null, targets: [{ frame: 0 }] })
    expect(result.ok).toBe(true)
    expect(kinds(workers[0])).toEqual(['bundle', 'stills'])
    const bundle = workers[0]?.requests[0]
    expect(bundle?.kind === 'bundle' && bundle.outDir).toBe(path.join(cacheDir, 'frames', 'bundle'))
    expect(bundle?.kind === 'bundle' && bundle.webpackCacheDir).toBe(path.join(cacheDir, 'frames', 'webpack'))
    await frames.close()
  })

  it('打包时把量化检查的脚本放在入口前面；检查和截帧共用一个进程、一份打包', async () => {
    const frames = grabber()
    await frames.checkSpans({ composition: null, everySeconds: 0.5 }, 1000)
    const bundle = workers[0]?.requests[0]
    const probeFile = path.join(cacheDir, 'frames', 'check-probe.js')
    expect(bundle?.kind === 'bundle' && bundle.probeFile).toBe(probeFile)
    expect(readFileSync(probeFile, 'utf8')).toContain('__dfs_check__')
    const render = {
      composition: 'Main',
      firstFrame: 0,
      lastFrame: 29,
      every: 8,
      layout: true,
      scale: 0.13,
      video: '/v.mp4',
      audio: null,
    }
    expect(await frames.checkRender(render, 1000)).toMatchObject({ ok: true, probed: true })
    await frames.grab({ composition: null, targets: [{ frame: 0 }] })
    expect(kinds(workers[0])).toEqual(['bundle', 'check-spans', 'check-render', 'stills'])
    expect(workers[0]?.requests[2]).toMatchObject({ kind: 'check-render', ...render })
    await frames.close()
  })

  it('换了检查脚本的版本时，以前的打包结果不再用', async () => {
    mkdirSync(path.join(cacheDir, 'frames', 'bundle'), { recursive: true })
    writeFileSync(path.join(cacheDir, 'frames', 'bundle', 'index.html'), '<html>')
    writeFileSync(path.join(cacheDir, 'frames', 'bundle.json'), JSON.stringify({ fingerprint: 'v1' }))
    const frames = grabber()
    await frames.grab({ composition: null, targets: [{ frame: 0 }] })
    expect(kinds(workers[0])).toEqual(['bundle', 'stills'])
    await frames.close()
  })

  it('源文件没变就不重打包，变了下一次截帧前重打', async () => {
    const frames = grabber()
    await frames.grab({ composition: null, targets: [{ frame: 0 }] })
    await frames.compositions()
    fingerprint = 'v2'
    await frames.grab({ composition: 'Main', targets: [{ frame: 1 }] })
    expect(kinds(workers[0])).toEqual(['bundle', 'stills', 'compositions', 'bundle', 'stills'])
    await frames.close()
  })

  it('先打包（打开选择时）：之后截帧不用再打；打包失败不抛出', async () => {
    const frames = grabber()
    await frames.warm()
    await frames.grab({ composition: null, targets: [{ frame: 0 }] })
    expect(kinds(workers[0])).toEqual(['bundle', 'stills'])
    missing = ['remotion']
    await expect(frames.warm()).resolves.toBeUndefined()
    await frames.close()
  })

  it('重启后认得上次的打包结果', async () => {
    await grabber().grab({ composition: null, targets: [{ frame: 0 }] })
    const again = grabber()
    await again.grab({ composition: null, targets: [{ frame: 0 }] })
    expect(kinds(workers[1])).toEqual(['stills'])
    await again.close()
  })

  it('打包失败时返回编译错误，下一次照样重试', async () => {
    const frames = grabber()
    const failure: WorkerFailure = {
      kind: 'bundle',
      message: '项目代码打包失败',
      problems: [{ file: 'src/Root.tsx', line: 3, column: 1, message: 'Unexpected "<"' }],
    }
    await frames.grab({ composition: null, targets: [{ frame: 0 }] })
    fingerprint = 'v2'
    const worker = workers[0] as FakeWorker
    worker.bundleFailure = failure
    expect(await frames.grab({ composition: null, targets: [{ frame: 0 }] })).toEqual({ ok: false, failure })
    worker.bundleFailure = null
    expect((await frames.grab({ composition: null, targets: [{ frame: 0 }] })).ok).toBe(true)
    expect(kinds(worker)).toEqual(['bundle', 'stills', 'bundle', 'bundle', 'stills'])
    await frames.close()
  })

  it('项目没装依赖时不起进程，直接说明', async () => {
    missing = ['@remotion/cli', 'remotion']
    const result = await grabber().grab({ composition: null, targets: [{ frame: 0 }] })
    expect(result).toEqual({
      ok: false,
      failure: { kind: 'dependencies', message: missingDependenciesMessage(['@remotion/cli', 'remotion']) },
    })
    expect(workers).toEqual([])
  })
})

describe('截帧', () => {
  it('某一帧出错只影响那一帧', async () => {
    const frames = grabber()
    const result = await frames.grab({ composition: 'Main', targets: [{ frame: 12 }, { frame: 13 }, { seconds: 1 }] })
    expect(result.ok && result.frames.map((frame) => frame.ok)).toEqual([true, false, true])
    expect(result.ok && result.composition).toEqual(composition)
    const stills = workers[0]?.requests[1]
    expect(stills?.kind === 'stills' && [stills.maxSide, stills.frameTimeoutMs, stills.targets.length]).toEqual([
      960, 30_000, 3,
    ])
    await frames.close()
  })

  it('长边按截帧那一刻的设置，不用重新打包', async () => {
    const frames = grabber()
    await frames.grab({ composition: 'Main', targets: [{ frame: 1 }] })
    maxImageSide = 1600
    await frames.grab({ composition: 'Main', targets: [{ frame: 2 }] })
    const sides = workers[0]?.requests.flatMap((request) => (request.kind === 'stills' ? [request.maxSide] : []))
    expect(sides).toEqual([960, 1600])
    expect(kinds(workers[0])?.filter((kind) => kind === 'bundle')).toHaveLength(1)
    await frames.close()
  })

  it('截帧进程的临时目录在缓存目录里（不用 /tmp），每起一个进程先清空', async () => {
    const frames = grabber()
    await frames.grab({ composition: null, targets: [{ frame: 0 }] })
    const tempDir = path.join(cacheDir, 'frames', 'tmp')
    expect(workers[0]?.tempDir).toBe(tempDir)
    expect(existsSync(tempDir)).toBe(true)
    writeFileSync(path.join(tempDir, 'left-over.mov'), 'x')
    ;(workers[0] as FakeWorker).alive = false
    await frames.grab({ composition: null, targets: [{ frame: 0 }] })
    expect(workers[1]?.tempDir).toBe(tempDir)
    expect(readdirSync(tempDir)).toEqual([])
    await frames.close()
  })

  it('进程死了下一次重新起一个', async () => {
    const frames = grabber()
    await frames.grab({ composition: null, targets: [{ frame: 0 }] })
    ;(workers[0] as FakeWorker).alive = false
    await frames.grab({ composition: null, targets: [{ frame: 0 }] })
    expect(workers).toHaveLength(2)
    await frames.close()
  })

  it('空闲一段时间后关掉进程（连同浏览器）', async () => {
    const frames = grabber({ idleMs: 20 })
    await frames.grab({ composition: null, targets: [{ frame: 0 }] })
    await new Promise((resolve) => setTimeout(resolve, 80))
    expect(workers[0]?.closed).toBe(true)
    await frames.grab({ composition: null, targets: [{ frame: 0 }] })
    expect(workers).toHaveLength(2)
    await frames.close()
    expect(workers[1]?.closed).toBe(true)
  })

  it('同一时间只跑一个请求', async () => {
    const frames = grabber()
    const results = await Promise.all([
      frames.grab({ composition: null, targets: [{ frame: 0 }] }),
      frames.compositions(),
      frames.grab({ composition: null, targets: [{ frame: 1 }] }),
    ])
    expect(results.every((result) => result.ok)).toBe(true)
    expect(kinds(workers[0])).toEqual(['bundle', 'stills', 'compositions', 'stills'])
    await frames.close()
  })
})

describe('点选优先', () => {
  it('点选的截图排在已经排着的助手截帧前面，正在截的那一批截完就轮到它', async () => {
    const frames = grabber()
    const first = frames.grab({ composition: null, targets: [{ frame: 1 }, { frame: 2 }] })
    const second = frame(frames, 3)
    const third = frame(frames, 4)
    const pick = frames.grab({ composition: null, targets: [{ frame: 5 }] }, true)
    await Promise.all([first, second, third, pick])
    const order = workers[0]?.requests.flatMap((request) =>
      request.kind === 'stills' ? request.targets.map((target) => ('frame' in target ? target.frame : -1)) : [],
    )
    expect(order).toEqual([1, 2, 5, 3, 4])
    await frames.close()
  })

  it('助手截帧按请求里的长边渲染', async () => {
    const frames = grabber()
    await frames.grab({ composition: null, targets: [{ frame: 0 }], maxSide: 480 })
    const stills = workers[0]?.requests.find((request) => request.kind === 'stills')
    expect(stills?.kind === 'stills' && stills.maxSide).toBe(480)
    await frames.close()
  })
})

function frame(frames: FrameGrabber, at: number) {
  return frames.grab({ composition: null, targets: [{ frame: at }] })
}
