import { writeFileSync } from 'node:fs'
import { testMediaRoutes } from '@dfs/plugin-server/test-media'
import { cleanTempDirs, PNG, pngOfSize, writeFile } from '@dfs/plugin-server/testing'
import { afterEach, expect, it } from 'vitest'
import { type Setup, setup } from './testing.ts'

afterEach(cleanTempDirs)
testMediaRoutes(setup)

const get = async (s: Setup, url: string) => s.app.fetch(new Request(`http://127.0.0.1${url}`))

it('从项目状态读工程，按文件名列图和视频，跳过依赖、隐藏目录和字体', async () => {
  const s = setup()
  writeFile(s.dir, '.dfs/project.json', JSON.stringify({ engine: 'remotion', engineDir: 'video' }))
  for (const file of ['a.png', 'video/b.mp4', 'node_modules/c.png', '.git/d.png', 'x.ts', 'f.woff2'])
    writeFile(s.dir, file, 'x')
  expect(await (await get(s, '/api/storyboard')).json()).toMatchObject({
    engine: { project: { engine: 'remotion', dir: 'video' }, problem: null },
  })
  expect(await (await get(s, '/api/files')).json()).toEqual({ files: ['a.png', 'video/b.mp4'] })
  expect(await (await get(s, '/api/files?q=B.MP4')).json()).toEqual({ files: ['video/b.mp4'] })
})

it('画幅改成横的照新的长边缩；原图换了重新缩', async () => {
  const s = setup()
  writeFile(s.dir, 'big.png', pngOfSize(2400, 2400))
  await get(s, '/api/media/file?p=big.png')
  s.service.write('', [{ op: 'update_board', width: 1280, height: 720 }], '改画幅')
  await get(s, '/api/media/file?p=big.png')
  writeFile(s.dir, 'big.png', Buffer.concat([pngOfSize(2400, 2400), Buffer.from('x')]))
  await get(s, '/api/media/file?p=big.png')
  expect(s.shrinks.map((shrink) => shrink.side)).toEqual([1920, 1280, 1280])
})

it('视频定格超时退到第 0 秒，同一秒只截一次，不带镜头表的状态头', async () => {
  const calls: number[] = []
  const s = setup({
    grab: async (_file, at, out) => {
      calls.push(at)
      if (at) return 'late'
      writeFileSync(out, PNG)
      return 'ok'
    },
  })
  writeFile(s.dir, 'a.mp4', 'x')
  for (const _ of [1, 2]) {
    const res = await get(s, '/api/media/file?p=a.mp4&t=3.5')
    expect(res.headers.get('content-type')).toBe('image/jpeg')
    expect(Buffer.from(await res.arrayBuffer())).toEqual(PNG)
  }
  expect(calls).toEqual([3.5, 0])
  expect((await get(s, '/api/media/file?p=none.png')).headers.has('X-Frame-Media')).toBe(false)
})
