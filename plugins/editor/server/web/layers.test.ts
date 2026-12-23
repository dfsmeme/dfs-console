import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { EDIT_FILE, type EditLayerInput } from '@dfs/contracts'
import { filmBrowser, findOnPath } from '@dfs/plugin-server/render-browser'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { preparePage } from '../frame-page.ts'
import { soundArgs, WebFilm } from './film.ts'

const canShoot = Boolean(filmBrowser() && findOnPath('ffmpeg'))
let root: string

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'web-layers-'))
  mkdirSync(path.join(root, 'video'))
  writeFileSync(
    path.join(dir(), 'index.html'),
    `<!doctype html><html><head><meta name="dfs-video" content="width=160, height=90, fps=10, duration=2"></head><body style="margin:0;background:#00f"><script>window.dfsVideo = { seek() {} }</script></body></html>`,
  )
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const dir = () => path.join(root, 'video')
const file = (name: string, text: string) => writeFileSync(path.join(dir(), name), text)
const edit = (layers: EditLayerInput[]) => file(EDIT_FILE, JSON.stringify({ version: 1, layers }))
const make = (name: string, ...args: string[]) => {
  const made = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', ...args, path.join(dir(), name)])
  expect(made.stderr.toString()).toBe('')
}
const open = () => WebFilm.open({ engineDir: dir(), tempDir: path.join(root, 'tmp'), pages: 1 })

async function within(run: (film: WebFilm) => Promise<void>) {
  const film = await open()
  try {
    await run(film)
  } finally {
    await film.close()
  }
}

function pixel(png: Buffer, x: number, y: number) {
  const read = spawnSync(
    'ffmpeg',
    ['-v', 'error', '-i', '-', '-vf', `format=rgb24,crop=1:1:${x}:${y}`, '-f', 'rawvideo', '-'],
    { input: png },
  )
  return [...read.stdout].map((value) => Math.round(value / 255)).join()
}
const BLUE = '0,0,1'
const RED = '1,0,0'
const GREEN = '0,1,0'

describe('图层的声音', () => {
  it('变速和淡入淡出按片子里的时长算，没调过的不多写', () => {
    const sound = { src: 'a.wav', file: '/a.wav', start: 1, from: 2, duration: 3, volume: 1, channels: 2 }
    const filter = (rest: object) => {
      const args = soundArgs([{ ...sound, ...rest }], 5, '/o.wav')
      return args[args.indexOf('-filter_complex') + 1]
    }
    expect(filter({})).not.toMatch(/atempo|afade/)
    const changed = filter({ rate: 0.25, fadeIn: 0.5, fadeOut: 1 })
    expect(changed).toContain('atrim=start=2:duration=0.75')
    expect(changed).toContain('atempo=0.5,atempo=0.5')
    expect(changed).toContain('afade=t=in:st=0:d=0.5')
    expect(changed).toContain('afade=t=out:st=2:d=1')
  })
})

describe('把图层交给页面', () => {
  it('没有图层时页面和原来一样；文字里的引号和标签不会截断页面', () => {
    const html = '<head><meta name="dfs-video" content="width=160, height=90, fps=10, duration=2"></head>'
    expect(preparePage(html, '/a/', 'web', null, { version: 1, layers: [] })).toBe(preparePage(html, '/a/', 'web'))
    const text = `'"</script><b>&amp;`
    const layer = { kind: 'text', id: 't', name: '', start: 0, duration: 1, hidden: false, text } as never
    const page = preparePage(html, '/a/', 'web', null, { version: 1, layers: [layer] })
    expect(page.match(/<\/script>/g)).toHaveLength(2)
    expect(page).toContain('&#39;')
  })
})

