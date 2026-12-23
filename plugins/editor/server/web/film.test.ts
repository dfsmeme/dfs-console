import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { filmBrowser, findOnPath } from '@dfs/plugin-server/render-browser'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { checkFilm } from '../film-check.ts'
import { outputSize, soundArgs, videoArgs, WebFilm } from './film.ts'

const canShoot = Boolean(filmBrowser() && findOnPath('ffmpeg'))
let root: string

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'web-film-'))
  mkdirSync(path.join(root, 'video'))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const dir = () => path.join(root, 'video')
const page = (script: string, meta = 'width=160, height=90, fps=10, duration=1') =>
  writeFileSync(
    path.join(dir(), 'index.html'),
    `<!doctype html><html><head><meta name="dfs-video" content="${meta}"></head><body style="margin:0"><canvas></canvas><script type="module">${script}</script></body></html>`,
  )
const DRAW = `
  const canvas = document.querySelector('canvas')
  canvas.width = 160; canvas.height = 90
  const g = canvas.getContext('2d')
  const seek = async (seconds) => {
    await new Promise((resolve) => setTimeout(resolve, 5))
    g.fillStyle = '#000'; g.fillRect(0, 0, 160, 90)
    g.fillStyle = '#fff'; g.fillRect(seconds * 100, 20, 30, 30)
  }`
const open = (pages = 1) => WebFilm.open({ engineDir: dir(), tempDir: path.join(root, 'tmp'), pages })
const hash = (png: Buffer) => createHash('sha1').update(png).digest('hex')

describe('网页工程的出片参数', () => {
  it('短边按比例缩放', () => {
    expect(outputSize({ width: 1080, height: 1920 })).toEqual({ scale: 1, width: 1080, height: 1920 })
    expect(outputSize({ width: 1080, height: 1920 }, 720)).toMatchObject({ width: 720, height: 1280 })
  })

  it('声音按起点、取用位置和音量混，补齐到片长；没有声音时不带音轨', () => {
    const args = soundArgs(
      [{ src: 'a.wav', file: '/a.wav', start: 1.5, from: 2, duration: 3, volume: 0.5, channels: 2 }],
      5,
      '/o.wav',
    )
    const filter = args[args.indexOf('-filter_complex') + 1]
    expect(filter).toContain('atrim=start=2:duration=3')
    expect(filter).toContain('volume=0.5')
    expect(filter).toContain('adelay=72000S:all=1')
    expect(filter).toContain('atrim=duration=5[out]')
    const video = { fps: 30, seconds: 5, size: { width: 2, height: 2 }, encoding: { crf: 18, x264Preset: 'medium' } }
    expect(videoArgs(video, '/o.mp4')).not.toContain('aac')
    expect(videoArgs({ ...video, sound: '/o.wav' }, '/o.mp4')).toContain('aac')
  })
})

describe('检查网页工程', () => {
  it('缺少尺寸声明时指到入口文件', async () => {
    writeFileSync(path.join(dir(), 'index.html'), '<!doctype html><p>a</p>')
    expect(await checkFilm(dir(), 'web')).toMatchObject([{ file: 'index.html' }])
    page(DRAW)
    expect(await checkFilm(dir(), 'web')).toEqual([])
  })

  it('跟着模块引用查缺的文件', async () => {
    page(`import './a.js'`)
    writeFileSync(path.join(dir(), 'a.js'), `import './gone.js'`)
    expect(JSON.stringify(await checkFilm(dir(), 'web'))).toContain('gone.js')
  })
})

