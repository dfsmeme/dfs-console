import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { type HostVideoPlatform, PLUGIN_DEVICE_HEADER, type StoreMadeRequest, type VideoPlatform } from '@dfs/contracts'
import { ASSET_A, ASSET_B, cleanTempDirs, PNG, PROJECT_ID, tempDir } from '@dfs/plugin-server/testing'
import { afterEach, describe, expect, it } from 'vitest'
import type { VisualAction, VisualState, VisualsResponse } from '../shared/visuals.ts'
import { createApp } from './app.ts'
import { DB_FILE, openDatabase } from './db.ts'
import { StoryboardTools, TOOL } from './mcp.ts'
import { agent, HUB, panelOf, setup } from './testing.ts'
import { MockPlatforms } from './visual-testing.ts'
import { Visuals, type VisualsOptions } from './visuals.ts'

afterEach(cleanTempDirs)

const ORIGIN = 'http://127.0.0.1:9999'
const KEY = 'synthetic-key-0123456789'
const MADE = 'ast_01JBQ7Z8J3X6V2M4N5P6Q7R8SC'
const WAV = Buffer.concat([Buffer.from('RIFF\0\0\0\0WAVEfmt '), Buffer.alloc(64)])
const BROLL = { material: 'night', kind: 'broll', prompt: '城市夜景，镜头缓慢前推', purpose: '第 2 个分镜的空镜' }
const AROLL = { material: 'me', kind: 'aroll', photo: ASSET_A, audio: `asset:${ASSET_B}`, purpose: '开场第一句' }

