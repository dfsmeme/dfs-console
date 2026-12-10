import { afterEach, describe, expect, it } from 'vitest'
import { FRAME_THUMB_STEP, frameThumbWidth } from '../shared/api.ts'
import { ASSET_A, agent, cleanTempDirs, HUB, PNG, setup } from './testing.ts'

afterEach(cleanTempDirs)

function started() {
  const s = setup()
  agent(s, [structuredClone(HUB)])
  return s
}

const get = (s: ReturnType<typeof setup>, url: string, headers: Record<string, string> = {}) =>
  s.app.fetch(new Request(`http://127.0.0.1:4730${url}`, { headers }))

const keyOf = (s: ReturnType<typeof setup>, shot: string) => s.service.frameKeyOf(shot) ?? ''

async function ready(s: ReturnType<typeof setup>, url: string) {
  for (let tries = 0; tries < 50; tries++) {
    const res = await get(s, url)
    if (res.status !== 202) return res
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error('截图一直没好')
}

describe('关键帧小图', () => {
  it('第一次请求排队、回 202 和等多久；截好以后是 WebP，带 ETag、长期缓存', async () => {
    const s = started()
    const key = keyOf(s, 'hub1_s1')
    const url = `/api/frames/hub1_s1/thumb?k=${key}&w=100`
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
    const s = started()
    const key = keyOf(s, 'hub1_s1')
    await Promise.all([
      get(s, `/api/frames/hub1_s1/thumb?k=${key}&w=97`),
      get(s, `/api/frames/hub1_s1/thumb?k=${key}&w=104`),
    ])
    await ready(s, `/api/frames/hub1_s1/thumb?k=${key}&w=100`)
    expect(s.snapshots.requests).toHaveLength(1)
  })

  it('关键帧或它用到的素材变了换一张；拿旧的键来要的不长期缓存', async () => {
    const s = started()
    const before = keyOf(s, 'hub1_s1')
    await ready(s, `/api/frames/hub1_s1/thumb?k=${before}&w=64`)
    agent(s, [{ op: 'update_shot', id: 'hub1_s1', html: '<p>换了</p>' }])
    const after = keyOf(s, 'hub1_s1')
    expect(after).not.toBe(before)
    expect((await get(s, `/api/frames/hub1_s1/thumb?k=${after}&w=64`)).status).toBe(202)
    const stale = await ready(s, `/api/frames/hub1_s1/thumb?k=${before}&w=64`)
    expect(stale.headers.get('etag')).toBe(`"${after}-64"`)
    expect(stale.headers.get('cache-control')).toBe('no-cache')
    expect(s.snapshots.requests).toHaveLength(2)
    expect(s.snapshots.requests[1]?.html).toContain('换了')
  })

  it('没有 Chrome、截图失败、没有关键帧时回 204，页面一直用实时画面稿', async () => {
    const s = started()
    agent(s, [{ op: 'add_shots', panel: 'hub2', shots: [{ id: 'hub2_s9', lines: [] }] }])
    expect((await get(s, '/api/frames/hub2_s9/thumb?w=64')).status).toBe(204)
    expect((await get(s, '/api/frames/nope/thumb?w=64')).status).toBe(204)
    s.snapshots.available = false
    const none = await get(s, '/api/frames/hub1_s1/thumb?w=64')
    expect(none.status).toBe(204)
    s.snapshots.available = true
    s.snapshots.take = async () => {
      throw new Error('坏了')
    }
    const failed = await ready(s, '/api/frames/hub1_s1/thumb?w=64')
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

  async function drained(s: ReturnType<typeof setup>) {
    await s.service.whenIdle()
    await settled()
    for (let tries = 0; tries < 50 && s.snapshots.requests.length && (await pending(s)); tries++) await settled()
  }

  async function pending(s: ReturnType<typeof setup>) {
    const key = keyOf(s, 'hub1_s1')
    const res = await get(s, `/api/frames/hub1_s1/thumb?k=${key}&w=112`)
    return res.status === 202
  }

  async function watching() {
    const s = started()
    await s.service.whenIdle()
    s.thumbs.watch()
    return s
  }

  it('开着时不截整页；改了一个镜头的关键帧只截这一个，表上、侧栏几种格子各一张，显示时直接有', async () => {
    const s = await watching()
    await settled()
    expect(s.snapshots.requests).toHaveLength(0)
    agent(s, [{ op: 'update_shot', id: 'hub1_s1', html: '<p>改了</p>' }])
    await drained(s)
    expect(s.snapshots.requests.map((request) => request.scale * 1080)).toEqual([112, 40, 88])
    expect(s.snapshots.requests.every((request) => request.html.includes('改了'))).toBe(true)
    const key = keyOf(s, 'hub1_s1')
    for (const width of [40, 88, 112])
      expect((await get(s, `/api/frames/hub1_s1/thumb?k=${key}&w=${width}`)).status).toBe(200)
    expect(s.snapshots.requests).toHaveLength(3)
  })

  it('短时间里连着改几次只截最后一版；新画的镜头也截', async () => {
    const s = await watching()
    agent(s, [{ op: 'update_shot', id: 'hub1_s1', html: '<p>一</p>' }])
    agent(s, [{ op: 'update_shot', id: 'hub1_s1', html: '<p>二</p>' }])
    agent(s, [{ op: 'add_shots', panel: 'hub2', shots: [{ id: 'hub2_s9', lines: [], html: '<p>新的</p>' }] }])
    await drained(s)
    await settled()
    const htmls = s.snapshots.requests.map((request) => request.html)
    expect(htmls.filter((html) => html.includes('二'))).toHaveLength(3)
    expect(htmls.filter((html) => html.includes('新的'))).toHaveLength(3)
    expect(htmls.some((html) => html.includes('<p>一</p>'))).toBe(false)
  })

  it('用到的素材换了重截；只是读到了素材的信息不截', async () => {
    const s = started()
    s.host.addAsset(ASSET_A, '图')
    agent(s, [{ op: 'update_shot', id: 'hub1_s1', html: `<img src="asset:${ASSET_A}">` }])
    s.thumbs.watch()
    await drained(s)
    expect(s.snapshots.requests).toHaveLength(0)
    const asset = s.host.assets.get(ASSET_A)
    if (asset) asset.brief.hash = 'b'.repeat(64)
    await s.service.refreshAssets()
    await drained(s)
    expect(s.snapshots.requests).toHaveLength(3)
  })

  it('本机没有 Chrome 时什么都不做', async () => {
    const s = started()
    s.snapshots.available = false
    s.thumbs.watch()
    agent(s, [{ op: 'update_shot', id: 'hub1_s1', html: '<p>改了</p>' }])
    await drained(s)
    expect(s.snapshots.requests).toHaveLength(0)
  })
})
