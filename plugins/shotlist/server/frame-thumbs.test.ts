import { ASSET_A, cleanTempDirs, PNG } from '@dfs/plugin-server/testing'
import { afterEach, describe, expect, it } from 'vitest'
import { FRAME_THUMB_STEP, frameThumbWidth } from '../shared/api.ts'
import type { ThumbTimings } from './frame-thumbs.ts'
import type { Setup } from './testing.ts'
import { agent, HUB, setup } from './testing.ts'

afterEach(cleanTempDirs)

async function started() {
  const s = await setup()
  await agent(s, [structuredClone(HUB)])
  return s
}

const get = (s: Setup, url: string, headers: Record<string, string> = {}) =>
  s.app.fetch(new Request(`http://127.0.0.1:4730${url}`, { headers }))

const keyOf = (s: Setup, shot: string) => s.service.frameKeyOf(shot) ?? ''

async function ready(s: Setup, url: string) {
  for (let tries = 0; tries < 50; tries++) {
    const res = await get(s, url)
    if (res.status !== 202) return res
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error('截图一直没好')
}

describe('关键帧小图', () => {
  it('第一次请求排队、回 202 和等多久；截好以后是 WebP，带 ETag、长期缓存', async () => {
    const s = await started()
    const key = keyOf(s, 's1')
    const url = `/api/frames/s1/thumb?k=${key}&w=100`
    const first = await get(s, url)
    expect(first.status).toBe(202)
    expect(Number(first.headers.get('retry-after'))).toBeGreaterThanOrEqual(1)
    const res = await ready(s, url)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/webp')
    expect(res.headers.get('cache-control')).toBe('private, max-age=31536000, immutable')
    expect(Buffer.from(await res.arrayBuffer())).toEqual(PNG)
    const tag = res.headers.get('etag') ?? ''
    expect(tag).toBe(`"${key}-104"`)
    expect((await get(s, url, { 'if-none-match': tag })).status).toBe(304)
    expect(s.snapshots.requests).toHaveLength(1)
    expect(s.snapshots.requests[0]).toMatchObject({ format: 'webp', scale: 104 / 1080 })
  })

  it('同一档宽度共用一张，同一张同时只截一次', async () => {
    const s = await started()
    const key = keyOf(s, 's1')
    await Promise.all([get(s, `/api/frames/s1/thumb?k=${key}&w=97`), get(s, `/api/frames/s1/thumb?k=${key}&w=104`)])
    await ready(s, `/api/frames/s1/thumb?k=${key}&w=100`)
    expect(s.snapshots.requests).toHaveLength(1)
  })

  it('关键帧或它用到的素材变了换一张；拿旧的键来要的不长期缓存', async () => {
    const s = await started()
    const before = keyOf(s, 's1')
    await ready(s, `/api/frames/s1/thumb?k=${before}&w=64`)
    await agent(s, [{ op: 'update_shot', id: 's1', html: '<p>换了</p>' }])
    const after = keyOf(s, 's1')
    expect(after).not.toBe(before)
    expect((await get(s, `/api/frames/s1/thumb?k=${after}&w=64`)).status).toBe(202)
    const stale = await ready(s, `/api/frames/s1/thumb?k=${before}&w=64`)
    expect(stale.headers.get('etag')).toBe(`"${after}-64"`)
    expect(stale.headers.get('cache-control')).toBe('no-cache')
    expect(s.snapshots.requests).toHaveLength(2)
    expect(s.snapshots.requests[1]?.html).toContain('换了')
  })

  it('没有 Chrome、截图失败、没有关键帧时回 204，页面一直用实时画面稿', async () => {
    const s = await started()
    await agent(s, [{ op: 'add_shots', panel: 'hub2', shots: [{ id: 'hub2_s9', lines: [] }] }])
    expect((await get(s, '/api/frames/hub2_s9/thumb?w=64')).status).toBe(204)
    expect((await get(s, '/api/frames/nope/thumb?w=64')).status).toBe(204)
    s.snapshots.available = false
    const none = await get(s, '/api/frames/s1/thumb?w=64')
    expect(none.status).toBe(204)
    s.snapshots.available = true
    s.snapshots.take = async () => {
      throw new Error('坏了')
    }
    const failed = await ready(s, '/api/frames/s1/thumb?w=64')
    expect(failed.status).toBe(204)
  })

  it('宽度按 8 一档往上取，不超过画幅', () => {
    expect(frameThumbWidth(1, 1080)).toBe(FRAME_THUMB_STEP)
    expect(frameThumbWidth(89, 1080)).toBe(96)
    expect(frameThumbWidth(5000, 1080)).toBe(1080)
  })
})

describe('写好关键帧时在后台截', () => {
  const settled = () => new Promise((resolve) => setTimeout(resolve, 40))

  async function drained(s: Setup) {
    await s.service.whenIdle()
    await settled()
    for (let tries = 0; tries < 50 && s.snapshots.requests.length && (await pending(s)); tries++) await settled()
  }

  async function pending(s: Setup) {
    const key = keyOf(s, 's1')
    const res = await get(s, `/api/frames/s1/thumb?k=${key}&w=112`)
    return res.status === 202
  }

  async function watching() {
    const s = await started()
    await s.service.whenIdle()
    s.thumbs.watch()
    await drained(s)
    s.snapshots.requests.length = 0
    return s
  }

  it('开着时只量还没量过块的镜头，各截一张表上格子的；量过的不再截', async () => {
    const s = await started()
    await s.service.whenIdle()
    s.thumbs.watch()
    await drained(s)
    expect(s.snapshots.requests.map((request) => [request.scale * 1080, request.measure])).toEqual([
      [112, true],
      [112, true],
    ])
    expect(s.service.blocksKnown(keyOf(s, 's1'))).toBe(true)
    s.thumbs.close()
    s.thumbs.watch()
    await drained(s)
    expect(s.snapshots.requests).toHaveLength(2)
  })

  it('开着时不截整页；改了一个镜头的关键帧只截这一个，几种看法共用一张，显示时直接有', async () => {
    const s = await watching()
    await settled()
    expect(s.snapshots.requests).toHaveLength(0)
    await agent(s, [{ op: 'update_shot', id: 's1', html: '<p>改了</p>' }])
    await drained(s)
    expect(s.snapshots.requests.map((request) => request.scale * 1080)).toEqual([112])
    expect(s.snapshots.requests.every((request) => request.html.includes('改了'))).toBe(true)
    const key = keyOf(s, 's1')
    expect((await get(s, `/api/frames/s1/thumb?k=${key}&w=112`)).status).toBe(200)
    expect(s.snapshots.requests).toHaveLength(1)
  })

  it('短时间里连着改几次只截最后一版；新画的镜头也截', async () => {
    const s = await watching()
    await agent(s, [{ op: 'update_shot', id: 's1', html: '<p>一</p>' }])
    await agent(s, [{ op: 'update_shot', id: 's1', html: '<p>二</p>' }])
    await agent(s, [{ op: 'add_shots', shots: [{ id: 's9', lines: [], seconds: 1, html: '<p>新的</p>' }] }])
    await drained(s)
    await settled()
    const htmls = s.snapshots.requests.map((request) => request.html)
    expect(htmls.filter((html) => html.includes('二'))).toHaveLength(1)
    expect(htmls.filter((html) => html.includes('新的'))).toHaveLength(1)
    expect(htmls.some((html) => html.includes('<p>一</p>'))).toBe(false)
  })

  it('用到的素材换了重截；只是读到了素材的信息不截', async () => {
    const s = await started()
    s.host.library.addAsset(ASSET_A, '图')
    await agent(s, [{ op: 'update_shot', id: 's1', html: `<img src="asset:${ASSET_A}">` }])
    s.thumbs.watch()
    await drained(s)
    s.snapshots.requests.length = 0
    await s.service.refreshAssets()
    await drained(s)
    expect(s.snapshots.requests).toHaveLength(0)
    const asset = s.host.library.assets.get(ASSET_A)
    if (asset) asset.brief.hash = 'b'.repeat(64)
    await s.service.refreshAssets()
    await drained(s)
    expect(s.snapshots.requests).toHaveLength(1)
  })

  it('本机没有 Chrome 时什么都不做', async () => {
    const s = await started()
    s.snapshots.available = false
    s.thumbs.watch()
    await agent(s, [{ op: 'update_shot', id: 's1', html: '<p>改了</p>' }])
    await drained(s)
    expect(s.snapshots.requests).toHaveLength(0)
  })
})

describe('没截齐的不存，稍后重截', () => {
  const tick = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms))
  const url = (s: Setup, shot = 's1', width = 100) => `/api/frames/${shot}/thumb?k=${keyOf(s, shot)}&w=${width}`
  const late = ['http://frame.invalid/api/media/file?p=a.png']

  async function waiting(timings: ThumbTimings) {
    const s = await setup({ timings })
    await agent(s, [structuredClone(HUB)])
    return s
  }

  it('素材没加载完时回 202、不长期缓存，恢复后自己换成图；截好以后只有这一张', async () => {
    const s = await waiting({ retryMs: [20, 20, 20, 20, 20] })
    s.snapshots.late = late
    expect((await get(s, url(s))).status).toBe(202)
    await tick(30)
    const still = await get(s, url(s))
    expect([still.status, still.headers.get('cache-control')]).toEqual([202, 'no-store'])
    expect(s.service.blocksKnown(keyOf(s, 's1'))).toBe(false)
    s.snapshots.late = []
    expect((await ready(s, url(s))).status).toBe(200)
    expect(s.snapshots.requests).toHaveLength(1)
    await get(s, url(s))
    await tick(60)
    expect(s.snapshots.requests).toHaveLength(1)
    expect(s.service.blocksKnown(keyOf(s, 's1'))).toBe(true)
  })

  it('同一个关键帧有一种宽度截成了，等着重截的别的宽度马上跟上', async () => {
    const s = await waiting({ retryMs: [40, 60_000] })
    s.snapshots.late = late
    await get(s, url(s, 's1', 100))
    await tick(60)
    await get(s, url(s, 's1', 400))
    await tick()
    s.snapshots.late = []
    expect((await ready(s, url(s, 's1', 400))).status).toBe(200)
    expect((await ready(s, url(s, 's1', 100))).status).toBe(200)
  })

  it('到了重截的时间还在排队时，按前面排着几张估多久再来', async () => {
    const s = await waiting({ retryMs: [5, 60_000] })
    s.snapshots.late = late
    await get(s, url(s, 's1'))
    s.snapshots.late = []
    s.snapshots.gather = () => new Promise(() => {})
    for (let width = 200; width < 280; width += 8) await get(s, url(s, 's2', width))
    await tick(30)
    expect(Number((await get(s, url(s, 's1'))).headers.get('retry-after'))).toBeGreaterThan(2)
  })

  it('次数用完回 204、不再试；歇够了有人来看才再给一轮', async () => {
    const s = await waiting({ retryMs: [1, 1], restMs: 80 })
    s.snapshots.late = late
    expect((await ready(s, url(s))).status).toBe(204)
    expect(s.snapshots.asked).toBe(3)
    expect((await get(s, url(s))).status).toBe(204)
    await tick(100)
    expect(s.snapshots.asked).toBe(3)
    s.snapshots.late = []
    expect((await ready(s, url(s))).status).toBe(200)
  })

  it('截图本身失败也按次数重试', async () => {
    const s = await waiting({ retryMs: [1] })
    const take = s.snapshots.take.bind(s.snapshots)
    let failures = 1
    s.snapshots.take = async (request) => {
      if (failures-- > 0) throw new Error('超时')
      return take(request)
    }
    expect((await ready(s, url(s))).status).toBe(200)
  })

  it('真缺素材的截一次就够：不存、回 204，块的位置先用着；补回来以后再看就有图', async () => {
    const s = await waiting({ retryMs: [1, 1, 1], recheckMs: 60 })
    s.snapshots.absent = late
    expect((await ready(s, url(s))).status).toBe(204)
    expect(s.snapshots.requests).toHaveLength(1)
    expect(s.service.blocksKnown(keyOf(s, 's1'))).toBe(true)
    for (let times = 0; times < 3; times++) {
      await tick(80)
      expect((await ready(s, url(s))).status).toBe(204)
    }
    expect(s.snapshots.asked).toBe(4)
    expect(s.snapshots.requests).toHaveLength(1)
    s.snapshots.absent = []
    await tick(80)
    expect((await ready(s, url(s))).status).toBe(200)
    expect(s.snapshots.requests).toHaveLength(2)
  })

  it('几个镜头在等素材时别的照常出图', async () => {
    const s = await waiting({ turnMs: 5 })
    let release = () => {}
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    s.snapshots.gather = (request) => (request.html.includes('中枢') ? held : Promise.resolve())
    await get(s, url(s, 's1'))
    expect((await ready(s, url(s, 's2'))).status).toBe(200)
    expect((await get(s, url(s, 's1'))).status).toBe(202)
    release()
    expect((await ready(s, url(s, 's1'))).status).toBe(200)
  })

  it('重启以后用存下的，不再截', async () => {
    const first = await started()
    await ready(first, url(first))
    const again = await setup({ db: first.db, dir: first.dir, cacheDir: first.cacheDir })
    expect((await get(again, url(again))).status).toBe(200)
    expect(again.snapshots.requests).toHaveLength(0)
  })
})
