import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { findOnPath } from '@dfs/plugin-server/render-browser'
import { describe, expect, it } from 'vitest'
import { fileName } from './mcp.ts'
import { KEYFRAME_SECONDS, RECORDING_FPS, Recorder, recordedAt, STILL_LIMIT_SECONDS } from './recording.ts'
import { later, tempDir } from './testing.ts'

function newRecorder() {
  const recorder = new Recorder(tempDir())
  later(() => recorder.written())
  return recorder
}

describe('录屏的时间', () => {
  it('没有变化的等待最多留一点，步骤时间跟着折算', () => {
    const recorder = newRecorder()
    recorder.add('甲', 100)
    recorder.add('乙', 130)
    recorder.add('丙', 131)
    expect(recorder.seconds).toBeCloseTo(STILL_LIMIT_SECONDS + 1 + STILL_LIMIT_SECONDS)
    expect(recordedAt(recorder.frames, 130)).toBeCloseTo(STILL_LIMIT_SECONDS)
    expect(recordedAt(recorder.frames, 99)).toBe(0)
  })

  it('光标来回闪不算变化，真的变回去还是录下', () => {
    const recorder = newRecorder()
    for (const [at, picture] of ['甲', '乙', '甲', '乙', '甲', '乙', '丙'].entries()) recorder.add(picture, at)
    expect(recorder.frames.map((frame) => frame.at)).toEqual([0, 1, 2, 6])
  })

  it('两步之间不录，只留下一步开始前的样子', () => {
    const recorder = newRecorder()
    recorder.add('甲', 0)
    recorder.rest()
    for (let at = 1; at < 15; at += 1) recorder.add(`点${at}`, at)
    recorder.wake(15)
    recorder.add('乙', 16)
    expect(recorder.frames.map((frame) => frame.at)).toEqual([0, 15, 16])
    expect(recordedAt(recorder.frames, 15)).toBeCloseTo(STILL_LIMIT_SECONDS)
  })

  it('很小的动静不算画面还在变，慢慢积累的算', () => {
    const recorder = newRecorder()
    const picture = (size: number, mark: string) => mark.repeat(size)
    expect(recorder.add(picture(100_000, 'a'), 0)).toBe(true)
    expect(recorder.add(picture(100_500, 'b'), 1)).toBe(false)
    expect(recorder.add(picture(100_900, 'c'), 2)).toBe(false)
    expect(recorder.add(picture(101_200, 'd'), 3)).toBe(true)
  })

  it('几乎空白的页面上小点一直闪，不算画面还在变', () => {
    const recorder = newRecorder()
    expect(recorder.add('a'.repeat(24_500), 0)).toBe(true)
    for (let at = 1; at < 9; at += 1)
      expect(recorder.add((at % 2 ? 'b' : 'c').repeat(at % 2 ? 24_800 : 24_500), at)).toBe(false)
    expect(recorder.add('d'.repeat(26_500), 9)).toBe(true)
  })

  it('文件名写明是录屏，素材库才不会当成成片', () => {
    expect(fileName('两套分词器 / 对比', 'tst_abcdefWx2-kY')).toBe('录屏-两套分词器-对比-Wx2xkY.mp4')
  })
})

it('等帧都写完才删目录', async () => {
  const dir = tempDir()
  const recorder = new Recorder(dir)
  for (let at = 0; at < 40; at += 1) recorder.add(Buffer.from(`${at}`.repeat(2000)).toString('base64'), at)
  await recorder.written()
  expect(readdirSync(dir)).toHaveLength(40)
})

const canEncode = Boolean(findOnPath('ffmpeg') && findOnPath('ffprobe'))
const ffmpeg = (...args: string[]) =>
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', ...args], { maxBuffer: 64 * 1024 * 1024 })

describe.runIf(canEncode)('录屏的画面', () => {
  it('浅灰、深色和彩色不偏，标明普通范围和 BT.709，每秒一个关键帧', { timeout: 60_000 }, async () => {
    const dir = tempDir()
    const recorder = new Recorder(dir)
    const colors = ['ffffff', 'f9f9f9', 'f6f6f6', 'f0f0f0', '808080', '101010', '000000', 'ff3b30', '34c759', '007aff']
    const inputs = colors.flatMap((color) => ['-f', 'lavfi', '-i', `color=0x${color}:s=64x360,format=rgb24`])
    const joined = `${colors.map((_, at) => `[${at}]`).join('')}hstack=${colors.length},scale=out_range=full:out_color_matrix=bt601,format=yuvj420p`
    const picture = ffmpeg(...inputs, ...['-filter_complex', joined, '-frames:v', '1', '-q:v', '1', '-f', 'mjpeg', '-'])
    for (let at = 0; at < 3; at += 1)
      recorder.add(Buffer.concat([picture, Buffer.from([at])]).toString('base64'), at * 1.4)
    const file = path.join(dir, '录屏.mp4')
    await recorder.save(file, 640, 360)
    const probe = JSON.parse(
      execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_packets', '-of', 'json', file], {
        encoding: 'utf8',
      }),
    )
    expect(probe.streams[0]).toMatchObject({
      pix_fmt: 'yuv420p',
      color_range: 'tv',
      color_space: 'bt709',
      color_transfer: 'bt709',
      color_primaries: 'bt709',
      avg_frame_rate: `${RECORDING_FPS}/1`,
    })
    const keys = (probe.packets as { flags: string; pts_time: string }[])
      .filter((packet) => packet.flags.startsWith('K'))
      .map((packet) => Number(packet.pts_time))
    expect(keys.length).toBeGreaterThan(3)
    for (const [at, time] of keys.entries())
      expect(time - (keys[at - 1] ?? 0)).toBeLessThanOrEqual(KEYFRAME_SECONDS + 0.001)
    const pixels = ffmpeg(
      ...['-ss', '2', '-i', file, '-frames:v', '1'],
      ...['-vf', 'scale=in_range=limited:in_color_matrix=bt709:out_range=full,format=rgb24', '-f', 'rawvideo', '-'],
    )
    for (const [at, color] of colors.entries()) {
      const start = (180 * 640 + at * 64 + 32) * 3
      for (let channel = 0; channel < 3; channel += 1) {
        const wanted = Number.parseInt(color.slice(channel * 2, channel * 2 + 2), 16)
        expect(Math.abs((pixels[start + channel] ?? 0) - wanted), `${color} ${channel}`).toBeLessThanOrEqual(4)
      }
    }
  })
})
