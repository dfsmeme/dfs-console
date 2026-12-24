import { codexThreadKey } from '@dfs/contracts'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { describe, expect, it } from 'vitest'
import { ENGINE_DEFAULTS, type RenderJob, type RenderRecord, type RendersState } from '../../shared/renders.ts'
import { instructionsFor } from '../mcp.ts'
import {
  CANCEL_RENDER,
  callRenderTool,
  parseRenderArguments,
  RENDER,
  RENDER_STATUS,
  type RenderTools,
  rendersLink,
  renderToolsList,
} from './tools.ts'

const PROJECT = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'
const HF = { engine: 'hyperframes' as const, dir: 'hf' }

const job: RenderJob = {
  id: 'rnd_1',
  round: 3,
  name: 'demo_r3',
  engine: 'remotion',
  dir: 'remotion',
  composition: 'Main',
  settings: ENGINE_DEFAULTS,
  note: '',
  by: 'agent',
  startedAt: 0,
  out: 'remotion/out/demo_r3.mp4',
  phase: 'rendering',
  stage: 'video',
  stageStartedAt: 0,
  frames: 450,
  total: 1800,
  percent: 25,
  etaMs: 90_000,
  logTail: ['ok 0-599'],
  revision: { commit: null, dirty: false, fingerprint: null },
}

const failed: RenderRecord = {
  id: 'rnd_0',
  round: 2,
  attempt: 3,
  name: 'demo_r2',
  engine: 'remotion',
  dir: 'remotion',
  composition: 'Main',
  settings: { resolution: 720, fps: null, quality: 'draft', loudness: -14 },
  note: '换了开头',
  by: 'owner',
  startedAt: 0,
  finishedAt: 120_000,
  result: 'failed',
  revision: { commit: null, dirty: false, fingerprint: null },
  out: 'remotion/out/demo_r2.mp4',
  outExists: false,
  failure: { stage: 'audio', code: 'loudness', reason: '统一响度时 ffmpeg 出错了（报错在日志里）', exitCode: 1 },
  logTail: ['Error: MainAudio 出错了', '声音渲染失败'],
  hasLog: true,
  stages: {},
  media: null,
  store: { state: 'unavailable', assetId: null, error: null, at: null },
}

function state(patch: Partial<RendersState> = {}): RendersState {
  return {
    active: null,
    records: [],
    nextRound: 3,
    defaultName: 'demo_r3',
    projectName: '003_demo',
    targets: [{ ...HF, outDir: 'hf/out', canChangeFps: true, runner: null, network: null, problem: null }],
    settings: { resolution: null, fps: 60, quality: 'high', loudness: -14 },
    library: true,
    lastDone: null,
    ...patch,
  }
}

function textOf(result: CallToolResult) {
  return result.content.map((part) => (part.type === 'text' ? part.text : '')).join('\n')
}

function fakeTools(current: { value: RendersState }, calls: unknown[] = []): RenderTools {
  return {
    state: async () => current.value,
    start: async (request, by) => {
      calls.push([request, by])
      return { ok: true, job: { ...job, name: request.name, by } }
    },
    cancel: async () => ({ ok: true }),
    waitForChange: async () => {
      current.value = state({ records: [{ ...failed, ...HF }] })
    },
    now: () => 30_000,
  }
}