function started(platform: VideoPlatform | null = 'fal', options: Partial<VisualsOptions> = {}) {
  const s = setup()
  agent(s, [structuredClone(HUB)])
  agent(s, [
    { op: 'update_panel', id: 'hub1', materials: [{ id: 'me', what: '负责人出镜说开场' }] },
    { op: 'update_panel', id: 'hub2', materials: [{ id: 'night', what: '城市夜景', make: 'model' }] },
  ])
  const files = tempDir()
  const photo = path.join(files, 'me.png')
  const audio = path.join(files, 'voice.wav')
  writeFileSync(photo, PNG)
  writeFileSync(audio, WAV)
  s.host.library.addAsset(ASSET_A, '照片.png', photo)
  s.host.library.addAsset(ASSET_B, '录音.wav', audio, 'audio', 4)
  s.host.library.addAsset(MADE, '生成的.mp4', path.join(files, 'x.mp4'), 'other', 5)
  const mock = new MockPlatforms(ORIGIN)
  const settings: HostVideoPlatform = { chosen: platform, platform, key: KEY, testUrl: ORIGIN }
  const stored: StoreMadeRequest[] = []
  const workDir = tempDir()
  const make = () =>
    new Visuals({
      db: s.db,
      projectId: PROJECT_ID,
      service: s.service,
      workDir,
      platform: async (asked) => ({ ...settings, platform: asked ?? settings.chosen }),
      content: async (id) => {
        const found = s.host.library.assets.get(id)
        return found ? { asset: found.brief, localPath: found.localPath } : null
      },
      store: async (request) => {
        stored.push(request)
        const asset = s.host.library.assets.get(MADE)
        if (!asset) throw new Error('missing')
        return { ok: true, asset: asset.brief, duplicate: false }
      },
      fetch: mock.fetch,
      pause: () => 1,
      ...options,
    })
  const visuals = make()
  const app = createApp({ service: s.service, library: s.library, media: s.media, visuals, hosted: true })
  const tools = new StoryboardTools(s.service, { threadId: 't1', turnId: 'u1' }, null, { visuals })
  const call = async (name: string, args: object = {}) => {
    const result = await tools.call(name, args)
    const text = (result.content[0] as { text: string }).text
    return result.isError ? { error: text } : JSON.parse(text)
  }
  const act = async (id: string, action: VisualAction | string, device: string | null = 'dev_1') => {
    const res = await app.request(`/api/visuals/${id}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(device ? { [PLUGIN_DEVICE_HEADER]: device } : {}) },
      body: JSON.stringify({ action }),
    })
    return { status: res.status, body: (await res.json()) as VisualsResponse & { error?: string } }
  }
  const reach = async (id: string, state: VisualState, source = visuals) => {
    await expect.poll(() => source.get(id).state, { timeout: 5000, interval: 2 }).toBe(state)
    return source.get(id)
  }
  const material = (panel: string) => panelOf(s, panel).materials[0]
  return { s, mock, settings, stored, workDir, visuals, make, call, act, reach, material, photo, audio }
}

type Started = ReturnType<typeof started>

async function running(t: Started, ask: object = BROLL) {
  const { id } = await t.call(TOOL.requestVisual, ask)
  await t.act(id, 'approve')
  await t.reach(id, 'running')
  return id as string
}

describe('请求', () => {
  it('没选平台、没填 key 时不建请求，说明去哪里设', async () => {
    const t = started(null)
    expect((await t.call(TOOL.requestVisual, BROLL)).error).toContain('视频平台')
    t.settings.chosen = 'heygen'
    t.settings.key = null
    expect((await t.call(TOOL.requestVisual, BROLL)).error).toContain('heygen')
    expect(t.visuals.recent()).toEqual([])
    expect(t.mock.calls).toEqual([])
  })

  it('只列出要发的内容，确认前什么也不发，key 不出现在页面和助手看到的内容里', async () => {
    const t = started()
    const asked = await t.call(TOOL.requestVisual, AROLL)
    expect(asked).toMatchObject({
      state: 'pending',
      photo: ASSET_A,
      audio: ASSET_B,
      platform: 'fal',
      model: 'fal-ai/kling-video/ai-avatar/v2/standard',
      material: 'me',
      panel: 'hub1',
    })
    const page = await t.act(asked.id, 'nothing')
    expect(page.status).toBe(400)
    expect(t.mock.calls).toEqual([])
    await t.act(asked.id, 'approve')
    await t.reach(asked.id, 'running')
    const shown = JSON.stringify([await t.call(TOOL.getVisuals), (await t.act(asked.id, 'reject')).body])
    expect(shown).not.toContain(KEY)
    expect(JSON.stringify(t.s.db.prepare('SELECT * FROM visual_jobs').all())).not.toContain(KEY)
  })

  it('一样的请求回原来那条，换了内容时前一条作废', async () => {
    const t = started()
    const first = await t.call(TOOL.requestVisual, BROLL)
    expect((await t.call(TOOL.requestVisual, BROLL)).id).toBe(first.id)
    const second = await t.call(TOOL.requestVisual, { ...BROLL, prompt: '换一个机位' })
    expect(second.id).not.toBe(first.id)
    expect(t.visuals.get(first.id).state).toBe('replaced')
    expect((await t.act(first.id, 'approve')).status).toBe(409)
    expect(t.mock.calls).toEqual([])
  })

  it.each([
    ['配图素材不存在', { ...BROLL, material: 'none' }, 'none'],
    ['空镜没有提示词', { ...BROLL, prompt: ' ' }, '提示词'],
    ['时长超出平台范围', { ...BROLL, seconds: 60 }, '3–15'],
    ['空镜带了录音', { ...BROLL, audio: ASSET_B }, 'audio'],
    ['照片是本机路径', { ...AROLL, photo: '/tmp/me.png' }, 'photo'],
    ['录音不是 WAV 或 MP3', { ...AROLL, audio: ASSET_A }, 'cut_voiceover'],
    ['照片不是图片', { ...AROLL, photo: ASSET_B }, 'PNG'],
    ['没写用途', { ...AROLL, purpose: '' }, 'purpose'],
  ])('%s时不建请求', async (_name, ask, message) => {
    const t = started()
    expect((await t.call(TOOL.requestVisual, ask)).error).toContain(message)
    expect(t.visuals.recent()).toEqual([])
  })
})

describe('确认', () => {
  it('没有设备标识的请求确认不了；拒绝后什么也不发，也不能再确认', async () => {
    const t = started()
    const { id } = await t.call(TOOL.requestVisual, AROLL)
    expect((await t.act(id, 'approve', null)).status).toBe(403)
    expect(t.visuals.get(id).state).toBe('pending')
    expect((await t.act(id, 'reject')).body.jobs).toEqual([])
    expect((await t.act(id, 'approve')).status).toBe(409)
    expect(t.visuals.get(id).state).toBe('rejected')
    expect(t.mock.calls).toEqual([])
  })

  it('同时点两次确认只提交一次', async () => {
    const t = started()
    const { id } = await t.call(TOOL.requestVisual, BROLL)
    const answers = await Promise.all([t.act(id, 'approve'), t.act(id, 'approve')])
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409])
    await t.reach(id, 'running')
    expect(t.mock.submissions()).toHaveLength(1)
  })

  it.each<[string, object, (t: Started) => void, string]>([
    ['照片内容变了', AROLL, (t) => writeFileSync(t.photo, Buffer.concat([PNG, Buffer.from([0])])), '照片.png'],
    ['录音读不到了', AROLL, (t) => t.s.host.library.assets.delete(ASSET_B), '录音.wav'],
    ['换了平台', AROLL, (t) => Object.assign(t.settings, { chosen: 'heygen', platform: 'heygen' }), '换了'],
    ['从模拟服务换成真平台', AROLL, (t) => Object.assign(t.settings, { testUrl: null }), '换了'],
    ['分镜删了', BROLL, (t) => agent(t.s, [{ op: 'remove_panel', id: 'hub2' }]), '删掉'],
    [
      '配图素材已经有画面',
      BROLL,
      (t) => agent(t.s, [{ op: 'link_material', id: 'night', ref: { kind: 'asset', assetId: MADE } }]),
      '已经有画面',
    ],
  ])('%s时请求作废，不提交，写明原因', async (_name, ask, change, reason) => {
    const t = started()
    const { id } = await t.call(TOOL.requestVisual, ask)
    change(t)
    const answer = await t.act(id, 'approve')
    expect(answer.status).toBe(200)
    expect(answer.body.jobs).toMatchObject([{ id, state: 'replaced', problem: expect.stringContaining(reason) }])
    expect((await t.act(id, 'approve')).status).toBe(409)
    expect(t.mock.calls).toEqual([])
  })

  it('作废以后重新请求，旧的那条不再列出，旧的确认不顶用', async () => {
    const t = started()
    const first = await t.call(TOOL.requestVisual, AROLL)
    writeFileSync(t.photo, Buffer.concat([PNG, Buffer.from([0])]))
    await t.act(first.id, 'approve')
    const second = await t.call(TOOL.requestVisual, AROLL)
    expect(second.state).toBe('pending')
    expect(t.visuals.shown().map((job) => job.id)).toEqual([second.id])
    expect(t.mock.calls).toEqual([])
  })
})

describe('生成', () => {
  it('fal 真人画面：发的是确认的照片和录音，结果存进素材库、关联回来，记下来处', async () => {
    const t = started()
    const id = await running(t, AROLL)
    const [sent] = t.mock.submissions()
    expect(sent?.path).toBe('/fal-ai/kling-video/ai-avatar/v2/standard')
    expect(sent?.headers).toMatchObject({ authorization: `Key ${KEY}`, 'x-fal-store-io': '0' })
    expect(sent?.body).toEqual({
      image_url: `data:image/png;base64,${PNG.toString('base64')}`,
      audio_url: `data:audio/wav;base64,${WAV.toString('base64')}`,
    })
    await expect.poll(() => t.visuals.get(id).ahead).toBe(2)
    t.mock.latest().state = 'making'
    await expect.poll(() => t.visuals.get(id).progress).toBe('making')
    t.mock.latest().state = 'done'
    expect(await t.reach(id, 'done')).toMatchObject({ assetId: MADE, linked: true, problem: null })
    expect(t.material('hub1')).toMatchObject({ ref: { kind: 'asset', assetId: MADE } })
    const [saved] = t.stored
    expect(saved).toMatchObject({ name: '负责人出镜说开场.mp4', made: { platform: 'fal', kind: 'aroll' } })
    expect(saved?.made.inputs.map((input) => input.role)).toEqual(['photo', 'audio'])
    await t.visuals.idle()
    expect(readdirSync(t.workDir)).toEqual([])
    expect((await t.act(id, 'dismiss')).body.jobs).toEqual([])
  })

  it('fal 空镜按分镜表的画幅，不要声音；带起始图时画幅跟着图', async () => {
    const t = started()
    await running(t, { ...BROLL, seconds: 6 })
    const { width, height } = t.s.service.board
    expect(t.mock.submissions()[0]).toMatchObject({
      path: '/fal-ai/kling-video/v3/standard/text-to-video',
      body: {
        prompt: BROLL.prompt,
        duration: '6',
        generate_audio: false,
        aspect_ratio: width < height ? '9:16' : '16:9',
      },
    })
    const other = started()
    const asset = other.s.host.library.assets.get(ASSET_A)
    if (asset) Object.assign(asset.brief, { width: 600, height: 900 })
    await running(other, { ...BROLL, image: ASSET_A })
    const [sent] = other.mock.submissions()
    expect(sent?.path).toBe('/fal-ai/kling-video/v3/standard/image-to-video')
    expect(sent?.body).not.toHaveProperty('aspect_ratio')
  })

  it('HeyGen 真人画面：先传照片和录音，做完后把传上去的删掉', async () => {
    const t = started('heygen')
    const id = await running(t, AROLL)
    expect(t.mock.calls.filter((call) => call.file).map((call) => call.file?.type)).toEqual(['image/png', 'audio/wav'])
    const [sent] = t.mock.submissions()
    const [photo, audio] = [...t.mock.assets]
    expect(sent).toMatchObject({
      path: '/v3/models/avatars',
      headers: { 'x-api-key': KEY, 'idempotency-key': id },
      body: {
        model: 'heygen-avatar-6',
        reference_images: [{ type: 'asset_id', asset_id: photo }],
        audio: { type: 'asset_id', asset_id: audio },
      },
    })
    t.mock.latest().state = 'done'
    await t.reach(id, 'done')
    await t.visuals.idle()
    expect(t.mock.assets.size).toBe(0)
    expect((await t.act(id, 'approve')).status).toBe(409)
  })

  it('HeyGen 传上去的删不掉时写明', async () => {
    const t = started('heygen')
    t.mock.answer = ({ method }) => (method === 'DELETE' ? new Response('', { status: 500 }) : null)
    const id = await running(t, AROLL)
    t.mock.latest().state = 'done'
    await t.reach(id, 'done')
    await t.visuals.idle()
    expect((await t.act(id, 'nothing')).status).toBe(400)
    expect(t.visuals.get(id).uploads).toHaveLength(2)
  })

  it('期间配图素材有了别的画面时，只存素材库，不覆盖', async () => {
    const t = started()
    const id = await running(t)
    agent(t.s, [{ op: 'link_material', id: 'night', ref: { kind: 'asset', assetId: ASSET_A } }])
    t.mock.latest().state = 'done'
    expect(await t.reach(id, 'done')).toMatchObject({ linked: false, problem: { code: 'kept' } })
    expect(t.material('hub2')).toMatchObject({ ref: { assetId: ASSET_A } })
  })

  it('存不进素材库时留着视频重试，不重新生成', async () => {
    let tries = 0
    const t = started('fal', {
      store: async () => {
        tries += 1
        const asset = t.s.host.library.assets.get(MADE)
        if (tries < 3 || !asset) return { ok: false, reason: 'full', error: '磁盘已满' }
        return { ok: true, asset: asset.brief, duplicate: false }
      },
    })
    const id = await running(t)
    t.mock.latest().state = 'done'
    await t.reach(id, 'done')
    expect(tries).toBe(3)
    expect(t.mock.calls.filter((call) => call.path.startsWith('/video/'))).toHaveLength(1)
    expect(t.mock.submissions()).toHaveLength(1)
  })
})

describe('失败', () => {
  it.each<[string, VideoPlatform, () => Response | Promise<Response>, string, string]>([
    [
      '余额不足',
      'fal',
      () => Response.json({ detail: `User ${KEY} is out of credit` }, { status: 402 }),
      'refused',
      'credit',
    ],
    [
      '参数不对',
      'fal',
      () => Response.json({ detail: [{ msg: 'too short' }] }, { status: 422 }),
      'refused',
      'too short',
    ],
    [
      'key 不对',
      'heygen',
      () => Response.json({ error: { code: 'unauthorized', message: 'bad key' } }, { status: 401 }),
      'refused',
      'bad key',
    ],
    ['服务器错误', 'fal', () => new Response('', { status: 502 }), 'unsure', '502'],
    ['连接断了', 'heygen', () => Promise.reject(new Error('socket hang up')), 'unsure', 'hang up'],
    ['回的不是约定的格式', 'fal', () => Response.json({ hello: 1 }), 'unsure', ''],
  ])('提交时%s：写明原因，不自动重发', async (_name, platform, respond, code, detail) => {
    const t = started(platform)
    t.mock.answer = ({ method }) => (method === 'POST' ? respond() : null)
    const { id } = await t.call(TOOL.requestVisual, BROLL)
    await t.act(id, 'approve')
    const job = await t.reach(id, 'failed')
    expect(job.problem?.code).toBe(code)
    expect(job.problem?.detail).toContain(detail)
    expect(JSON.stringify(job)).not.toContain(KEY)
    await t.visuals.idle()
    expect(t.mock.submissions()).toHaveLength(1)
  })

  it('HeyGen 素材没传全时不提交，已经传的删掉', async () => {
    const t = started('heygen')
    t.mock.answer = ({ file }) => (file?.type === 'audio/wav' ? new Response('', { status: 500 }) : null)
    const { id } = await t.call(TOOL.requestVisual, AROLL)
    await t.act(id, 'approve')
    expect((await t.reach(id, 'failed')).problem?.code).toBe('uploadFailed')
    await t.visuals.idle()
    expect(t.mock.submissions()).toEqual([])
    expect(t.mock.assets.size).toBe(0)
  })

  it.each<VideoPlatform>(['fal', 'heygen'])('%s 审核没过时写平台给的原因，配图素材还空着', async (platform) => {
    const t = started(platform)
    const id = await running(t)
    t.mock.latest().state = 'failed'
    expect((await t.reach(id, 'failed')).problem?.detail).toContain('Input rejected')
    expect(t.material('hub2')?.ref).toBeNull()
    expect(t.stored).toEqual([])
  })

  it('查进度暂时失败时接着查，查不到这次时算失败', async () => {
    const t = started()
    const id = await running(t)
    t.mock.answer = () => new Response('', { status: 503 })
    await expect.poll(() => t.visuals.get(id).problem?.code).toBe('waiting')
    t.mock.answer = null
    await expect.poll(() => t.visuals.get(id).problem).toBeNull()
    t.mock.jobs.length = 0
    expect((await t.reach(id, 'failed')).problem?.code).toBe('gone')
  })
})

describe('取消', () => {
  it('fal 还在排队时平台确认取消', async () => {
    const t = started()
    const id = await running(t)
    expect(await t.call(TOOL.cancelVisual, { id })).toMatchObject({ cancel: 'asked' })
    await t.reach(id, 'cancelled')
    expect(t.stored).toEqual([])
  })

  it('fal 已经在做时只算请求取消，平台确认后才算取消', async () => {
    const t = started()
    const id = await running(t)
    t.mock.latest().state = 'making'
    await t.act(id, 'cancel')
    await expect.poll(() => t.visuals.get(id).cancel).toBe('accepted')
    expect(t.visuals.get(id).state).toBe('running')
    t.mock.latest().state = 'cancelled'
    await t.reach(id, 'cancelled')
  })

  it('请求取消后平台还是做完了，结果不存不关联', async () => {
    const t = started()
    const id = await running(t)
    t.mock.latest().state = 'making'
    await t.act(id, 'cancel')
    await expect.poll(() => t.visuals.get(id).cancel).toBe('accepted')
    t.mock.latest().state = 'done'
    expect((await t.reach(id, 'dropped')).problem?.code).toBe('finishedAnyway')
    await t.visuals.idle()
    expect(t.stored).toEqual([])
    expect(t.mock.calls.some((call) => call.path.startsWith('/video/'))).toBe(false)
    expect(t.material('hub2')?.ref).toBeNull()
  })

  it('取消没送到平台时写明并接着试', async () => {
    const t = started()
    const id = await running(t)
    t.mock.answer = ({ method }) => (method === 'PUT' ? new Response('', { status: 500 }) : null)
    await t.act(id, 'cancel')
    await expect.poll(() => t.visuals.get(id).problem?.code).toBe('cancelWaiting')
    expect(t.visuals.get(id).cancel).toBe('asked')
    t.mock.answer = null
    await t.reach(id, 'cancelled')
  })

  it('HeyGen 不能取消：写明会继续做完，不再等，传上去的素材删掉', async () => {
    const t = started('heygen')
    const id = await running(t, AROLL)
    const before = t.mock.latest().state
    await t.act(id, 'cancel')
    expect((await t.reach(id, 'dropped')).problem?.code).toBe('noCancel')
    await t.visuals.idle()
    expect(t.mock.latest().state).toBe(before)
    expect(t.mock.assets.size).toBe(0)
    expect(t.stored).toEqual([])
  })

  it('传素材时取消，不提交生成', async () => {
    const t = started('heygen')
    let release = () => {}
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    t.mock.answer = async ({ file }) => {
      if (file) await held
      return null as unknown as Response
    }
    const { id } = await t.call(TOOL.requestVisual, AROLL)
    await t.act(id, 'approve')
    await expect.poll(() => t.mock.calls.length).toBe(1)
    await t.act(id, 'cancel')
    release()
    expect((await t.reach(id, 'cancelled')).problem?.code).toBe('nothingSent')
    await t.visuals.idle()
    expect(t.mock.submissions()).toEqual([])
    expect(t.mock.assets.size).toBe(0)
  })

  it('没确认的直接取消，结束的不能再取消', async () => {
    const t = started()
    const { id } = await t.call(TOOL.requestVisual, BROLL)
    expect(await t.call(TOOL.cancelVisual, { id })).toMatchObject({ state: 'cancelled' })
    expect((await t.call(TOOL.cancelVisual, { id })).error).toContain('结束')
    expect((await t.act(id, 'approve')).status).toBe(409)
    expect(t.mock.calls).toEqual([])
  })
})

describe('重启', () => {
  it('在等的接着等，不重复提交，换了平台也用原来的平台查', async () => {
    const t = started()
    const id = await running(t)
    await t.visuals.stop()
    Object.assign(t.settings, { chosen: 'heygen' })
    t.mock.latest().state = 'done'
    const again = t.make()
    again.start()
    await t.reach(id, 'done', again)
    expect(t.mock.submissions()).toHaveLength(1)
    expect(t.material('hub2')).toMatchObject({ ref: { assetId: MADE } })
  })

  it('提交到一半断了：发过的写明不确定，没发的写明没提交，都不重发', async () => {
    const t = started()
    const ids: string[] = []
    for (const sent of [true, false]) {
      const { id } = await t.call(TOOL.requestVisual, BROLL)
      const doc = JSON.stringify({ ...t.visuals.get(id), state: 'submitting', sent })
      t.s.db.prepare("UPDATE visual_jobs SET state = 'submitting', doc = ? WHERE id = ?").run(doc, id)
      const again = t.make()
      expect(again.busy).toBe(true)
      again.start()
      await t.reach(id, 'failed', again)
      ids.push(id)
    }
    expect(ids.map((id) => t.visuals.get(id).problem?.code)).toEqual(['unsure', 'notSent'])
    expect(t.mock.calls).toEqual([])
  })
})

it('已有的库打开时补上这张表，原来的分镜还在，另留一份备份', () => {
  const dir = tempDir()
  const file = `${dir}/${DB_FILE}`
  const old = openDatabase(file)
  agent(setup({ db: old }), [structuredClone(HUB)])
  old.exec('DROP TABLE visual_jobs')
  old.close()
  const db = openDatabase(file)
  expect(setup({ db }).service.board.panels).toHaveLength(2)
  expect(db.prepare('SELECT count(*) AS n FROM visual_jobs').get()).toEqual({ n: 0 })
  db.close()
  expect(readdirSync(`${dir}/.backups`)).toHaveLength(1)
  openDatabase(file).close()
  expect(readdirSync(`${dir}/.backups`)).toHaveLength(1)
  expect(existsSync(file)).toBe(true)
})