describe.runIf(canShoot)('画图层', () => {
  it('后面的图层盖住前面的，只在自己的时间里出现，隐藏的不画', async () => {
    make('red.png', '-i', 'color=c=red:s=16x9', '-frames:v', '1')
    edit([
      { kind: 'image', id: 'a', start: 0, duration: 1, src: 'red.png' },
      {
        kind: 'motion',
        id: 'b',
        start: 0.5,
        duration: 1,
        module: 'bar.js',
        box: { x: 0, y: 0, width: 80, height: 90 },
        controls: [{ key: 'color', label: '颜色', type: 'color', default: '#ffffff' }],
        params: { color: '#00ff00' },
      },
      { kind: 'image', id: 'c', start: 0, duration: 2, src: 'red.png', hidden: true },
    ])
    file(
      'bar.js',
      `export function render({ el, progress, params, width, height }) {
        el.innerHTML = '<div style="background:' + params.color + ';height:' + height + 'px;width:' + width * progress + 'px"></div>'
      }`,
    )
    await within(async (film) => {
      expect(pixel(await film.shoot(2), 40, 45)).toBe(RED)
      const later = await film.shoot(12)
      expect(pixel(later, 40, 45)).toBe(GREEN)
      expect(pixel(later, 70, 45)).toBe(BLUE)
      expect(pixel(await film.shoot(6), 40, 45)).toBe(RED)
      expect(pixel(await film.shoot(18), 40, 45)).toBe(BLUE)
    })
  }, 30_000)

  it('铺满时多出来的部分按图层的框裁掉', async () => {
    make('red.png', '-i', 'color=c=red:s=40x40', '-frames:v', '1')
    const box = { x: 40, y: 30, width: 80, height: 30 }
    edit([{ kind: 'image', id: 'a', start: 0, duration: 2, src: 'red.png', fit: 'cover', box }])
    await within(async (film) => {
      const png = await film.shoot(2)
      expect(pixel(png, 80, 45)).toBe(RED)
      expect(pixel(png, 80, 20)).toBe(BLUE)
      expect(pixel(png, 80, 70)).toBe(BLUE)
    })
  }, 15_000)

  it('只取素材的一块，按框摆好，框外和没取的都不露', async () => {
    const halves = ['-i', 'color=c=red:s=80x90:r=10:d=1', '-f', 'lavfi', '-i', 'color=c=lime:s=80x90:r=10:d=1']
    make('v.mp4', ...halves, '-filter_complex', 'hstack', '-pix_fmt', 'yuv420p')
    make('p.png', ...halves, '-filter_complex', 'hstack', '-frames:v', '1')
    const crop = { x: 0.25, y: 0, width: 0.5, height: 0.5 }
    const shown = { start: 0, duration: 2, crop, box: { x: 40, y: 0, width: 80, height: 90 } }
    for (const layer of [
      { ...shown, kind: 'video' as const, id: 'a', src: 'v.mp4' },
      { ...shown, kind: 'image' as const, id: 'a', src: 'p.png' },
    ]) {
      edit([layer])
      await within(async (film) => {
        const png = await film.shoot(2)
        expect([50, 70, 90, 110].map((x) => pixel(png, x, 45))).toEqual([RED, RED, GREEN, GREEN])
        expect([pixel(png, 30, 45), pixel(png, 130, 45), pixel(png, 80, 15), pixel(png, 80, 75)]).toEqual(
          Array(4).fill(BLUE),
        )
      })
      edit([{ ...layer, fit: 'cover' }])
      await within(async (film) => {
        const png = await film.shoot(2)
        expect([pixel(png, 60, 5), pixel(png, 100, 85)]).toEqual([RED, GREEN])
        expect([pixel(png, 30, 45), pixel(png, 130, 45)]).toEqual([BLUE, BLUE])
      })
    }
  }, 40_000)

  it('视频按取用位置和速度画', async () => {
    make(
      'v.mp4',
      ...['-i', 'color=c=red:s=160x90:r=10:d=1', '-f', 'lavfi', '-i', 'color=c=lime:s=160x90:r=10:d=1'],
      ...['-filter_complex', '[0][1]concat=n=2:v=1:a=0', '-pix_fmt', 'yuv420p'],
    )
    edit([{ kind: 'video', id: 'v', start: 0, duration: 1.5, src: 'v.mp4', from: 0.2, speed: 1.5 }])
    await within(async (film) => {
      expect(pixel(await film.shoot(3), 80, 45)).toBe(RED)
      expect(pixel(await film.shoot(8), 80, 45)).toBe(GREEN)
      expect(pixel(await film.shoot(4), 80, 45)).toBe(RED)
    })
  }, 30_000)

  it('来回跳着截，用完的视频不会卡住后面的帧', async () => {
    make('v.mp4', '-i', 'color=c=red:s=160x90:r=10:d=3', '-pix_fmt', 'yuv420p')
    file(
      'index.html',
      `<!doctype html><html><head><meta name="dfs-video" content="width=160, height=90, fps=10, duration=9"></head><body style="margin:0;background:#00f"><script>window.dfsVideo = { seek() {} }</script></body></html>`,
    )
    edit([
      { kind: 'video', id: 'a', start: 0, duration: 1.5, src: 'v.mp4' },
      { kind: 'video', id: 'b', start: 1.5, duration: 2, src: 'v.mp4', from: 0.5 },
    ])
    await within(async (film) => {
      for (const frame of [7, 22, 30, 33, 7, 60, 20]) {
        expect(pixel(await film.shoot(frame), 80, 45)).toBe(frame < 35 ? RED : BLUE)
      }
    })
  }, 15_000)

  it('动效出错、剪辑文件写坏都不出片，说得出是哪一层', async () => {
    edit([{ kind: 'motion', id: 'b', name: '进度条', start: 0, duration: 1, module: 'bar.js' }])
    file('bar.js', `export function render() { throw new Error('boom') }`)
    await within(async (film) => {
      await expect(film.shoot(1)).rejects.toThrow(/进度条.*boom/)
    })
    file(EDIT_FILE, '{')
    await expect(open()).rejects.toThrow()
  }, 30_000)
})
