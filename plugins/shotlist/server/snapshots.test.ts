import { afterAll, describe, expect, it } from 'vitest'
import { frameDocument } from './frame-html.ts'
import { ChromeSnapshots, findBrowser } from './snapshots.ts'
import { cleanTempDirs, PNG, tempDir } from './testing.ts'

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
    const shot = await shots.take({ html, width: 200, height: 100, scale: 0.5, format: 'png' })
    const png = Buffer.from(shot.data, 'base64')
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([100, 50])
    expect(asked).toContain('/api/media/file')
    expect(asked).not.toContain('/api/media/ran')
    const again = await shots.take({ html, width: 200, height: 100, scale: 1, format: 'jpeg' })
    expect(again.mimeType).toBe('image/jpeg')
  })

  it('截图时量出每个 data-name 块在画幅里的位置，字幕标出来；脚本照样不跑', { timeout: 60_000 }, async () => {
    const html = frameDocument({
      html: '<div data-name="卡" style="position:absolute;left:10px;top:20px;width:50px;height:30px"></div><div data-caption data-name="字" style="position:absolute;left:0;bottom:0;width:200px;height:10px">字</div><script>document.body.innerHTML=""</script>',
      width: 200,
      height: 100,
      urlOf: () => ({ url: '', missing: null }),
    })
    const shot = await shots.take({ html, width: 200, height: 100, scale: 0.5, format: 'webp', measure: true })
    expect(shot.blocks).toEqual([
      { name: '卡', caption: false, x: 10, y: 20, width: 50, height: 30 },
      expect.objectContaining({ name: '字', caption: true }),
    ])
  })
})

it('找不到 Chrome 时写明截不了', async () => {
  const shots = new ChromeSnapshots({ cacheDir: tempDir(), media: async () => new Response(null), executable: null })
  expect(shots.available).toBe(false)
  await expect(shots.take({ html: '', width: 1, height: 1, scale: 1, format: 'png' })).rejects.toThrow('没有 Chrome')
  expect(findBrowser('')).toBeNull()
})
