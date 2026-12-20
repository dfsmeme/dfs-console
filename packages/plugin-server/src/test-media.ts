import { symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { FrameGrabber } from './media.ts'
import { ASSET_A, ASSET_B, type FakeLibrary, PNG, pngOfSize, SHRUNK, tempDir, writeFile } from './testing.ts'

interface MediaSetup {
  dir: string
  app: { fetch(request: Request): Response | Promise<Response> }
  host: { library: FakeLibrary; requests: string[] }
  shrinks: { file: string; side: number }[]
}

const get = (s: MediaSetup, url: string, headers: Record<string, string> = {}) =>
  s.app.fetch(new Request(`http://127.0.0.1${url}`, { headers }))

export function testMediaRoutes(setup: (options?: { grab?: FrameGrabber }) => MediaSetup | Promise<MediaSetup>) {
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
      const outside = tempDir()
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
      const inside = await get(s, '/api/media/file?p=inside/real.png')
      expect(Buffer.from(await inside.arrayBuffer())).toEqual(PNG)
      expect(await (await get(s, '/api/files')).json()).toEqual({ files: ['in/real.png'] })
    })

    it('不是图、字体、视频的文件不给，改了后缀的链接也不给', async () => {
      const s = await setup()
      writeFile(s.dir, '.env', 'KEY=1')
      writeFile(s.dir, 'index.html', '<script>1</script>')
      symlinkSync(path.join(s.dir, '.env'), path.join(s.dir, 'env.png'))
      for (const p of ['.env', 'index.html', 'env.png'])
        expect(await isMissing(await get(s, `/api/media/file?p=${encodeURIComponent(p)}`)), p).toBe(true)
    })

    it('SVG 当图发，单独打开也不执行', async () => {
      const s = await setup()
      writeFile(s.dir, 'a.svg', '<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>')
      const res = await get(s, '/api/media/file?p=a.svg')
      expect(res.headers.get('content-security-policy')).toBe("default-src 'none'; style-src 'unsafe-inline'; sandbox")
    })
  })

  describe('素材库里的素材', () => {
    it('按 ID 经工作台取，没有的写明缺哪个', async () => {
      const s = await setup()
      const file = path.join(tempDir(), 'x.png')
      writeFileSync(file, PNG)
      s.host.library.addAsset(ASSET_A, '大衣', file)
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

  describe('素材库转发', () => {
    it('挑素材之前先问素材库连不连得上（经工作台，没起来的由工作台先起），不再自己列素材', async () => {
      const s = await setup()
      expect(await (await get(s, '/api/library')).json()).toEqual({ ok: true, error: null })
      expect(s.host.requests.at(-1)).toBe('GET /host/plugins/assets/api/health')
      s.host.library.down = true
      const down = (await (await get(s, '/api/library?q=04')).json()) as { ok: boolean; error: string }
      expect(down.ok).toBe(false)
      expect(down.error).toMatch(/^无法连接素材库/)
      expect(s.host.requests.some((url) => url.includes('/api/assets?'))).toBe(false)
    })

    it('配图素材那一段开头的一帧转给素材插件取，取不到回 204', async () => {
      const s = await setup()
      s.host.library.addAsset(ASSET_B, '04.mp4', null, 'screen', 100)
      const res = await get(s, `/api/library/${ASSET_B}/frame?t=239.5`)
      expect(res.status).toBe(200)
      expect(res.headers.get('content-type')).toBe('image/jpeg')
      expect(s.host.requests.at(-1)).toMatch(/\/api\/assets\/ast_01ARYZ6S41TSV4RRFFQ69G5FAB\/frame\?t=239\.5&w=\d+$/)
      expect((await get(s, `/api/library/${ASSET_A}/frame?t=1`)).status).toBe(204)
    })

    it('配图素材在弹层里播：转给素材插件，先压缩版、没有时原片，带着 Range', async () => {
      const s = await setup()
      const id = ASSET_B
      s.host.library.addAsset(id, '04.mp4', null, 'screen', 100)
      const original = await get(s, `/api/library/${id}/media`, { range: 'bytes=0-' })
      expect(original.status).toBe(206)
      expect(original.headers.get('content-range')).toBe('bytes 0-2/3')
      expect(original.headers.get('content-security-policy')).toBe('sandbox')
      expect(s.host.requests.filter((line) => !line.startsWith('GET '))).toEqual([
        `/host/plugins/assets/api/assets/${id}/preview bytes=0-`,
        `/host/plugins/assets/api/assets/${id}/file bytes=0-`,
      ])
      s.host.library.previews.add(id)
      expect((await get(s, `/api/library/${id}/media`)).headers.get('content-type')).toBe('video/mp4')
      expect(s.host.requests.at(-1)).toBe(`/host/plugins/assets/api/assets/${id}/preview `)
      expect((await get(s, `/api/library/${ASSET_A}/media`)).status).toBe(204)
    })
  })

  describe('画面稿里的图不超过画幅的长边', () => {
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
      expect(s.shrinks).toEqual([{ file: expect.stringContaining('big.png'), side: 1920 }])
      const fit = await get(s, '/api/media/file?p=fit.png')
      expect(fit.headers.get('content-type')).toBe('image/png')
      expect(Buffer.from(await fit.arrayBuffer())).toEqual(pngOfSize(1080, 1920))
    })

    it('素材库的图按素材的宽高判断，视频那一刻的帧同样缩', async () => {
      const s = await setup({
        grab: async (_file, _at, out) => {
          writeFileSync(out, pngOfSize(3840, 2160))
          return 'ok'
        },
      })
      const file = path.join(tempDir(), 'x.png')
      writeFileSync(file, PNG)
      s.host.library.addAsset(ASSET_A, '大图', file)
      const asset = s.host.library.assets.get(ASSET_A)
      if (asset) Object.assign(asset.brief, { width: 4000, height: 3000 })
      expect((await get(s, `/api/media/asset/${ASSET_A}`)).headers.get('content-type')).toBe('image/webp')
      writeFile(s.dir, 'a.mp4', 'x')
      const still = await get(s, '/api/media/file?p=a.mp4&t=1&v=1')
      expect(still.headers.get('content-type')).toBe('image/webp')
      expect(s.shrinks.map((shrink) => shrink.file)).toEqual([file, expect.stringMatching(/stills/)])
    })

    it('SVG、GIF 不缩', async () => {
      const s = await setup()
      writeFile(s.dir, 'a.gif', pngOfSize(5000, 5000))
      const res = await get(s, '/api/media/file?p=a.gif')
      expect(res.headers.get('content-type')).toBe('image/gif')
      expect(s.shrinks).toEqual([])
    })
  })
}
