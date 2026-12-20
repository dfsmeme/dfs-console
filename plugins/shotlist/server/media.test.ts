import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { type Grabbed, MEDIA_STATE_HEADER } from '@dfs/plugin-server/media'
import { testMediaRoutes } from '@dfs/plugin-server/test-media'
import { ASSET_A, ASSET_B, cleanTempDirs, PNG, pngOfSize, tempDir, writeFile } from '@dfs/plugin-server/testing'
import { afterEach, describe, expect, it } from 'vitest'
import { type Setup, setup } from './testing.ts'

afterEach(cleanTempDirs)
testMediaRoutes(setup)

const get = async (s: Setup, url: string) => s.app.fetch(new Request(`http://127.0.0.1${url}`))

it('从项目状态读工程，按文件名列图和视频，跳过依赖、隐藏目录和字体', async () => {
  const s = await setup()
  writeFile(s.dir, '.dfs/project.json', JSON.stringify({ engine: 'hyperframes', engineDir: 'video' }))
  for (const file of ['a.png', 'video/b.mp4', 'node_modules/c.png', '.git/d.png', 'x.ts', 'f.woff2'])
    writeFile(s.dir, file, 'x')
  expect(await (await get(s, '/api/shotlist')).json()).toMatchObject({
    engine: { project: { engine: 'hyperframes', dir: 'video' }, problem: null },
  })
  expect(await (await get(s, '/api/files')).json()).toEqual({ files: ['a.png', 'video/b.mp4'] })
  expect(await (await get(s, '/api/files?q=B.MP4')).json()).toEqual({ files: ['video/b.mp4'] })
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
  expect(s.shrinks.map((shrink) => shrink.side)).toEqual([1920, 1280, 1280])
})

describe('拿不到的分清是暂时的还是真缺', () => {
  const stateOf = async (res: Promise<Response>) => (await res).headers.get(MEDIA_STATE_HEADER)

  it('素材库连不上、出错是暂时的；素材不在、文件不在是真缺；拿到的不标', async () => {
    const s = await setup()
    const file = path.join(tempDir('sb-lib-'), 'x.png')
    s.host.library.addAsset(ASSET_A, '大衣', file)
    const asked = () => stateOf(get(s, `/api/media/asset/${ASSET_A}`))
    s.host.library.down = true
    expect(await asked()).toBe('late')
    s.host.library.down = false
    expect(await asked()).toBe('absent')
    writeFileSync(file, PNG)
    expect(await asked()).toBeNull()
    expect(await stateOf(get(s, `/api/media/asset/${ASSET_B}`))).toBe('absent')
    expect(await stateOf(get(s, '/api/media/file?p=none.png'))).toBe('absent')
  })

  it('定格超时是暂时的，不拿第 0 秒顶替存下；那一秒截不了才退到第 0 秒', async () => {
    const asked: number[] = []
    let answer: Grabbed = 'late'
    const s = await setup({
      grab: async (_file, at, out) => {
        asked.push(at)
        if (at > 0) return answer
        writeFileSync(out, PNG)
        return 'ok'
      },
    })
    writeFile(s.dir, 'a.mp4', 'x')
    const url = '/api/media/file?p=a.mp4&t=3'
    expect((await get(s, url)).headers.get(MEDIA_STATE_HEADER)).toBe('late')
    expect(asked).toEqual([3])
    answer = 'bad'
    for (const _ of [1, 2]) {
      const res = await get(s, url)
      expect(res.headers.get(MEDIA_STATE_HEADER)).toBeNull()
      expect(res.headers.get('content-type')).toBe('image/jpeg')
      expect(Buffer.from(await res.arrayBuffer())).toEqual(PNG)
    }
    expect(asked).toEqual([3, 3, 0])
  })
})
