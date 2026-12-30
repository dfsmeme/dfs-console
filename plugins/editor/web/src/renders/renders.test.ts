import { describe, expect, it } from 'vitest'
import {
  buttonText,
  durationText,
  etaText,
  failureText,
  jobStageText,
  mediaText,
  recordLine,
  recordTitle,
  settingsText,
} from '../../../shared/render-text'
import type { RenderJob, RenderRecord } from '../../../shared/renders'
import {
  clockText,
  compositionPicker,
  defaultComposition,
  handoffOf,
  isRendersPath,
  nameProblem,
  pickTarget,
  recordOfRound,
  remotionTarget,
  renderSourceOf,
  rendersOpenRequest,
  rendersParamsOf,
  retroHandoff,
  stageSteps,
  storeStatusOf,
  withoutRendersParams,
} from './renders'

const revision = { commit: null, dirty: false, fingerprint: null }

function record(patch: Partial<RenderRecord> = {}): RenderRecord {
  return {
    id: 'rnd_1',
    round: 3,
    attempt: 4,
    name: 'demo_r3',
    engine: 'remotion',
    dir: 'remotion',
    composition: 'Main',
    settings: { resolution: null, fps: null, quality: null, loudness: -14 },
    note: '',
    by: 'owner',
    startedAt: 0,
    finishedAt: 125_000,
    result: 'done',
    revision,
    out: 'remotion/out/demo_r3.mp4',
    outExists: true,
    failure: null,
    logTail: [],
    hasLog: true,
    stages: {},
    media: null,
    store: {
      state: 'stored',
      assetId: 'ast_01ARYZ6S41TSV4RRFFQ69G5FAV' as RenderRecord['store']['assetId'],
      error: null,
      at: 1,
    },
    ...patch,
  }
}

const job: Pick<RenderJob, 'stage' | 'phase' | 'percent'> = {
  stage: 'video',
  phase: 'rendering',
  percent: 42,
}

