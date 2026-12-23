import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { AssetDetail } from '../shared/api.ts'
import { AssetNotes } from './asset-notes.ts'
import { EMPTY_INFO } from './probe.ts'
import { CUT_RATE, cutProblem, cutVoice, planCut, VoiceCut } from './voice-cut.ts'
import { callVoiceCut, type VoiceCutTools } from './voice-cut-tool.ts'

const seg = (start: number, end: number, text = '') => ({ start, end, text })
let dir: string

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'voice-cut-'))
  const tones = ['440', '0', '880'].map((f) => `sine=f=${f}:d=1:r=48000`)
  execFileSync('ffmpeg', [
    ...['-v', 'error', '-y'],
    ...tones.flatMap((tone) => ['-f', 'lavfi', '-i', tone]),
    ...['-filter_complex', '[0][1][2]concat=n=3:v=0:a=1', path.join(dir, 'in.wav')],
  ])
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

function crossings(samples: Int16Array, from: number, to: number) {
  let count = 0
  for (let at = Math.round(from * CUT_RATE) + 1; at < Math.round(to * CUT_RATE); at++)
    if ((samples[at * 2] as number) >= 0 !== (samples[(at - 1) * 2] as number) >= 0) count++
  return count / (to - from) / 2
}

describe('口播精剪', () => {
  it('按给的顺序接起来，每段的新起止和声音对得上', async () => {
    const made = await cutVoice({ id: 'ast_a', file: path.join(dir, 'in.wav') }, [seg(2.2, 2.8), seg(0.1, 0.5)], {
      gap: 0.25,
      workDir: path.join(dir, 'work'),
    })
    expect(made.cut.segments.map(({ at, until }) => [at, until])).toEqual([
      [0, 0.6],
      [0.85, 1.25],
    ])
    expect(made.seconds).toBeCloseTo(1.25, 5)
    const bytes = readFileSync(made.file)
    const samples = new Int16Array(bytes.buffer.slice(bytes.byteOffset + 44, bytes.byteOffset + bytes.length))
    expect(samples.length / 2 / CUT_RATE).toBeCloseTo(1.25, 5)
    expect(crossings(samples, 0.1, 0.5)).toBeCloseTo(880, -1)
    expect(crossings(samples, 0.9, 1.2)).toBeCloseTo(440, -1)
    expect(samples.slice(0.65 * CUT_RATE * 2, 0.8 * CUT_RATE * 2).every((value) => value === 0)).toBe(true)
    expect(samples[0]).toBe(0)
    await made.discard()
  })

  it('录音比写的短一点时按实际长度截住', () => {
    expect(planCut([seg(0, 1.04)], 0, CUT_RATE).segments[0]?.until).toBe(1)
  })

  it('起止颠倒、超出和重叠都指出是哪一段', () => {
    expect(cutProblem([seg(1, 1)], 3)).toEqual({ kind: 'order', index: 0 })
    expect(cutProblem([seg(1, 2), seg(2, 4)], 3)).toEqual({ kind: 'past', index: 1 })
    expect(cutProblem([seg(2, 3), seg(0, 2.5)], 3)).toEqual({ kind: 'overlap', index: 1, other: 0 })
    expect(cutProblem([seg(1, 2), seg(0, 1)], 3)).toBeNull()
  })

  it('记下新录音从哪剪来，读不到时是空', async () => {
    const cuts = new AssetNotes(path.join(dir, 'cuts'), VoiceCut)
    const cut = { from: 'ast_a', segments: [{ ...seg(1, 2, '一句'), at: 0, until: 1 }] }
    await cuts.save('ast_b', cut)
    expect(await cuts.read('ast_b')).toEqual(cut)
    expect(await cuts.read('ast_c')).toBeNull()
  })

  it('工具回新素材和起止对照，没声音、写错时不剪', async () => {
    const voice = { id: 'ast_a', name: '录音.wav', media: 'audio', duration: 3, info: EMPTY_INFO } as AssetDetail
    const calls: unknown[] = []
    const tools: VoiceCutTools = {
      detail: async (id) =>
        id === 'ast_a' ? voice : id === 'ast_v' ? ({ ...voice, media: 'video' } as AssetDetail) : null,
      cut: async (id, request, projectId) => {
        calls.push([id, request.name, projectId])
        const { segments } = planCut(request.segments, request.gap)
        return { id: 'ast_new', name: request.name, seconds: 1.5, cut: { from: id, segments } }
      },
    }
    const text = async (fields: Record<string, unknown>) => {
      const [first] = (await callVoiceCut(tools, fields, 'prj_a')).content
      return first?.type === 'text' ? first.text : ''
    }
    const segments = [{ start: '0:00.5', end: 1, text: '第一句' }, seg(2, 3, '第二句')]
    const lines = (await text({ asset_id: 'ast_a', segments })).split('\n')
    expect(lines[0]).toContain('录音 精剪.wav（ast_new）')
    expect(lines.slice(2)).toEqual([
      '1 | 0.000 | 0.500 | 0.50 | 1.00 | 第一句',
      '2 | 0.500 | 1.500 | 2.00 | 3.00 | 第二句',
    ])
    expect(calls).toEqual([['ast_a', '录音 精剪.wav', 'prj_a']])
    expect(await text({ asset_id: 'ast_v', segments })).toContain('没有声音')
    expect(await text({ asset_id: 'ast_a', segments: [seg(2, 9)] })).toContain('第 1 段超出')
    expect(await text({ asset_id: 'ast_a', segments: [] })).toContain('1 到 500 段')
    expect(calls).toHaveLength(1)
  })
})
