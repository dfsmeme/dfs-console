import { describe, expect, it } from 'vitest'
import type { AssetDetail } from '../shared/api.ts'
import { EMPTY_INFO } from './probe.ts'
import type { Transcript } from './transcribe.ts'
import { callTranscribe, TRANSCRIPT_PAGE_BYTES, type TranscribeTools, type TranscribeView } from './transcribe-tool.ts'

const voice = {
  id: 'ast_voice',
  name: '录音 (0042).wav',
  kind: 'audio',
  media: 'audio',
  duration: 708,
  info: { ...EMPTY_INFO, audioCodec: 'pcm_s16le' },
} as AssetDetail

const silent = {
  ...voice,
  id: 'ast_silent',
  name: '录屏.mp4',
  kind: 'screen',
  media: 'video',
  info: EMPTY_INFO,
} as AssetDetail

function transcript(count: number): Transcript {
  return {
    model: 'm',
    duration: 708,
    elapsedMs: 35_000,
    createdAt: 0,
    sentences: Array.from({ length: count }, (_, at) => ({
      start: at * 2 + 0.5,
      end: at * 2 + 2,
      text: `第${at + 1}句话，说的是这个AI工具。`,
      words: [
        { text: '第', start: at * 2 + 0.5 },
        { text: 'A', start: at * 2 + 1 },
      ],
    })),
  }
}

function tools(view: TranscribeView, calls: unknown[] = []): TranscribeTools {
  return {
    detail: async (id) => [voice, silent].find((asset) => asset.id === id) ?? null,
    transcribe: async (id, waitMs) => {
      calls.push({ id, waitMs })
      return view
    },
  }
}

function textOf(result: Awaited<ReturnType<typeof callTranscribe>>) {
  const first = result.content[0]
  return first?.type === 'text' ? first.text : ''
}

describe('转写录音的工具', () => {
  it('回每句的起止，写明模型和是机器转写', async () => {
    const result = await callTranscribe(tools({ state: 'done', transcript: transcript(2), cached: false }), {
      asset_id: 'ast_voice',
    })
    expect(result.isError).toBeUndefined()
    const lines = textOf(result).split('\n')
    expect(lines[0]).toBe(
      '录音 (0042).wav（ast_voice），长 11:48.0；本机转写：阿里 FunAudioLLM 的 SenseVoice-Small（int8，2024-07-17），经 sherpa-onnx 在 CPU 上跑；转了 35 秒',
    )
    expect(lines[1]).toBe('是机器转写，可能有识别错的字，请负责人核对')
    expect(lines[2]).toBe('共 2 句；这页第 1–2 句；翻到底了')
    expect(lines.slice(-3)).toEqual([
      '序号 | 起 | 止 | 句子',
      '1 | 0.50 | 2.00 | 第1句话，说的是这个AI工具。',
      '2 | 2.50 | 4.00 | 第2句话，说的是这个AI工具。',
    ])
  })

  it('要逐字时给每个字的起点；第二次写明是存着的', async () => {
    const text = textOf(
      await callTranscribe(tools({ state: 'done', transcript: transcript(1), cached: true }), {
        asset_id: 'ast_voice',
        words: true,
      }),
    )
    expect(text).toContain('上次转好的，直接给')
    expect(text).toContain('；逐字是每个字的起点；')
    expect(text.split('\n').at(-1)).toBe('  逐字：第@0.50 A@1.00')
  })

  it('句子多时分页，按 from 往下翻', async () => {
    const view: TranscribeView = { state: 'done', transcript: transcript(400), cached: true }
    const first = textOf(await callTranscribe(tools(view), { asset_id: 'ast_voice' }))
    const next = /下一页带 from: (\d+)，其余参数不变/.exec(first)
    expect(next).not.toBeNull()
    const from = Number(next?.[1])
    expect(Buffer.byteLength(first)).toBeLessThan(TRANSCRIPT_PAGE_BYTES + 1000)
    const second = textOf(await callTranscribe(tools(view), { asset_id: 'ast_voice', from }))
    expect(second).toContain(`这页第 ${from}–`)
    expect(second).toContain(`\n${from} | `)
    expect(textOf(await callTranscribe(tools(view), { asset_id: 'ast_voice', from: 401 }))).toContain('from 超过了句数')
  })

  it('没转完时回进度，说明用同样的参数再调', async () => {
    const calls: unknown[] = []
    const text = textOf(
      await callTranscribe(tools({ state: 'running', heard: 200, duration: 708, elapsedSeconds: 12 }, calls), {
        asset_id: 'ast_voice',
      }),
    )
    expect(text).toBe(
      '还在转 录音 (0042).wav：已听到 3:20.0 / 11:48.0，已用 12 秒。用同样的参数再调用 transcribe_asset 接着等。',
    )
    expect(calls).toEqual([{ id: 'ast_voice', waitMs: 45_000 }])
    await callTranscribe(tools({ state: 'waiting' }, calls), { asset_id: 'ast_voice', wait_seconds: 900 })
    expect(calls.at(-1)).toEqual({ id: 'ast_voice', waitMs: 50_000 })
  })

  it('第一次下模型时写明下的是什么、下了多少', async () => {
    const text = textOf(
      await callTranscribe(tools({ state: 'model', received: 50 * 1024 ** 2, total: 156 * 1024 ** 2 }), {
        asset_id: 'ast_voice',
      }),
    )
    expect(text).toContain(
      '第一次用，正在下载识别模型 SenseVoice-Small（int8，2024-07-17）和 silero VAD：已下 50.0 MB / 156 MB',
    )
  })

  it('没有声音、不在、参数不对、没转成都回错误', async () => {
    const view: TranscribeView = { state: 'failed', error: '下载识别模型没成功' }
    expect(textOf(await callTranscribe(tools(view), { asset_id: 'ast_silent' }))).toBe(
      '录屏.mp4 是录屏，没有声音，转写不了',
    )
    expect(textOf(await callTranscribe(tools(view), { asset_id: 'ast_x' }))).toBe('素材库里没有 ast_x')
    expect(textOf(await callTranscribe(tools(view), { asset_id: 'ast_voice', from: 0 }))).toMatch(/^from/)
    const failed = await callTranscribe(tools(view), { asset_id: 'ast_voice' })
    expect(failed.isError).toBe(true)
    expect(textOf(failed)).toMatch(/^下载识别模型没成功。用同样的参数再调一次会重新试/)
  })

  it('转写失败、原件又读不到时，说清是读不到原件', async () => {
    const calls: unknown[] = []
    const view: TranscribeView = { state: 'failed', error: '转写失败：ffmpeg 读不了' }
    const result = await callTranscribe(
      { ...tools(view, calls), unreadable: async () => 'ENOENT' },
      { asset_id: 'ast_voice' },
    )
    expect(result.isError).toBe(true)
    expect(textOf(result)).toMatch(/^读不到「.+」的原件（ENOENT）/)
    expect(textOf(result)).toContain('原件真的没了才需要重新上传')
  })

  it('已经转好的，原件没了也照样给', async () => {
    const view: TranscribeView = { state: 'done', transcript: transcript(2), cached: true }
    const result = await callTranscribe({ ...tools(view), unreadable: async () => 'ENOENT' }, { asset_id: 'ast_voice' })
    expect(result.isError).toBeFalsy()
  })
})
