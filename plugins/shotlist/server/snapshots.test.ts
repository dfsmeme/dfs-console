import { MEDIA_STATE_HEADER } from '@dfs/plugin-server/media'
import { cleanTempDirs, PNG, tempDir } from '@dfs/plugin-server/testing'
import { afterAll, describe, expect, it } from 'vitest'
import { frameDocument } from './frame-html.ts'
import { ChromeSnapshots, FRAME_ORIGIN, findBrowser, MediaNotReady } from './snapshots.ts'

afterAll(cleanTempDirs)

const asked: string[] = []
const browser = findBrowser()

describe.runIf(browser)('用真的 Chrome 截画面稿', () => {
  const shots = new ChromeSnapshots({
    cacheDir: tempDir('sb-chrome-'),
    media: async (url) => {
      asked.push(url.pathname)
      return new Response(PNG, { headers: { 'content-type': 'image/png' } })
    },
  })

  afterAll(() => shots.close())

  it('按画幅截，只取本插件的图；外链、脚本都不动', { timeout: 60_000 }, async () => {
    const html = frameDocument({
      html: '<div style="position:absolute;inset:0;background:#f00"></div>',
      width: 200,
      height: 100,
      urlOf: () => ({ url: '/api/media/file?p=a.png', missing: null }),
    }).replace(
      '</body>',
      '<img src="/api/media/file?p=a.png"><img src="http://example.com/a.png"><script>document.body.innerHTML="<img src=/api/media/ran>"</script></body>',
    )
    const media = [`${FRAME_ORIGIN}/api/media/file?p=a.png`]
    const shot = await shots.take({ html, width: 200, height: 100, scale: 0.5, format: 'png', media })
    const png = Buffer.from(shot.data, 'base64')
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([100, 50])
    expect(asked).toContain('/api/media/file')
    expect(asked).not.toContain('/api/media/ran')
    const again = await shots.take({ html, width: 200, height: 100, scale: 1, format: 'jpeg', media })
    expect(again.mimeType).toBe('image/jpeg')
  })

  it('截图时量出每个 data-name 块在画幅里的位置，字幕标出来；脚本照样不跑', { timeout: 60_000 }, async () => {
    const html = frameDocument({
      html: '<div data-name="卡" style="position:absolute;left:10px;top:20px;width:50px;height:30px"></div><div data-caption data-name="字" style="position:absolute;left:0;bottom:0;width:200px;height:10px">字</div><script>document.body.innerHTML=""</script>',
      width: 200,
      height: 100,
      urlOf: () => ({ url: '', missing: null }),
    })
    const shot = await shots.take({
      html,
      width: 200,
      height: 100,
      scale: 0.5,
      format: 'webp',
      media: [],
      measure: true,
    })
    expect(shot.blocks).toEqual([
      { name: '卡', caption: false, x: 10, y: 20, width: 50, height: 30 },
      expect.objectContaining({ name: '字', caption: true }),
    ])
  })
})

describe.runIf(browser)('素材没齐时截图如实说', () => {
  const url = (name: string) => `${FRAME_ORIGIN}/api/media/file?p=${name}`
  const answers: Record<string, () => Promise<Response>> = {
    'ok.png': async () => new Response(PNG, { headers: { 'content-type': 'image/png' } }),
    'slow.png': () => new Promise(() => {}),
    'busy.png': async () => new Response('忙', { status: 503 }),
    'cut.png': async () => {
      throw new Error('断了')
    },
    'late.png': async () => new Response(PNG, { headers: { [MEDIA_STATE_HEADER]: 'late' } }),
    'gone.png': async () =>
      new Response(PNG, { headers: { 'content-type': 'image/png', [MEDIA_STATE_HEADER]: 'absent' } }),
  }
  const shots = new ChromeSnapshots({
    cacheDir: tempDir('sb-chrome-'),
    media: async (asked) => (answers[asked.searchParams.get('p') ?? ''] as () => Promise<Response>)(),
    waitMs: 8000,
  })
  afterAll(() => shots.close())

  const request = (...names: string[]) => ({
    html: `<!doctype html><body>${names.map((name) => `<img src="/api/media/file?p=${name}">`).join('')}</body>`,
    width: 100,
    height: 100,
    scale: 1,
    format: 'png' as const,
    media: names.map(url),
  })

  it('没取到的列出来，缺的另列；图照截给要看的人', { timeout: 60_000 }, async () => {
    const shot = await shots.take(request('ok.png', 'slow.png', 'busy.png', 'cut.png', 'late.png', 'gone.png'))
    expect(shot.late.sort()).toEqual(['busy.png', 'cut.png', 'late.png', 'slow.png'].map(url))
    expect(shot.absent).toEqual([url('gone.png')])
    expect(shot.rendered).toBe(true)
    expect((await shots.take(request('ok.png'))).late).toEqual([])
  })

  it('只要齐的那种：没取到就不截；只是缺素材的照截，说明不要才不截', { timeout: 60_000 }, async () => {
    const error = await shots.take({ ...request('ok.png', 'busy.png'), refuse: 'late' }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(MediaNotReady)
    expect(error).toMatchObject({ late: [url('busy.png')], temporary: true })
    expect((await shots.take({ ...request('gone.png'), refuse: 'late' })).absent).toEqual([url('gone.png')])
    await expect(shots.take({ ...request('gone.png'), refuse: 'incomplete' })).rejects.toMatchObject({
      temporary: false,
    })
  })

  it('等素材时不占着浏览器，别的照截；画面稿里有没列进来的素材算没齐', { timeout: 60_000 }, async () => {
    const order: string[] = []
    let release = () => {}
    const waiting = new Promise<Response>((resolve) => {
      release = () => resolve(new Response(PNG, { headers: { 'content-type': 'image/png' } }))
    })
    answers['waiting.png'] = () => waiting
    const slow = shots.take(request('waiting.png')).then(() => order.push('慢的'))
    await shots.take(request('ok.png')).then(() => order.push('快的'))
    release()
    await slow
    expect(order).toEqual(['快的', '慢的'])
    expect((await shots.take({ ...request('ok.png'), media: [] })).late).toEqual([url('ok.png')])
  })
})

it('找不到 Chrome 时写明截不了', async () => {
  const shots = new ChromeSnapshots({ cacheDir: tempDir(), media: async () => new Response(null), executable: null })
  expect(shots.available).toBe(false)
  await expect(shots.take({ html: '', width: 1, height: 1, scale: 1, format: 'png', media: [] })).rejects.toThrow(
    '没有 Chrome',
  )
  expect(findBrowser('')).toBeNull()
})
