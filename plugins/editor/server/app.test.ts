import { describe, expect, it } from 'vitest'
import type { ProjectResponse } from '../shared/api.ts'
import { createApp, type MediaApi, MISSING_HEADER, NO_STILLS, type StillApi } from './app.ts'

const problem: ProjectResponse = {
  ok: false,
  problem: { code: 'missing-dir', repoDir: '/nope', message: '目录不存在：/nope' },
}

function app(project: ProjectResponse = problem, media: MediaApi | null = null) {
  return createApp({
    project: () => project,
    installer: () => null,
    media: () => media,
  })
}

const calls: string[] = []
const media: MediaApi = {
  waveform: async (path, root) => {
    calls.push(`waveform ${root === 'repo' ? 'repo:' : ''}${path}`)
    if (path === 'missing.wav') return { ok: false, status: 404, error: 'not found' }
    if (path === '../x') return { ok: false, status: 400, error: 'bad path' }
    return { ok: true, body: Buffer.from([0, 0, 0, 63]), etag: '"w1"' }
  },
  thumbnails: async (path, query) => {
    calls.push(`thumbnails ${path} ${query.from} ${query.to} ${query.count}`)
    return { ok: true, body: Buffer.from('jpg'), etag: '"t1"' }
  },
  info: async (path, root) => {
    calls.push(`info ${root === 'repo' ? 'repo:' : ''}${path}`)
    if (path === 'missing.mp4') return { ok: false, status: 404, error: 'not found' }
    return {
      ok: true,
      info: {
        path,
        size: 1024,
        duration: 3.5,
        width: 1920,
        height: 1080,
        fps: 30,
        videoCodec: 'h264',
        audioCodec: null,
        hasVideo: true,
        hasAudio: false,
        compressed: 'ready',
      },
    }
  },
}

function get(path: string, headers: Record<string, string> = {}) {
  return app(problem, media).fetch(new Request(`http://localhost${path}`, { headers }))
}

describe('接口', () => {
  it('GET /api/health 返回服务名', async () => {
    const res = await app().fetch(new Request('http://localhost/api/health'))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, name: 'editor' })
  })

  it('GET /api/project 说明打不开的原因', async () => {
    const res = await app().fetch(new Request('http://localhost/api/project'))
    expect(await res.json()).toEqual(problem)
  })

  it('项目打不开时不能安装依赖', async () => {
    const res = await app().fetch(new Request('http://localhost/api/install', { method: 'POST' }))
    expect(res.status).toBe(404)
  })

  it('事件流不再走 HTTP：普通 GET 是 404', async () => {
    expect((await app().fetch(new Request('http://localhost/api/events'))).status).toBe(404)
  })

  it('项目打不开时没有波形和缩略图', async () => {
    expect((await app().fetch(new Request('http://localhost/api/waveform?path=a.wav'))).status).toBe(404)
  })

  it('GET /api/waveform 发二进制峰值，带 ETag，没变时 304', async () => {
    const res = await get('/api/waveform?path=intro%2Fvoice%2Fvoice.wav')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/octet-stream')
    expect(res.headers.get('x-peaks-per-second')).toBe('100')
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([0, 0, 0, 63]))
    expect(calls).toContain('waveform intro/voice/voice.wav')
    expect((await get('/api/waveform?path=a.wav', { 'if-none-match': '"w1"' })).status).toBe(304)
  })

  it('文件不在时回 204，不让页面报错；路径不对回 400', async () => {
    const missing = await get('/api/waveform?path=missing.wav')
    expect(missing.status).toBe(204)
    expect(missing.headers.get('x-editor-missing')).toBe('1')
    expect((await get('/api/waveform?path=../x')).status).toBe(400)
    expect((await get('/api/waveform')).status).toBe(400)
  })

  it('GET /api/thumbnails 发 JPEG，参数不对回 400', async () => {
    const res = await get('/api/thumbnails?path=clips%2Fm01.mp4&from=0&to=11.2&count=16')
    expect(res.headers.get('content-type')).toBe('image/jpeg')
    expect(calls).toContain('thumbnails clips/m01.mp4 0 11.2 16')
    expect((await get('/api/thumbnails?path=a.mp4&from=0&to=1&count=99')).status).toBe(400)
    expect((await get('/api/thumbnails?from=0&to=1&count=2')).status).toBe(400)
  })

  it('GET /api/media-info 回文件的信息，文件不在时 204（不让页面记控制台错误）', async () => {
    const res = await get('/api/media-info?path=clips%2Fm01.mp4')
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ path: 'clips/m01.mp4', width: 1920, compressed: 'ready' })
    expect(calls).toContain('info clips/m01.mp4')
    const missing = await get('/api/media-info?path=missing.mp4')
    expect(missing.status).toBe(204)
    expect(missing.headers.get(MISSING_HEADER)).toBe('1')
    expect(missing.headers.get('cache-control')).toBe('no-store')
    expect((await get('/api/media-info')).status).toBe(400)
  })

  it('GET /api/media-info、/api/waveform 用 repo 读工程里 public 以外的文件（相对工程根）', async () => {
    expect((await get('/api/media-info?repo=references%2Frec%2Fr01.mov')).status).toBe(200)
    expect(calls).toContain('info repo:references/rec/r01.mov')
    expect((await get('/api/waveform?repo=references%2Frec%2Fr01.mov')).status).toBe(200)
    expect(calls).toContain('waveform repo:references/rec/r01.mov')
  })
})

