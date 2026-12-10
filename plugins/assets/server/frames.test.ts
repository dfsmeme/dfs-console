import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, utimesSync } from 'node:fs'
import path from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { Frames, frameSize, frameTime, frameWidth } from './frames.ts'
import type { AssetRecord } from './library.ts'
import { makeClip, plainFfmpeg, tempDir, writeFile } from './testing.ts'

const record = (hash: string, duration: number | null = 2) =>
  ({ hash: hash.repeat(64), media: 'video', duration }) as AssetRecord

const SMALL_FRAME_SIZE = '228,128'
const FFMPEG_WORK_MS = 30_000

const scratches: { remove: () => void }[] = []

function scratch() {
  const made = tempDir()
  scratches.push(made)
  return made.dir
}

afterEach(() => {
  for (const made of scratches.splice(0)) made.remove()
})

let media: ReturnType<typeof tempDir>
let clip: string

beforeAll(() => {
  media = tempDir()
  clip = makeClip(media.dir)
  for (const [name, size] of [
    ['tall.png', '180x320'],
    ['wide.png', '320x180'],
  ] as const)
    execFileSync(
      'ffmpeg',
      ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=size=${size}`, '-frames:v', '1', name],
      {
        cwd: media.dir,
      },
    )
}, FFMPEG_WORK_MS)

afterAll(() => media.remove())

describe('看素材的画面', { timeout: FFMPEG_WORK_MS }, () => {
  it('时刻夹在素材里，宽度有上下限', () => {
    expect(frameTime(-3, 10)).toBe(0)
    expect(frameTime(12, 10)).toBe(9.95)
    expect(frameTime(3.33333, null)).toBe(3.333)
    expect(frameWidth(undefined)).toBe(480)
    expect(frameWidth('5000')).toBe(1280)
    expect(frameWidth(99)).toBe(160)
    expect(frameWidth('641')).toBe(642)
    expect(frameSize(true, '640')).toEqual({ width: 128, format: 'webp' })
    expect(frameSize(false, '640')).toEqual({ width: 640, format: 'jpg' })
  })

  it('要小图时取一张短边 128 的 WebP，和 JPEG 分开存', async () => {
    const dir = scratch()
    const frames = new Frames({
      cacheDir: path.join(dir, 'cache'),
      ffmpeg: plainFfmpeg,
      source: () => ({ file: clip, variant: 'o', compressed: false }),
    })
    const small = await frames.frame(record('a'), 1, 128, 'webp')
    expect(small?.file.endsWith('-s128.webp')).toBe(true)
    const head = readFileSync(small?.file ?? '')
    expect(head.subarray(0, 4).toString()).toBe('RIFF')
    expect(head.subarray(8, 12).toString()).toBe('WEBP')
    const probe = execFileSync('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'stream=width,height',
      '-of',
      'csv=p=0',
      small?.file ?? '',
    ])
    expect(probe.toString().trim()).toBe(SMALL_FRAME_SIZE)
    const large = await frames.frame(record('a'), 1, 480)
    expect(large?.file.endsWith('-w480.jpg')).toBe(true)
  })

  it('从视频里取一帧，同一张不重取，不是视频的不取', async () => {
    const dir = scratch()
    let runs = 0
    const frames = new Frames({
      cacheDir: path.join(dir, 'cache'),
      ffmpeg: plainFfmpeg,
      source: () => {
        runs += 1
        return { file: clip, variant: 'o', compressed: false }
      },
    })
    const first = await frames.frame(record('a'), 1.5, 160)
    expect(first).toMatchObject({ at: 1.5, compressed: false })
    expect(first && existsSync(first.file)).toBe(true)
    const again = await frames.frame(record('a'), 1.5, 160)
    expect(again?.file).toBe(first?.file)
    expect(runs).toBe(2)
    expect(await frames.frame({ ...record('a'), media: 'audio' } as AssetRecord, 1, 160)).toBeNull()
    expect(await frames.frame(record('b'), 1, 160)).not.toBeNull()
    const missing = new Frames({
      cacheDir: path.join(dir, 'cache2'),
      ffmpeg: plainFfmpeg,
      source: () => ({ file: path.join(dir, 'nope.mp4'), variant: 'o', compressed: false }),
    })
    expect(await missing.frame(record('c'), 1, 160)).toBeNull()
  })

  it('图片按长边缩成一张，同一张不重做，视频和录音不走这条', async () => {
    const dir = scratch()
    let file = 'tall.png'
    let runs = 0
    const frames = new Frames({
      cacheDir: path.join(dir, 'cache'),
      ffmpeg: (args, options) => {
        runs += 1
        return plainFfmpeg(args, options)
      },
      source: () => ({ file: path.join(media.dir, file), variant: 'o', compressed: false }),
    })
    const image = (hash: string) => ({ ...record(hash, null), media: 'image' }) as AssetRecord
    const sizeOf = (out: string) =>
      execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', out])
        .toString()
        .trim()
    const tall = await frames.still(image('t'), 160)
    expect(tall && sizeOf(tall.file)).toBe('90,160')
    expect((await frames.still(image('t'), 160))?.file).toBe(tall?.file)
    expect(runs).toBe(1)
    file = 'wide.png'
    const wide = await frames.still(image('w'), 160)
    expect(wide && sizeOf(wide.file)).toBe('160,90')
    const small = await frames.still(image('s'), 1280)
    expect(small && sizeOf(small.file)).toBe('320,180')
    expect(await frames.still(record('v'), 160)).toBeNull()
    expect(await frames.frame(image('t'), 0, 160)).toBeNull()
  })

  it('存的帧超过上限时删最早的', async () => {
    const dir = scratch()
    const frames = new Frames({
      cacheDir: dir,
      kept: 2,
      source: () => ({ file: '', variant: 'o', compressed: false }),
    })
    for (const [at, name] of ['x1.jpg', 'x2.jpg', 'x3.jpg'].entries()) {
      const file = path.join(dir, 'frames', name)
      writeFile(file, 'jpg')
      utimesSync(file, at + 1, at + 1)
    }
    await frames.prune()
    expect(readdirSync(path.join(dir, 'frames')).sort()).toEqual(['x2.jpg', 'x3.jpg'])
  })
})
