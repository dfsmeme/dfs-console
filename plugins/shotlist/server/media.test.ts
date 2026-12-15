import { spawnSync } from 'node:child_process'
import { existsSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { type Grabbed, MEDIA_STATE_HEADER, Media, shrinkWithFfmpeg } from './media.ts'
import { findProjectFile, listMediaFiles, readProjectEngine } from './project-files.ts'
import type { Setup } from './testing.ts'
import {
  ASSET_A,
  ASSET_B,
  cleanTempDirs,
  fakeShrinker,
  PNG,
  pngOfSize,
  SHRUNK,
  setup,
  shrinks,
  tempDir,
  writeFile,
} from './testing.ts'

afterEach(cleanTempDirs)

const get = (s: Setup, url: string) => s.app.fetch(new Request(`http://127.0.0.1${url}`))
const isMissing = async (res: Response) =>
  res.headers.get('content-type')?.startsWith('image/svg') === true && (await res.text()).includes('stroke-dasharray')

describe('项目里的文件', () => {
  it('发项目里的图，带不许执行的响应头', async () => {
    const s = await setup()
    writeFile(s.dir, '素材/图 1.png', PNG)
    const res = await get(s, `/api/media/file?p=${encodeURIComponent('素材/图 1.png')}&v=1`)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(res.headers.get('content-security-policy')).toContain('sandbox')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(Buffer.from(await res.arrayBuffer())).toEqual(PNG)
  })

  it('跑出项目目录的路径、绝对路径、指到外面的符号链接都不给', async () => {
    const outside = tempDir('sb-out-')
    writeFile(outside, 'secret.png', PNG)
    const s = await setup()
    writeFile(s.dir, 'in/real.png', PNG)
    symlinkSync(path.join(outside, 'secret.png'), path.join(s.dir, 'link.png'))
    symlinkSync(outside, path.join(s.dir, 'dir'))
    symlinkSync(path.join(s.dir, 'in'), path.join(s.dir, 'inside'))
    for (const p of [
      `../${path.basename(outside)}/secret.png`,
      path.join(outside, 'secret.png'),
      'link.png',
      'dir/secret.png',
      'in/../../x.png',
      'in/%2e%2e/real.png',
      '',
    ])
      expect(await isMissing(await get(s, `/api/media/file?p=${encodeURIComponent(p)}`)), p).toBe(true)
    expect(findProjectFile(s.dir, 'inside/real.png')).not.toBeNull()
  })

  it('不是图、字体、视频的文件不给，改了后缀的链接也不给', async () => {
    const s = await setup()
    writeFile(s.dir, '.env', 'KEY=1')
    writeFile(s.dir, 'index.html', '<script>1</script>')
    symlinkSync(path.join(s.dir, '.env'), path.join(s.dir, 'env.png'))
    for (const p of ['.env', 'index.html', 'env.png'])
      expect(await isMissing(await get(s, `/api/media/file?p=${encodeURIComponent(p)}`)), p).toBe(true)
  })

  it('视频给定格的图，同一秒只截一次', async () => {
    const s = await setup()
    writeFile(s.dir, 'a.mp4', 'x')
    for (const _ of [1, 2]) {
      const res = await get(s, '/api/media/file?p=a.mp4&t=3.5')
      expect(res.headers.get('content-type')).toBe('image/jpeg')
      expect(Buffer.from(await res.arrayBuffer())).toEqual(PNG)
    }
  })

  it('SVG 当图发，单独打开也不执行', async () => {
    const s = await setup()
    writeFile(s.dir, 'a.svg', '<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>')
    const res = await get(s, '/api/media/file?p=a.svg')
    expect(res.headers.get('content-security-policy')).toBe("default-src 'none'; style-src 'unsafe-inline'; sandbox")
  })

  it('列出能用的图和视频，依赖目录、点开头的不列', () => {
    const dir = tempDir()
    for (const file of ['a.png', 'remotion/public/b.mp4', 'node_modules/c.png', '.git/d.png', 'x.ts', 'f.woff2'])
      writeFile(dir, file, 'x')
    expect(listMediaFiles(dir, '', 10)).toEqual(['a.png', 'remotion/public/b.mp4'])
    expect(listMediaFiles(dir, 'B.MP4', 10)).toEqual(['remotion/public/b.mp4'])
  })
})

describe('素材库里的素材', () => {
  it('按 ID 经工作台取，没有的写明缺哪个', async () => {
    const s = await setup()
    const file = path.join(tempDir('sb-lib-'), 'x.png')
    writeFileSync(file, PNG)
    s.host.addAsset(ASSET_A, '大衣', file)
    const res = await get(s, `/api/media/asset/${ASSET_A}`)
    expect(Buffer.from(await res.arrayBuffer())).toEqual(PNG)
    const missing = await get(s, `/api/media/asset/${ASSET_B}`)
    expect(await missing.text()).toContain('缺少素材')
  })

  it('缺素材的图里的字转义', async () => {
    const s = await setup()
    const text = await (await get(s, `/api/media/missing?label=${encodeURIComponent('<script>"&')}`)).text()
    expect(text).not.toContain('<script>')
  })
})

describe('拿不到的分清是暂时的还是真缺', () => {
  const stateOf = async (res: Promise<Response>) => (await res).headers.get(MEDIA_STATE_HEADER)

  it('素材库连不上、出错是暂时的；素材不在、文件不在是真缺；拿到的不标', async () => {
    const s = await setup()
    const file = path.join(tempDir('sb-lib-'), 'x.png')
    s.host.addAsset(ASSET_A, '大衣', file)
    const asked = () => stateOf(Promise.resolve(get(s, `/api/media/asset/${ASSET_A}`)))
    s.host.libraryDown = true
    expect(await asked()).toBe('late')
    s.host.libraryDown = false
    expect(await asked()).toBe('absent')
    writeFileSync(file, PNG)
    expect(await asked()).toBeNull()
    expect(await stateOf(Promise.resolve(get(s, `/api/media/asset/${ASSET_B}`)))).toBe('absent')
    expect(await stateOf(Promise.resolve(get(s, '/api/media/file?p=none.png')))).toBe('absent')
  })

  it('定格超时是暂时的，不拿第 0 秒顶替存下；那一秒截不了才退到第 0 秒', async () => {
    const s = await setup()
    writeFile(s.dir, 'a.mp4', 'x')
    const asked: number[] = []
    let answer: Grabbed = 'late'
    const media = new Media({
      projectDir: s.dir,
      cacheDir: tempDir('sb-cache-'),
      library: s.library,
      grab: async (_file, at, out) => {
        asked.push(at)
        if (at > 0) return answer
        writeFileSync(out, PNG)
        return 'ok'
      },
    })
    expect(await stateOf(media.file('a.mp4', 3, true))).toBe('late')
    expect(asked).toEqual([3])
    answer = 'bad'
    expect(await stateOf(media.file('a.mp4', 3, true))).toBeNull()
    expect(asked).toEqual([3, 3, 0])
  })
})

describe('画面稿里的图不超过画幅的长边', () => {
  beforeEach(() => {
    shrinks.length = 0
  })

  it('项目里的大图给缩小的 WebP，缩一次存下；没超过的照原样', async () => {
    const s = await setup()
    writeFile(s.dir, 'big.png', pngOfSize(3000, 1000))
    writeFile(s.dir, 'fit.png', pngOfSize(1080, 1920))
    for (const _ of [1, 2]) {
      const res = await get(s, '/api/media/file?p=big.png&v=1')
      expect(res.headers.get('content-type')).toBe('image/webp')
      expect(res.headers.get('content-security-policy')).toContain('sandbox')
      expect(Buffer.from(await res.arrayBuffer())).toEqual(SHRUNK)
    }
    expect(shrinks).toEqual([{ file: expect.stringContaining('big.png'), side: 1920 }])
    const fit = await get(s, '/api/media/file?p=fit.png')
    expect(fit.headers.get('content-type')).toBe('image/png')
    expect(Buffer.from(await fit.arrayBuffer())).toEqual(pngOfSize(1080, 1920))
  })

  it('画幅改成横的照新的长边缩；原图换了重新缩', async () => {
    const s = await setup()
    writeFile(s.dir, 'big.png', pngOfSize(2400, 2400))
    await get(s, '/api/media/file?p=big.png')
    s.host.setStoryboard((board) => Object.assign(board, { width: 1280, height: 720 }))
    await s.service.refreshStoryboard()
    await get(s, '/api/media/file?p=big.png')
    writeFile(s.dir, 'big.png', Buffer.concat([pngOfSize(2400, 2400), Buffer.from('x')]))
    await get(s, '/api/media/file?p=big.png')
    expect(shrinks.map((shrink) => shrink.side)).toEqual([1920, 1280, 1280])
  })

  it('素材库的图按素材的宽高判断，视频那一刻的帧同样缩', async () => {
    const s = await setup()
    const file = path.join(tempDir('sb-lib-'), 'x.png')
    writeFileSync(file, PNG)
    s.host.addAsset(ASSET_A, '大图', file)
    const asset = s.host.assets.get(ASSET_A)
    if (asset) Object.assign(asset.brief, { width: 4000, height: 3000 })
    expect(await (await get(s, `/api/media/asset/${ASSET_A}`)).headers.get('content-type')).toBe('image/webp')
    const video = new Media({
      projectDir: s.dir,
      cacheDir: tempDir('sb-cache-'),
      library: s.library,
      side: () => 1920,
      shrinker: fakeShrinker,
      grab: async (_file, _at, out) => {
        writeFileSync(out, pngOfSize(3840, 2160))
        return 'ok'
      },
    })
    writeFile(s.dir, 'a.mp4', 'x')
    const still = await video.file('a.mp4', 1, true)
    expect(still.headers.get('content-type')).toBe('image/webp')
    expect(shrinks.map((shrink) => shrink.file)).toEqual([file, expect.stringMatching(/stills/)])
  })

  it('SVG、GIF 不缩', async () => {
    const s = await setup()
    writeFile(s.dir, 'a.gif', pngOfSize(5000, 5000))
    const res = await get(s, '/api/media/file?p=a.gif')
    expect(res.headers.get('content-type')).toBe('image/gif')
    expect(shrinks).toEqual([])
  })
})

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0

describe.runIf(hasFfmpeg)('用真的 ffmpeg 缩图', () => {
  it('读出宽高，按长边缩成 WebP，带透明的不丢', { timeout: 60_000 }, async () => {
    const dir = tempDir('sb-ff-')
    const src = path.join(dir, 'wide.png')
    spawnSync('ffmpeg', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=c=red@0.5:s=3000x1500,format=rgba',
      '-frames:v',
      '1',
      src,
    ])
    expect(await shrinkWithFfmpeg.size(src)).toEqual({ width: 3000, height: 1500 })
    const out = path.join(dir, 'out.webp')
    expect(await shrinkWithFfmpeg.shrink(src, 1920, out)).toBe(true)
    expect(existsSync(out)).toBe(true)
    expect(await shrinkWithFfmpeg.size(out)).toEqual({ width: 1920, height: 960 })
    const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=pix_fmt', '-of', 'csv=p=0', out])
    expect(probe.stdout.toString()).toContain('yuva')
  })
})

it('项目的工程只读 .dfs/project.json，读不到写明原因', () => {
  const dir = tempDir()
  writeFile(dir, 'remotion/package.json', JSON.stringify({ dependencies: { remotion: '4' } }))
  expect(readProjectEngine(dir)).toEqual({
    project: null,
    problem: '没有项目：项目里没有 .dfs/project.json（在工作台添加这个项目时会写它）',
  })
  writeFile(dir, '.dfs/project.json', '{"id":"p"}')
  expect(readProjectEngine(dir).problem).toBe('没有项目：.dfs/project.json 里未写引擎和项目目录')
  writeFile(dir, '.dfs/project.json', '{"id":"p","engine":"remotion","engineDir":"video"}')
  expect(readProjectEngine(dir).problem).toBe('没有项目：.dfs/project.json 写的项目目录 video/ 不在')
  writeFile(dir, '.dfs/project.json', '{"id":"p","engine":"remotion","engineDir":"remotion"}')
  expect(readProjectEngine(dir)).toEqual({ project: { engine: 'remotion', dir: 'remotion' }, problem: null })
})
