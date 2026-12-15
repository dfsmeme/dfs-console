import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { resolvePublicPath } from '../static.ts'
import type { Encoder } from './encoders.ts'
import type { CompressionConfig } from './kinds.ts'
import { CompressionManager } from './manager.ts'
import { COMPRESSED_HEADER, NOT_READY, RETRY_AFTER_SECONDS, requestVersion, sendPublicFile } from './serve.ts'

const config: CompressionConfig = {
  enabled: true,
  videoWidth: 1280,
  videoBitrate: 1500,
  audioBitrate: 96,
  imageMaxSide: 1920,
  concurrency: 2,
}

const REMOTE = { 'x-forwarded-host': 'box.tailnet.ts.net' }
const LOCAL = { 'x-forwarded-host': '127.0.0.1:9010' }

describe('/static 给哪个文件', () => {
  let root: string
  let publicDir: string
  let server: Server
  let base: string
  let manager: CompressionManager
  let gate: Promise<void>
  let open: () => void
  let version: number
  let published: Record<string, number>

  const encode: Encoder = async (job) => {
    await gate
    writeFileSync(job.out, `compressed ${job.profile.kind}`)
    return { ok: true }
  }

  function source(rel: string, text: string) {
    const file = path.join(publicDir, ...rel.split('/'))
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, text.padEnd(4096, '.'))
    const past = Date.now() / 1000 - 60
    utimesSync(file, past, past)
  }

  async function start(holdMs = 10_000, findPreview?: (file: string) => Promise<string | null>) {
    manager = new CompressionManager({
      publicDir,
      cacheDir: path.join(root, 'cache'),
      config,
      findPreview,
      probe: async (file) => ({
        codec: 'h264',
        pixelFormat: 'yuv420p',
        width: 640,
        height: 360,
        alpha: file.endsWith('alpha.mov'),
      }),
      encode,
      holdMs,
      statusIntervalMs: 0,
      servedIntervalMs: 0,
      onServedChange: (files) => {
        version += 1
        for (const file of files) published[file] = version
        return version
      },
    })
    server = createServer(async (req, res) => {
      const url = new URL(req.url ?? '/', 'http://x')
      const resolved = await resolvePublicPath(publicDir, url.pathname.slice('/static/'.length))
      if (!resolved.ok) {
        res.writeHead(resolved.status)
        res.end()
        return
      }
      await sendPublicFile(req, res, resolved, {
        original: url.searchParams.has('orig'),
        compression: url.searchParams.has('no-manager') ? null : manager,
        version: requestVersion(url.search),
      })
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/static/`
    await manager.scan()
  }

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'editor-serve-'))
    version = 0
    published = {}
    publicDir = path.join(root, 'public')
    gate = new Promise((resolve) => {
      open = resolve
    })
    source('clips/a.mov', 'original video')
    source('voice/b.wav', 'original audio')
    source('img/c.png', 'original image')
    source('fonts/d.ttf', 'original font')
    source('img/e.gif', 'original gif')
  })

  afterEach(async () => {
    open()
    await manager.close()
    await new Promise((resolve) => server.close(resolve))
    rmSync(root, { recursive: true, force: true })
  })

  it('远端选定的版本跨压制完成保持一致，原片、透明视频和别的路径不能借用该地址', async () => {
    const file = path.join(root, 'preview.mp4')
    writeFileSync(file, 'library video')
    source('alpha.mov', 'alpha')
    let lookups = 0
    await start(100, async () => {
      lookups++
      return file
    })
    const [first, second] = await Promise.all([manager.videoVersions(), manager.videoVersions()])
    expect(first).toEqual(second)
    expect(lookups).toBe(1)
    expect(Object.keys(first)).toEqual(['clips/a.mov'])
    const v = first['clips/a.mov']
    expect(v).toMatch(/^asset-/)
    const url = `${base}clips/a.mov?v=${v}`
    const head = await fetch(url, { method: 'HEAD', headers: REMOTE })
    expect(head.headers.get('content-length')).toBe('13')
    expect(head.headers.get('cache-control')).toBe('no-store')
    expect(head.headers.get(COMPRESSED_HEADER)).toBe('borrowed')
    const range = (start: number, end: number) => fetch(url, { headers: { ...REMOTE, range: `bytes=${start}-${end}` } })
    expect(await (await range(0, 6)).text()).toBe('library')
    expect((await fetch(url, { headers: LOCAL })).status).toBe(204)
    expect((await fetch(`${url}&no-manager`, { headers: REMOTE })).status).toBe(204)
    expect((await fetch(`${base}alpha.mov?v=${v}`, { headers: REMOTE })).status).toBe(204)
    expect(await (await fetch(`${base}alpha.mov`, { headers: REMOTE })).text()).toMatch(/^alpha/)
    expect(await (await fetch(`${url}&orig`, { headers: REMOTE })).text()).toMatch(/^original video/)
    expect(manager.status().ready).toBe(0)
    open()
    await manager.whenIdle()
    const after = await range(7, 12)
    expect(after.status).toBe(206)
    expect(after.headers.get('etag')).toBe(head.headers.get('etag'))
    expect(await after.text()).toBe(' video')
    const own = (await manager.videoVersions())['clips/a.mov']
    expect(own).toMatch(/^editor-/)
    expect(lookups).toBe(1)
    const ownUrl = `${base}clips/a.mov?v=${own}`
    expect(await (await fetch(ownUrl, { headers: REMOTE })).text()).toBe('compressed video')
    writeFileSync(file, 'changed video')
    expect((await range(0, 6)).status).toBe(204)
    source('clips/a.mov', 'different')
    expect((await fetch(ownUrl, { headers: REMOTE })).status).toBe(204)
  })

  it('借不到、接口失败和文件已删都照常等待，首次就绪能播', async () => {
    source('missing.mov', 'missing')
    source('error.mov', 'error')
    await start(10000, async (file) => {
      if (file.endsWith('error.mov')) throw new Error('offline')
      return file.endsWith('missing.mov') ? path.join(root, 'missing.mp4') : null
    })
    expect(await manager.videoVersions()).toEqual({})
    const waiting = fetch(`${base}clips/a.mov`, { headers: REMOTE })
    open()
    expect(await (await waiting).text()).toBe('compressed video')
  })

  it('本机的请求没压好时先给原文件，标上 pending', async () => {
    await start()
    const res = await fetch(`${base}img/c.png`, { headers: LOCAL })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(res.headers.get(COMPRESSED_HEADER)).toBe('pending')
    expect(await res.text()).toMatch(/^original image/)
  })

  it('从别的机器来、没压好：挂着等，压好了给压缩版，不给原文件', async () => {
    await start()
    const pending = fetch(`${base}img/c.png`, { headers: REMOTE })
    await new Promise((resolve) => setTimeout(resolve, 50))
    open()
    const res = await pending
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/webp')
    expect(res.headers.get(COMPRESSED_HEADER)).toBe('1')
    expect(await res.text()).toBe('compressed image')
  })

  it('等到时限还没好回 503，写明稍后再试', async () => {
    await start(80)
    const res = await fetch(`${base}clips/a.mov`, { headers: REMOTE })
    expect(res.status).toBe(503)
    expect(res.headers.get('retry-after')).toBe(String(RETRY_AFTER_SECONDS))
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.text()).toBe(NOT_READY())
  })

  it('本机：压好以后原来的地址还给原文件、字节和 ETag 都不变，推出去的 ?v= 才给压缩版', async () => {
    await start()
    const before = await fetch(`${base}clips/a.mov`, { headers: { ...LOCAL, range: 'bytes=0-9' } })
    const beforeBody = await before.text()
    open()
    await manager.whenIdle()
    expect(published['clips/a.mov']).toBeGreaterThan(0)
    for (const url of [`${base}clips/a.mov`, `${base}clips/a.mov?v=${published['clips/a.mov'] - 1}`]) {
      const after = await fetch(url, { headers: { ...LOCAL, range: 'bytes=0-9' } })
      expect(after.headers.get('etag')).toBe(before.headers.get('etag'))
      expect(after.headers.get('content-range')).toBe(before.headers.get('content-range'))
      expect(after.headers.get(COMPRESSED_HEADER)).toBe('pending')
      expect(await after.text()).toBe(beforeBody)
    }
    const switched = await fetch(`${base}clips/a.mov?v=${published['clips/a.mov']}`, { headers: LOCAL })
    expect(switched.headers.get(COMPRESSED_HEADER)).toBe('1')
    expect(await switched.text()).toBe('compressed video')
  })

  it('重启后已有的压缩版不带 ?v= 也给', async () => {
    await start()
    open()
    await manager.whenIdle()
    await manager.close()
    await new Promise((resolve) => server.close(resolve))
    await start()
    const res = await fetch(`${base}clips/a.mov`, { headers: LOCAL })
    expect(res.headers.get(COMPRESSED_HEADER)).toBe('1')
    expect(manager.publishedVersions()).toEqual({})
  })

  it('压好后从别的机器来的同一个地址给压缩版，类型按压缩版；?orig 给原文件', async () => {
    await start()
    open()
    await manager.whenIdle()
    const types: Record<string, string> = {
      'clips/a.mov': 'video/mp4',
      'voice/b.wav': 'audio/mp4',
      'img/c.png': 'image/webp',
      'fonts/d.ttf': 'font/woff2',
    }
    for (const [rel, type] of Object.entries(types)) {
      const res = await fetch(`${base}${rel}`, { headers: REMOTE })
      expect(res.headers.get('content-type')).toBe(type)
      expect(res.headers.get(COMPRESSED_HEADER)).toBe('1')
      expect(await res.text()).toMatch(/^compressed /)
      const original = await fetch(`${base}${rel}?orig`, { headers: REMOTE })
      expect(original.headers.get(COMPRESSED_HEADER)).toBeNull()
      expect(await original.text()).toMatch(/^original /)
    }
    const gif = await fetch(`${base}img/e.gif`, { headers: REMOTE })
    expect(gif.headers.get('content-type')).toBe('image/gif')
    expect(gif.headers.get(COMPRESSED_HEADER)).toBeNull()
  })

  it('压缩版也支持 Range，ETag 和原文件不同', async () => {
    await start()
    open()
    await manager.whenIdle()
    const res = await fetch(`${base}clips/a.mov?v=${published['clips/a.mov']}`, {
      headers: { ...LOCAL, range: 'bytes=0-9' },
    })
    expect(res.status).toBe(206)
    expect(res.headers.get('content-range')).toBe('bytes 0-9/16')
    expect(await res.text()).toBe('compressed')
    const original = await fetch(`${base}clips/a.mov?orig`, { method: 'HEAD' })
    expect(original.headers.get('etag')).not.toBe(res.headers.get('etag'))
  })
})
