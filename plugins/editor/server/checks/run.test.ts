import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { CheckManager } from './manager.ts'
import { runChecks } from './run.ts'
import type { CaptureRequest, CheckSession } from './session.ts'
import { parseThresholds, type Thresholds } from './thresholds.ts'
import { callCheckTool, checkTool, parseCheckArguments } from './tool.ts'
import type { ChunkCapture, Discovery, LayoutSample } from './types.ts'

const dir = mkdtempSync(path.join(tmpdir(), 'checks-run-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const discovery: Discovery = {
  width: 1080,
  height: 1920,
  fps: 30,
  duration: 6,
  frames: 180,
  spans: [
    { name: 'a', start: 0, end: 3, kind: 'marker' },
    { name: 'b', start: 3, end: 6, kind: 'marker' },
  ],
}

function foot(t: number): LayoutSample {
  return {
    t,
    w: 1080,
    h: 1920,
    media: [],
    texts: [
      { s: '#foot', x: '记得关注我', o: 1, r: [140, 1640, 460, 1728], l: [[140, 1640, 460, 1728]], c: null, cs: null },
    ],
  }
}

class FakeSession implements CheckSession {
  label = '假工程'
  captures: CaptureRequest[] = []
  delayMs = 0
  closed = false

  async discover() {
    return discovery
  }

  async capture(request: CaptureRequest): Promise<ChunkCapture> {
    this.captures.push(request)
    if (this.delayMs) await new Promise((resolve) => setTimeout(resolve, this.delayMs))
    const layout: LayoutSample[] = []
    for (let t = request.chunk.from; t < request.chunk.to; t += 0.25) layout.push(foot(t))
    return { from: request.chunk.from, to: request.chunk.to, video: null, audio: null, layout }
  }

  async clips() {
    return { clips: [], notes: [] }
  }

  async close() {
    this.closed = true
  }
}

function thresholds(raw?: unknown): Thresholds {
  const parsed = parseThresholds(raw)
  if (typeof parsed === 'string') throw new Error(parsed)
  return parsed
}

function context(session: CheckSession, extra: Partial<Parameters<typeof runChecks>[1]> = {}) {
  return {
    session,
    panels: async () => ({ board: null, note: null }),
    workDir: path.join(dir, 'work'),
    signal: new AbortController().signal,
    onProgress: () => {},
    ...extra,
  }
}

describe('一次检查', () => {
  it('按镜头分组列出没过的项、时刻和用的阈值', async () => {
    const outcome = await runChecks(
      {
        engine: 'remotion',
        shots: null,
        kinds: ['layout'],
        thresholds: thresholds({ layout_tolerance_px: 4 }),
        voice: null,
      },
      context(new FakeSession()),
    )
    if (!outcome.ok) throw new Error(outcome.error)
    expect(outcome.failed).toBe(2)
    const lines = outcome.text.split('\n')
    expect(lines[1]).toBe('范围：整片，2 段（按镜头的标记或代码里的段分）')
    expect(lines[2]).toBe('结果：没过 2 项（a 排版；b 排版）')
    expect(outcome.text).toContain('镜头的标记 a  0.00–3.00 秒\n- 排版【没过】量了 12 次。没过：')
    expect(outcome.text).toContain('「记得关注我」（#foot）出了要读的字该在的区域（x 60–930、y 200–1500）的下边 228px')
    expect(outcome.text).toContain('最严重在 3.00 秒（第 90 帧）')
    expect(lines.at(-1)).toBe('用的阈值（传入 1 项，其余用默认）：排版容差 4 px（传入）')
  })

  it('只查一部分时只渲那几段', async () => {
    const session = new FakeSession()
    const outcome = await runChecks(
      { engine: 'remotion', shots: ['b'], kinds: ['layout'], thresholds: thresholds(), voice: null },
      context(session),
    )
    expect(outcome.ok && outcome.text.split('\n')[1]).toBe('范围：b')
    expect(session.captures.map((request) => [request.chunk.from, request.chunk.to])).toEqual([[3, 6]])
    const unknown = await runChecks(
      { engine: 'remotion', shots: ['zz'], kinds: ['layout'], thresholds: thresholds(), voice: null },
      context(session),
    )
    expect(unknown).toEqual({ ok: false, error: '片子里找不到 zz。能查的：a、b' })
  })

  it('找镜头没成时写明卡在这一步、还没渲', async () => {
    const session = new FakeSession()
    session.discover = async () => {
      throw new Error('页面没打开')
    }
    const outcome = await runChecks(
      { engine: 'hyperframes', shots: null, kinds: ['layout'], thresholds: thresholds(), voice: null },
      context(session),
    )
    expect(outcome).toEqual({ ok: false, error: '卡在「读合成、找镜头」这一步，一段都还没渲：页面没打开' })
    expect(session.captures).toEqual([])
  })

  it('到了时限停下渲染，写明查到哪、哪几段没查完，查完的照样给', async () => {
    const session = new FakeSession()
    session.discover = async () => ({
      ...discovery,
      duration: 20,
      frames: 600,
      spans: [
        { name: 'a', start: 0, end: 10, kind: 'marker' as const },
        { name: 'b', start: 10, end: 20, kind: 'marker' as const },
      ],
    })
    let clock = 0
    session.capture = async (request) => {
      clock += 4000
      return FakeSession.prototype.capture.call(session, request)
    }
    const outcome = await runChecks(
      { engine: 'remotion', shots: null, kinds: ['layout'], thresholds: thresholds(), voice: null },
      context(session, { limitMs: 3000, now: () => clock }),
    )
    if (!outcome.ok) throw new Error(outcome.error)
    expect(outcome.text).toContain('超时：限时 3 秒，查到 10.00 秒为止，b 没查完')
    expect(outcome.text).toContain('镜头的标记 b  10.00–20.00 秒\n- 没查到（超时前没轮到）')
    expect(outcome.text).toContain('镜头的标记 a  0.00–10.00 秒\n- 排版【没过】')
  })
})

describe('检查的工具和排队', () => {
  const project = { engine: 'hyperframes' as const, dir: '.' }

  function tools(session: FakeSession, revision: { value: string | null }) {
    const manager = new CheckManager({
      cacheDir: dir,
      session: async () => session,
      panels: async () => ({ board: null, note: null }),
      revision: async () => revision.value,
    })
    return { manager, project: () => project as typeof project | null }
  }

  it('参数：查项目的工程，没有工程时说明；checks 和阈值不对时说明，wait_seconds 最多 50', () => {
    const fake = tools(new FakeSession(), { value: null })
    const parsed = parseCheckArguments({ checks: ['layout'], thresholds: { corner_min: 12 }, wait_seconds: 90 }, fake)
    if (typeof parsed === 'string') throw new Error(parsed)
    expect(parsed.wait).toBe(50)
    expect(parsed.request).toMatchObject({ engine: 'hyperframes', dir: '.', composition: null, kinds: ['layout'] })
    expect(parseCheckArguments({}, { ...fake, project: () => null })).toContain('没有工程')
    expect(parseCheckArguments({ checks: ['color'] }, fake)).toContain('checks 只能是')
    expect(parseCheckArguments({ thresholds: { corner_min: 'x' } }, fake)).toContain('要是数字')
    expect(parseCheckArguments({ shots: 'p1' }, fake)).toBe('shots 要是字符串的数组')
  })

  it('取阈值的规矩只在 thresholds 参数的说明里，每个阈值写了默认值', () => {
    const tool = checkTool()
    expect(tool.description).not.toContain('用法里取')
    const thresholdSchema = (
      tool.inputSchema.properties as Record<
        string,
        { description: string; properties: Record<string, { description: string }> }
      >
    ).thresholds
    expect(thresholdSchema?.description).toContain('从主风格这一环节的用法里取数')
    expect(thresholdSchema?.properties.corner_min?.description).toContain('默认 8')
  })

  it('查完前回进度；同样的参数接着等；工程没改过时直接给上次的结果，改过就重查', async () => {
    const session = new FakeSession()
    session.delayMs = 80
    const revision = { value: 'r1' as string | null }
    const fake = tools(session, revision)
    const args = { checks: ['layout'], wait_seconds: 0 }
    const first = await callCheckTool(fake, args)
    expect((first.content[0] as { text: string }).text).toMatch(/^还在查/)
    const second = await callCheckTool(fake, { ...args, wait_seconds: 5 })
    expect((second.content[0] as { text: string }).text).toContain('结果：没过 2 项')
    expect(session.captures).toHaveLength(1)
    const reused = await callCheckTool(fake, { ...args, wait_seconds: 5 })
    expect((reused.content[0] as { text: string }).text).toMatch(/^工程从上次查完以后没改过/)
    expect(session.captures).toHaveLength(1)
    revision.value = 'r2'
    await callCheckTool(fake, { ...args, wait_seconds: 5 })
    expect(session.captures).toHaveLength(2)
    expect(session.closed).toBe(true)
  })

  it('没查成时返回错误', async () => {
    const fake = tools(new FakeSession(), { value: null })
    const failed = await callCheckTool(fake, { shots: ['nope'], wait_seconds: 5 })
    expect(failed.isError).toBe(true)
    expect((failed.content[0] as { text: string }).text).toBe('没查成：片子里找不到 nope。能查的：a、b')
  })
})