describe('选中时的截图', () => {
  const requests: string[] = []
  let warmed = 0
  const stills: StillApi = {
    still: async (id, frame) => {
      requests.push(`${id} ${frame}`)
      if (id === 'Broken') return { ok: false, error: '代码打包失败' }
      return { ok: true, jpeg: new Uint8Array([0xff, 0xd8, 0xff]), width: 960, height: 540 }
    },
    warm: () => {
      warmed++
    },
  }
  const withStills = (enabled = true) =>
    createApp({
      project: () => problem,
      installer: () => null,
      stills: () => (enabled ? stills : null),
    })

  it('GET /api/still 回这一帧的 JPEG 和尺寸，不缓存', async () => {
    const res = await withStills().fetch(new Request('http://localhost/api/still?composition=Main&frame=12'))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/jpeg')
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(res.headers.get('x-frame-width')).toBe('960')
    expect(res.headers.get('x-frame-height')).toBe('540')
    expect([...new Uint8Array(await res.arrayBuffer())]).toEqual([0xff, 0xd8, 0xff])
    expect(requests).toEqual(['Main 12'])
  })

  it('截不出来时回 200 加 ok: false 和原因；参数不对回 400；单独运行时写明', async () => {
    const failed = await withStills().fetch(new Request('http://localhost/api/still?composition=Broken&frame=0'))
    expect(failed.status).toBe(200)
    expect(await failed.json()).toEqual({ ok: false, error: '代码打包失败' })
    for (const query of ['composition=Main', 'frame=1', 'composition=Main&frame=-1', 'composition=Main&frame=1.5']) {
      expect((await withStills().fetch(new Request(`http://localhost/api/still?${query}`))).status).toBe(400)
    }
    const standalone = await withStills(false).fetch(new Request('http://localhost/api/still?composition=Main&frame=0'))
    expect(standalone.status).toBe(200)
    expect(await standalone.json()).toEqual({ ok: false, error: NO_STILLS() })
  })

  it('POST /api/still/warm 让截帧进程先打包；单独运行时什么也不做', async () => {
    const res = await withStills().fetch(new Request('http://localhost/api/still/warm', { method: 'POST' }))
    expect(res.status).toBe(202)
    expect(warmed).toBe(1)
    const standalone = await withStills(false).fetch(new Request('http://localhost/api/still/warm', { method: 'POST' }))
    expect(standalone.status).toBe(202)
    expect(warmed).toBe(1)
  })
})