describe('renders page helpers', () => {
  it('calls a done render by its round and one that did not finish by its attempt', () => {
    expect(recordTitle(record())).toBe('第 3 轮')
    expect(recordTitle(record({ result: 'canceled' }))).toBe('第 4 次出片')
    expect(recordLine(record())).toMatch(/^第 3 轮 demo_r3：已完成/)
    expect(recordLine(record({ result: 'canceled' }))).toMatch(/^第 4 次出片（要出第 3 轮 demo_r3）：已停止/)
  })

  it('knows its own address and how to be opened', () => {
    expect(isRendersPath('/projects/p/plugins/editor/renders', '/projects/p/plugins/editor/')).toBe(true)
    expect(isRendersPath('/projects/p/plugins/editor/viewer', '/projects/p/plugins/editor/')).toBe(false)
    expect(rendersOpenRequest()).toEqual({ plugin: 'editor', window: 'renders' })
    expect(rendersOpenRequest({ round: '3' })).toEqual({ plugin: 'editor', window: 'renders', params: { round: '3' } })
    expect(rendersParamsOf(new URLSearchParams('round=3&owner=x'))).toEqual({ round: 3, section: null })
    expect(rendersParamsOf({ round: 'x' })).toEqual({ round: null, section: null })
    expect(withoutRendersParams('?round=3&owner=x')).toBe('?owner=x')
  })

  it('defaults to Main', () => {
    expect(defaultComposition([{ id: 'Intro' }, { id: 'Main' }])).toBe('Main')
    expect(defaultComposition([{ id: 'Intro' }])).toBe('Intro')
    expect(defaultComposition([])).toBe('Main')
  })

  it('keeps the composition picker shut while the list is read and never opens it empty', () => {
    const main = { id: 'Main', width: 1080, height: 1920, fps: 30, durationInFrames: 900 }
    expect(compositionPicker({ list: [], loading: true }, 'Main')).toEqual({
      disabled: true,
      items: [{ id: 'Main', meta: null }],
    })
    expect(compositionPicker({ list: [], loading: false }, 'Main')).toEqual({
      disabled: false,
      items: [{ id: 'Main', meta: null }],
    })
    expect(compositionPicker({ list: [{ ...main, id: 'Intro' }, main], loading: false }, 'Main').items).toEqual([
      { id: 'Intro', meta: '1080×1920 · 30 秒' },
      { id: 'Main', meta: '1080×1920 · 30 秒' },
    ])
    expect(compositionPicker({ list: [main], loading: false }, 'Old').items.map((item) => item.id)).toEqual([
      'Old',
      'Main',
    ])
  })

  it('marks the stages done, current and still to come', () => {
    expect(stageSteps(job).map((entry) => entry.step)).toEqual(['done', 'current', 'todo', 'todo'])
    expect(stageSteps({ stage: null, phase: 'finishing' }).every((entry) => entry.step === 'done')).toBe(true)
  })

  it('picks the finished render of a round over failed attempts', () => {
    const records = [record({ id: 'b', round: 3 }), record({ id: 'a', round: 3, result: 'failed' })]
    expect(recordOfRound(records, 3)?.id).toBe('b')
    expect(recordOfRound(records, 9)).toBeNull()
  })

  it('keeps the library outcome with its round and only retries failed saves with a local output', () => {
    const status = (state: RenderRecord['store']['state'], outExists = true) =>
      storeStatusOf({ store: { ...record().store, state }, outExists })
    expect(status('stored', false)).toEqual({ status: 'stored', problem: false, showPath: false, retry: false })
    expect(status('unavailable')).toEqual({ status: 'notStored', problem: true, showPath: true, retry: false })
    expect(status('failed')).toEqual({ status: 'storeFailed', problem: true, showPath: true, retry: true })
    expect(status('failed', false)).toMatchObject({ showPath: true, retry: false })
    for (const state of ['pending', 'storing'] as const)
      expect(status(state)).toMatchObject({ status: 'storing', problem: false, retry: false })
  })

  it('plays the output from the project, or from the library when the file is gone', () => {
    expect(renderSourceOf(record())).toMatchObject({
      kind: 'out',
      url: expect.stringContaining('render-out/rnd_1.mp4?v=125000'),
      notePath: 'remotion/out/demo_r3.mp4',
    })
    expect(renderSourceOf(record({ outExists: false }))).toMatchObject({
      kind: 'library',
      url: '/plugins/assets/api/assets/ast_01ARYZ6S41TSV4RRFFQ69G5FAV/file',
      download: '/plugins/assets/api/assets/ast_01ARYZ6S41TSV4RRFFQ69G5FAV/file?download=1',
      notePath: 'remotion/out/demo_r3.mp4',
    })
    expect(
      renderSourceOf(record({ outExists: false, store: { state: 'failed', assetId: null, error: 'x', at: 1 } })),
    ).toBeNull()
    expect(renderSourceOf(record({ result: 'failed' }))).toBeNull()
  })

  it('checks the output name before asking the server', () => {
    const state = { records: [record()] }
    const remotion = { engine: 'remotion' as const, dir: 'remotion' }
    expect(nameProblem('demo_r4', state, remotion)).toBeNull()
    expect(nameProblem('demo_r3', state, remotion)).toContain('已有')
    expect(nameProblem('demo_r3', state, { engine: 'hyperframes', dir: 'hf' })).toBeNull()
    expect(nameProblem('', state, remotion)).toBe('请填写成片名')
    expect(nameProblem('a/b', state, remotion)).toContain('仅限字母')
  })

  it('只用当前工程，原目标失效时不替换成另一份', () => {
    const target = { engine: 'hyperframes' as const, dir: 'video' }
    expect(pickTarget([target], target)).toBe(target)
    expect(pickTarget([target], null)).toBeNull()
    expect(pickTarget([], target)).toBeNull()
    expect(pickTarget([{ ...target, dir: 'other' }], target)).toBeNull()
    expect(pickTarget([{ ...target, engine: 'remotion' }], target)).toBeNull()
    expect(remotionTarget({ repoDir: '/p/003', remotionDir: '/p/003/remotion2' })).toEqual({
      engine: 'remotion',
      dir: 'remotion2',
    })
    expect(remotionTarget({ repoDir: '/p/003', remotionDir: '/p/003' })).toEqual({ engine: 'remotion', dir: '.' })
  })

  it('writes the settings with the engine defaults spelled out', () => {
    expect(settingsText('remotion', { resolution: null, fps: null, quality: null, loudness: null })).toBe(
      '分辨率 原样；帧率 合成的帧率；画质 CRF 18；响度 不处理',
    )
    expect(settingsText('hyperframes', { resolution: 2160, fps: 60, quality: 'high', loudness: -14 })).toBe(
      '分辨率 短边 4K；帧率 60 fps；画质 高；响度 统一到 -14 LUFS',
    )
  })

  it('writes times the way people read them', () => {
    const now = new Date(2026, 10, 24, 20, 0).getTime()
    expect(clockText(new Date(2026, 10, 24, 9, 5).getTime(), now)).toBe('今天 09:05')
    expect(clockText(new Date(2026, 10, 2, 9, 5).getTime(), now)).toBe('11月2日 09:05')
    expect(durationText(45_000)).toBe('45 秒')
    expect(durationText(125_000)).toBe('2 分 5 秒')
    expect(durationText(3_900_000)).toBe('1 小时 5 分')
    expect(etaText(30_000)).toBe('不到 1 分钟')
    expect(etaText(150_000)).toBe('约 3 分')
    expect(etaText(null)).toBeNull()
  })

  it('says where the render is', () => {
    expect(jobStageText(job)).toBe('画面 42%')
    expect(jobStageText({ ...job, stage: 'audio' })).toBe('声音')
    expect(jobStageText({ ...job, phase: 'canceling' })).toBe('正在停止…')
    expect(buttonText({ ...job, stage: 'prepare', percent: null } as RenderJob)).toBe('出片 · 准备')
    expect(buttonText(job as RenderJob)).toBe('出片 42%')
    expect(
      mediaText({
        duration: 65,
        width: 1920,
        height: 1080,
        fps: 30,
        size: 20 * 1024 ** 2,
        lufs: -16.04,
        truePeak: -1.6,
      }),
    ).toBe('1 分 5 秒 · 1920×1080 · 20.0 MB · -16.0 LUFS')
  })

  it('hands a failure to the assistant with the step, reason and log', () => {
    const failed = record({
      result: 'failed',
      failure: { stage: 'audio', code: 'loudness', reason: '统一响度时 ffmpeg 出错了', exitCode: 1 },
      logTail: ['tail'],
    })
    const params = handoffOf(failed, ['line 1', 'Error: boom'])
    expect(params.title).toBe('出片失败 · demo_r3 · 声音')
    expect(params.text).toContain('停在：声音')
    expect(params.text).toContain('Error: boom')
    expect(params.text).toContain('render 工具')
    expect(params.text).toContain('第 4 次出片（要出第 3 轮 demo_r3）')
    expect(params.text).toContain('remotion（Remotion）的 Main')
    expect(params.text).toContain('响度 统一到 -14 LUFS')
    expect(
      failureText(
        failed,
        Array.from({ length: 100 }, (_, index) => `l${index}`),
      ),
    ).not.toContain('l59\n')
  })
})

describe('复盘', () => {
  it('交给助手的卡片点名加固风格的复盘，带上这一版成片', () => {
    const params = retroHandoff(record({ result: 'done' }))
    expect(params.title).toBe('复盘 · demo_r3')
    expect(params.text).toContain('skill『加固风格』（style-reinforce）的「复盘」')
    expect(params.text).toContain('第 3 轮成片 remotion/out/demo_r3.mp4')
  })
})