describe('render tools', () => {
  it('render the project engine only; the rule about terminal renders lives in the agent rules', () => {
    const tools = renderToolsList()
    expect(tools.map((tool) => tool.name)).toEqual([RENDER, RENDER_STATUS, CANCEL_RENDER])
    const render = tools[0]
    expect(render?.inputSchema.properties?.dir).toBeUndefined()
    expect(JSON.stringify(tools)).not.toMatch(/hyperframes|remotion/i)
    expect(instructionsFor(true)).not.toContain('不要自己在终端里跑')
    expect(instructionsFor(true)).not.toContain('render_status')
  })

  it('renders the project engine with the next round and the settings used last time', async () => {
    expect(parseRenderArguments({}, state())).toEqual({
      ...HF,
      composition: 'Main',
      name: 'demo_r3',
      note: '',
      settings: { resolution: null, fps: 60, quality: 'high', loudness: -14 },
    })
    expect(parseRenderArguments({ name: 'x.mp4' }, state())).toMatchObject({ name: 'x', ...HF })
    expect(parseRenderArguments({ composition: '' }, state())).toBe('composition 要是合成 id（字符串）')
    expect(parseRenderArguments({}, state({ targets: [] }))).toContain('没有项目')
    expect(
      parseRenderArguments({ resolution: '720p', fps: 'default', quality: 'default', loudness: 'off' }, state()),
    ).toMatchObject({ settings: { resolution: 720, fps: null, quality: null, loudness: null } })
    expect(parseRenderArguments({ loudness: '-16' }, state())).toMatchObject({ settings: { loudness: -16 } })
    expect(parseRenderArguments({ loudness: '-80' }, state())).toContain('响度')
    expect(parseRenderArguments({ resolution: '8k' }, state())).toContain('resolution')
    const calls: unknown[] = []
    const result = await callRenderTool(fakeTools({ value: state() }, calls), RENDER, { note: '改了字幕' }, PROJECT)
    expect(calls).toEqual([[expect.objectContaining({ ...HF, name: 'demo_r3', note: '改了字幕' }), 'agent']])
    expect(textOf(result)).toContain('render_status')
    expect(textOf(result)).toContain('出片要求')
    expect(textOf(result)).toContain(rendersLink(PROJECT) as string)
  })

  it('reports the stage, percentage and estimate of the running render', async () => {
    const result = await callRenderTool(fakeTools({ value: state({ active: job }) }), RENDER_STATUS, {}, PROJECT)
    const text = textOf(result)
    expect(text).toContain('画面 25%')
    expect(text).toContain('450 / 1,800 帧')
    expect(text).toContain('估计还要 约 2 分')
  })

  it('waits for the render to end and then explains the failure with the log', async () => {
    const current = { value: state({ active: job }) }
    const text = textOf(await callRenderTool(fakeTools(current), RENDER_STATUS, { wait_seconds: 5 }, PROJECT))
    expect(text).toContain('出片失败')
    expect(text).toContain('停在：声音')
    expect(text).toContain('出片要求：分辨率 短边 720p')
    expect(text).toContain('Error: MainAudio 出错了')
  })

  it('远程会话：出片带上"远程"，结果写明成片留在那台电脑、地址要在那台打开，出完回一张最后一帧的缩略图', async () => {
    const calls: unknown[] = []
    const thread = 'remote:peer_1:thr_1'
    const tools: RenderTools = {
      ...fakeTools({ value: state() }),
      start: async (request, by, options) => {
        calls.push([by, options])
        return { ok: true, job: { ...job, name: request.name, by } }
      },
      thumbnail: async (id) => (id === 'rnd_9' ? Buffer.from('jpeg') : null),
    }
    const started = textOf(await callRenderTool(tools, RENDER, {}, PROJECT, thread))
    expect(calls).toEqual([['agent', { remote: true, thread, machine: null }]])
    expect(started).toContain('只读快照')
    expect(started).toContain(`要在那台电脑本机（或连着它的设备）上打开：${rendersLink(PROJECT)}`)
    const done: RenderRecord = {
      ...failed,
      ...HF,
      id: 'rnd_9',
      result: 'done',
      outExists: true,
      failure: null,
      store: {
        state: 'stored',
        assetId: 'ast_01ARYZ6S41TSV4RRFFQ69G5FAV' as RenderRecord['store']['assetId'],
        error: null,
        at: 1,
      },
    }
    const status = await callRenderTool(
      { ...tools, state: async () => state({ records: [done] }) },
      RENDER_STATUS,
      {},
      PROJECT,
      thread,
    )
    expect(textOf(status)).toContain('不传回来')
    expect(status.content.at(-1)).toEqual({
      type: 'image',
      data: Buffer.from('jpeg').toString('base64'),
      mimeType: 'image/jpeg',
    })
    const previous = await callRenderTool(
      { ...tools, state: async () => state({ records: [{ ...done, dir: 'other' }] }) },
      RENDER_STATUS,
      {},
      PROJECT,
      thread,
    )
    expect(previous.content.some((part) => part.type === 'image')).toBe(false)
    expect(textOf(previous)).toContain('other')
    const local = await callRenderTool(
      { ...tools, state: async () => state({ records: [done] }) },
      RENDER_STATUS,
      {},
      PROJECT,
    )
    expect(local.content.some((part) => part.type === 'image')).toBe(false)
  })

  it('cancels', async () => {
    const result = await callRenderTool(fakeTools({ value: state({ active: job }) }), CANCEL_RENDER, {}, PROJECT)
    expect(result.isError).toBe(false)
    expect(textOf(result)).toContain('停下了')
  })

  it('Codex 对话出的片记着是哪个对话，停也只停自己的；普通对话照旧', async () => {
    const codex = codexThreadKey(PROJECT, '01a2a486-bbc5-7291')
    const seen: unknown[] = []
    const tools: RenderTools = {
      ...fakeTools({ value: state() }),
      start: async (_request, _by, origin) => {
        seen.push(origin)
        return { ok: true, job }
      },
      cancel: async (options) => {
        seen.push(options)
        return { ok: true }
      },
    }
    for (const thread of [codex, 'thr_a']) {
      await callRenderTool(tools, RENDER, {}, PROJECT, thread)
      await callRenderTool(tools, CANCEL_RENDER, {}, PROJECT, thread)
    }
    expect(seen).toEqual([{ thread: codex }, { threadPrefix: codex }, undefined, undefined])
  })
})