describe.runIf(canShoot)('用浏览器画网页工程', () => {
  it('前后乱跳、分给几个页面画，同一帧都一样；工程目录里不留东西', async () => {
    page(`${DRAW}
      window.dfsVideo = { seek, marks: { 'shot:s1': 0, 'shot:s2': 0.5, 'motion:m1': 0.2 } }`)
    const film = await open(2)
    try {
      expect(film.frames).toBe(10)
      expect(film.spans()).toEqual([
        { name: 's1', start: 0, end: 0.5, kind: 'marker' },
        { name: 's2', start: 0.5, end: 1, kind: 'marker' },
      ])
      const first = hash(await film.shoot(3))
      const other = hash(await film.shoot(9))
      expect(other).not.toBe(first)
      expect(hash(await film.shoot(3))).toBe(first)
      const output = path.join(root, 'o.mp4')
      await film.record({ output, encoding: { crf: 28, x264Preset: 'veryfast' } })
      expect(existsSync(output)).toBe(true)
    } finally {
      await film.close()
    }
    expect(readdirSync(dir())).toEqual(['index.html'])
  }, 30_000)

  it('视频叠在 WebGL 画面上，周围的画面不缺', async () => {
    const made = spawnSync('ffmpeg', [
      ...['-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=80x100:r=10:d=1', '-pix_fmt', 'yuv420p'],
      path.join(dir(), 'v.mp4'),
    ])
    expect(made.status).toBe(0)
    page(
      `
      const canvas = document.querySelector('canvas')
      canvas.width = 540; canvas.height = 960
      canvas.style.cssText = 'position:absolute;inset:0'
      const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true })
      const video = Object.assign(document.createElement('video'), { src: 'v.mp4', muted: true })
      video.style.cssText = 'position:absolute;left:80px;top:190px;width:380px;height:500px;object-fit:cover'
      document.body.append(video)
      window.dfsVideo = { seek(s) { gl.clearColor(0, 1, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); video.currentTime = s } }`,
      'width=540, height=960, fps=10, duration=1',
    )
    const film = await open()
    try {
      const png = await film.shoot(4)
      const strip = spawnSync(
        'ffmpeg',
        ['-v', 'error', '-i', '-', '-vf', 'crop=1:270:270:690,format=rgb24', '-f', 'rawvideo', '-'],
        { input: png },
      ).stdout
      expect(strip.length).toBe(270 * 3)
      expect([...strip].filter((value, index) => value !== (index % 3 === 1 ? 255 : 0))).toEqual([])
    } finally {
      await film.close()
    }
  }, 30_000)

  it('开头就等图片解码的写法照常能用，没载入的图片不算载入完', async () => {
    const made = spawnSync('ffmpeg', [
      ...['-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=16x16', '-frames:v', '1'],
      path.join(dir(), 'i.png'),
    ])
    expect(made.status).toBe(0)
    page(
      `${DRAW}
      const image = new Image()
      image.src = 'i.png'
      const early = image.complete
      await image.decode()
      window.dfsVideo = {
        seek() {
          if (early || !image.complete) throw new Error('early')
          g.drawImage(image, 0, 0, 160, 90)
        },
      }`,
    )
    const film = await open()
    try {
      const pixel = spawnSync(
        'ffmpeg',
        ['-v', 'error', '-i', '-', '-vf', 'crop=1:1:80:45,format=rgb24', '-f', 'rawvideo', '-'],
        { input: await film.shoot(2) },
      ).stdout
      expect(pixel[0]).toBeGreaterThan(240)
      expect(pixel[1]).toBeLessThan(15)
    } finally {
      await film.close()
    }
  }, 30_000)

  it('单声道和立体声的声音都按原来的音量进成片，和预览一样', async () => {
    const tone = (file: string, channels: number) =>
      spawnSync('ffmpeg', [
        ...['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1:sample_rate=48000'],
        ...['-af', channels === 1 ? 'volume=4' : 'volume=4,pan=stereo|c0=c0|c1=c0', path.join(dir(), file)],
      ]).status
    const peak = (file: string) =>
      Number(
        /max_volume: (-?[\d.]+) dB/.exec(
          spawnSync('ffmpeg', ['-hide_banner', '-i', file, '-af', 'volumedetect', '-f', 'null', '-'], {
            encoding: 'utf8',
          }).stderr,
        )?.[1],
      )
    for (const channels of [1, 2]) {
      expect(tone('a.wav', channels)).toBe(0)
      page(`${DRAW}
      window.dfsVideo = { seek, media: [{ src: 'a.wav', start: 0 }] }`)
      const film = await open()
      try {
        const mixed = await film.mix(path.join(root, 'mix.wav'))
        expect(Math.abs(peak(mixed as string) - peak(path.join(dir(), 'a.wav')))).toBeLessThan(0.2)
      } finally {
        await film.close()
      }
    }
  }, 40_000)

  it('没有提供 seek、画面出错时写明原因', async () => {
    page('')
    await expect(open()).rejects.toThrow('window.dfsVideo.seek')
    page(`window.dfsVideo = { seek(s) { if (s > 0.2) throw new Error('boom') } }`)
    const film = await open()
    try {
      await expect(film.shoot(5)).rejects.toThrow('boom')
    } finally {
      await film.close()
    }
  }, 40_000)

  it('页面碰不到工程外的地址，声音也只能是工程里的文件', async () => {
    let hits = 0
    const outside = createServer((_, res) => {
      hits++
      res.writeHead(200, { 'access-control-allow-origin': '*' }).end('x')
    })
    await new Promise<void>((resolve) => outside.listen(0, '127.0.0.1', resolve))
    const { port } = outside.address() as { port: number }
    page(`${DRAW}
      await fetch('http://127.0.0.1:${port}/a').catch(() => {})
      new Image().src = 'http://127.0.0.1:${port}/b'
      window.dfsVideo = { seek }`)
    const film = await open()
    await film.close()
    outside.close()
    expect(hits).toBe(0)
  }, 30_000)
})
