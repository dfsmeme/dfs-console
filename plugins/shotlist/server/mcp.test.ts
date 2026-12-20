import { ASSET_A, cleanTempDirs } from '@dfs/plugin-server/testing'
import { afterEach, describe, expect, it } from 'vitest'
import { createMcpHandler, ShotListTools, TOOL, toolsFor } from './mcp.ts'
import { agent, EFFECT_A, HUB, owner, setup } from './testing.ts'

afterEach(cleanTempDirs)

const TURN = { threadId: 't1', turnId: 'u1' }

async function started(empty = false) {
  const s = await setup()
  if (!empty) await agent(s, [structuredClone(HUB)])
  const tools = new ShotListTools(s.service, TURN)
  const raw = (name: string, args: object = {}) => tools.call(name, args)
  const call = async (name: string, args: object = {}) => {
    const result = await raw(name, args)
    const text = (result.content[0] as { text: string }).text
    if (result.isError) throw new Error(text)
    return JSON.parse(text)
  }
  return { s, raw, call }
}

describe('镜头表给助手的工具', () => {
  it('读、加、改、挪、删镜头和动效，看关键帧，历史和退回', async () => {
    expect(toolsFor().map((tool) => tool.name)).toEqual(Object.values(TOOL))
    const { s } = await started()
    const res = await createMcpHandler(s.service)(
      new Request('http://x/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
      }),
    )
    const body = (await res.json()) as { result: { tools: { name: string }[] } }
    expect(body.result.tools.map((tool) => tool.name)).toContain('get_shot_list')
  })

  it('读镜头表：口播句带在第几条，镜头、动效、没盖住的接缝', async () => {
    const { call } = await started()
    const list = await call(TOOL.getShotList)
    expect(list.size).toEqual({ width: 1080, height: 1920 })
    expect(list.panels.map((panel: { number: number }) => panel.number)).toEqual([1, 2])
    expect(list.script).toEqual([
      { id: 'l1', text: '这个对话框已经变成了一个神经中枢', panel: 1 },
      { id: 'l2', text: '一边连接飞书云文档', panel: 2 },
      { id: 'l3', text: '多维表格', panel: 2 },
    ])
    expect(list.shots[1]).toMatchObject({
      id: 's2',
      number: 2,
      lines: ['l2', 'l3'],
      panels: '第 2 条分镜',
      hasKeyframe: true,
    })
    expect(list.openSeams).toEqual([{ after: 's1', before: 's2', where: '第 1 和第 2 个镜头之间' }])
    expect(list.openSeamsNote).toContain('shotlist-design')
    expect(list.link).toContain('shotlist')
  })

  it('加镜头能跨分镜，返回里列着没盖住的接缝、没落进镜头的句，画了关键帧提醒自查', async () => {
    const { call } = await started(true)
    const result = await call(TOOL.addShots, {
      shots: [
        { id: 'a', lines: ['l1', 'l2'], html: '<p>一</p>' },
        { id: 'b', lines: [], seconds: 1.5 },
      ],
    })
    expect(result.shots.map((shot: { id: string; panels: string }) => [shot.id, shot.panels])).toEqual([
      ['a', '第 1、2 条分镜'],
      ['b', '第 2 条分镜'],
    ])
    expect(result.uncoveredLines).toEqual(['l3'])
    expect(result.openSeams).toHaveLength(1)
    expect(result.next).toContain('look_at_keyframes')
  })

  it('看关键帧时没加载完的那张写明是哪个素材，齐的不写', async () => {
    const { s, raw } = await started()
    s.host.library.addAsset(ASSET_A, '录屏封面')
    await s.service.refreshAssets()
    await agent(s, [{ op: 'update_shot', id: 's1', html: `<img src="asset:${ASSET_A}">` }])
    await s.service.refreshAssets()
    const look = async () => {
      const { content } = await raw(TOOL.look, { ids: ['s1', 's2'] })
      return content.flatMap((item) => (item.type === 'text' ? [item.text] : []))
    }
    expect((await look()).join('\n')).not.toContain('没加载完')
    s.snapshots.gather = async (request) => {
      s.snapshots.late = request.media.filter((url) => url.includes(ASSET_A))
    }
    const texts = await look()
    expect(texts[0]).toContain('这张没加载完（录屏封面）')
    expect(texts[1]).not.toContain('没加载完')
  })

  it('加动效盖住接缝；挪动效报错；删掉动效以后接缝又露出来', async () => {
    const { call, raw } = await started()
    const added = await call(TOOL.addMotions, { motions: [{ from: 's1', to: 's2', text: '卡片放大铺满' }] })
    expect(added.motions).toEqual([{ id: 'm1', version: added.version, shots: '第 1–2 个镜头' }])
    expect(added.openSeams).toBeUndefined()
    const moved = await raw(TOOL.arrange, { action: 'move', id: 'm1', after: null })
    expect(moved.isError).toBe(true)
    const removed = await call(TOOL.arrange, { action: 'remove', id: 'm1' })
    expect(removed.openSeams).toHaveLength(1)
  })

  it('挂了参照效果的动效写着先读效果；效果库里删了的写明', async () => {
    const { s, call } = await started()
    s.host.addEffect(EFFECT_A, '卡片故事')
    const { version } = await call(TOOL.addMotions, { motions: [{ id: 'm1', from: 's1', to: 's2', text: '铺开' }] })
    await call(TOOL.updateMotion, { motion: 'm1', version, effect: EFFECT_A })
    const list = await call(TOOL.getShotList)
    expect(list.motions[0].effect).toMatchObject({ id: EFFECT_A, name: '卡片故事' })
    expect(list.motions[0].effect.note).toContain('get_effect')
    s.host.effects.clear()
    expect((await call(TOOL.getShotList)).motions[0].effect.note).toContain('删了')
  })

  it('读镜头带关键帧全文、盖住它的动效和整份的配图素材；按分镜 ID 读落在这条里的镜头', async () => {
    const { call } = await started()
    await call(TOOL.addMotions, { motions: [{ id: 'm1', from: 's1', to: 's2', text: '铺开' }] })
    const read = await call(TOOL.getShots, { ids: ['hub2'] })
    expect(read.shots.map((shot: { id: string }) => shot.id)).toEqual(['s2'])
    expect(read.shots[0]).toMatchObject({ html: '<p>数据</p>', voiceover: '一边连接飞书云文档多维表格' })
    expect(read.shots[0].motions.map((motion: { id: string }) => motion.id)).toEqual(['m1'])
    expect(read.materials).toEqual([{ id: 'shot1', what: '飞书截图', panel: 1, notYet: true }])
  })

  it('看关键帧按镜头的编号写，没有关键帧的写明', async () => {
    const { s, raw } = await started()
    await agent(s, [{ op: 'add_shots', shots: [{ id: 's3', lines: [], seconds: 2 }] }])
    const result = await raw(TOOL.look, { ids: ['s1', 's3'] })
    const texts = result.content.filter((item) => item.type === 'text').map((item) => (item as { text: string }).text)
    expect(texts[0]).toBe('第 1 个镜头（s1），对着：这个对话框已经变成了一个神经中枢')
    expect(texts[1]).toBe('第 3 个镜头（s3），对着：没有口播，2 秒：还没有关键帧')
    expect(result.content.filter((item) => item.type === 'image')).toHaveLength(1)
    expect(result._meta).toBeDefined()
  })

  it('改的时候 version 对不上就不写；负责人改过的历史写明你改过的哪一版以后改了什么', async () => {
    const { s, call, raw } = await started()
    const stale = await raw(TOOL.updateShot, { shot: 's1', version: 999, html: '<p>新</p>' })
    expect(stale.isError).toBe(true)
    await owner(s, [{ op: 'update_shot', id: 's1', lines: ['l1'], html: '<p>负责人改的</p>' }])
    const history = await call(TOOL.history, { id: 's1' })
    expect(history.versions.map((version: { by: string }) => version.by)).toEqual(['你', '负责人'])
    expect(history.sinceYours.changes[0]).toContain('关键帧')
  })

  it('一次删掉一组镜头和动效，整组成功或整组不写，算一次写入；撤销这一轮全回来', async () => {
    const { s, call, raw } = await started()
    await agent(s, [{ op: 'add_motions', motions: [{ id: 'm1', from: 's1', to: 's2', text: '接' }] }])
    const bad = await raw(TOOL.arrange, { action: 'remove', ids: ['s1', 'nope'] })
    expect(bad.isError).toBe(true)
    expect(s.service.list.shots).toHaveLength(2)
    const done = await call(TOOL.arrange, { action: 'remove', ids: ['s1', 'm1', 's2'] })
    expect(done.ok).toBe(true)
    expect(s.service.list).toMatchObject({ shots: [], motions: [] })
    const fresh = await call(TOOL.addShots, { shots: [{ lines: ['l1'] }] })
    expect(fresh.shots[0].id).toBe('s3')
    const reused = await raw(TOOL.addShots, { shots: [{ id: 's1', lines: ['l2'] }] })
    expect((reused.content[0] as { text: string }).text).toContain('ID s1 用过，换一个或不写')
    const motion = await call(TOOL.addMotions, { motions: [{ from: 's3', to: 's3', text: '新的' }] })
    expect(motion.motions[0].id).toBe('m2')
    expect(s.service.storedVersions('m2')).toHaveLength(1)
    const undone = s.service.turnUndo({ ...TURN, action: 'apply', confirmed: true })
    expect(undone.undone).toBe(true)
    expect(s.service.list.shots.map((shot) => shot.id)).toEqual(['s1', 's2'])
    expect(s.service.list.motions.map((item) => item.id)).toEqual(['m1'])
    expect(s.service.storedVersions('s1').length).toBeGreaterThan(0)
  })

  it('读镜头表写每处接缝接上了哪几个名字、断开的另列；挂三个镜头以上的写一路留着的块；没写秒数的列出来', async () => {
    const { s, call } = await started()
    await agent(s, [
      { op: 'update_shot', id: 's1', html: '<div data-name="底卡"></div><div data-name="图"></div>' },
      { op: 'update_shot', id: 's2', html: '<div data-name="底卡"></div>' },
      {
        op: 'add_shots',
        shots: [
          { id: 's3', lines: [], html: '<div data-name="别的"></div>' },
          { id: 's4', lines: [], seconds: 2 },
        ],
      },
      {
        op: 'add_motions',
        motions: [
          { id: 'm1', from: 's1', to: 's4', text: '底卡一路留着' },
          { id: 'm3', from: 's2', to: 's3', text: '硬切' },
        ],
      },
    ])
    const unmeasured = await call(TOOL.getShotList)
    expect(unmeasured.seams[0].relay).toContain('还没量')
    expect(unmeasured.unmeasuredNote).toBeDefined()
    for (const id of ['s1', 's2', 's3']) await s.service.snapshot(id)
    const list = await call(TOOL.getShotList)
    expect(list.seams.map((seam: { relay: string }) => seam.relay)).toEqual([
      '接上了：底卡',
      '断开：有接缝动效，前后关键帧里没有同名的块',
      '有一边没画关键帧',
    ])
    expect(list.unrelayedSeams).toEqual([{ where: '第 2 和第 3 个镜头之间', motions: ['m3'] }])
    expect(list.unrelayedNote).toContain('shotlist-design')
    expect(list.noSecondsShots).toEqual(['s3'])
    const long = await call(TOOL.addMotions, { motions: [{ id: 'm2', from: 's1', to: 's3', text: '三个' }] })
    expect(long.ok).toBe(true)
    const again = await call(TOOL.getShotList)
    expect(again.motions.find((item: { id: string }) => item.id === 'm2')).toMatchObject({
      keptThrough: '没有一路留着的块',
      breaksAt: '第 2 和第 3 个镜头之间',
    })
  })

  it('看关键帧时写看的几个镜头之间接没接上', async () => {
    const { s, raw } = await started()
    await agent(s, [
      { op: 'update_shot', id: 's1', html: '<div data-name="卡"></div>' },
      { op: 'update_shot', id: 's2', html: '<div data-name="卡"></div>' },
    ])
    const result = await raw(TOOL.look, { ids: ['s1', 's2'] })
    const texts = result.content.filter((item) => item.type === 'text').map((item) => (item as { text: string }).text)
    expect(texts).toContain('接力：\n第 1 和第 2 个镜头之间：接上了：卡')
  })
})

it('成组重分句子，冲突时全不写，按条读取只给片段，一轮撤回全部引用', async () => {
  const { s, call, raw } = await started(true)
  await agent(s, [
    { op: 'add_shots', shots: [{ id: 'a', lines: ['l1', 'l2'] }, { id: 'b' }, { id: 'c', lines: ['l3'] }] },
  ])
  const before = s.service.list.shots
  const params = {
    shot: 'a',
    version: before[0]?.version,
    lines: ['l1'],
    also: [
      { shot: 'b', version: before[1]?.version, lines: ['l1', 'l2'], startText: '神经中枢' },
      { shot: 'c', version: before[2]?.version, lines: ['l2', 'l3'], startText: '飞书' },
    ],
  }
  const stale = structuredClone(params)
  if (stale.also[1]) stale.also[1].version = 999
  expect((await raw(TOOL.updateShot, stale)).isError).toBe(true)
  expect(s.service.list.shots).toEqual(before)
  await call(TOOL.updateShot, params)
  const list = await call(TOOL.getShotList)
  expect(list.noSecondsShots).toBeUndefined()
  expect(list.uncoveredLines).toBeUndefined()
  expect((await call(TOOL.getShots, { ids: ['hub1'] })).shots).toMatchObject([
    { id: 'a', voiceover: '这个对话框已经变成了一个', estimated: true },
    { id: 'b', startText: '神经中枢', voiceover: '神经中枢一边连接', panels: '第 1、2 条分镜' },
  ])
  expect(s.service.brief().shots[2]?.voiceover).toBe('飞书云文档\n多维表格')
  expect(s.service.turnUndo({ ...TURN, action: 'apply', confirmed: false }).undone).toBe(true)
  expect(s.service.list.shots.map(({ lines, startText }) => [lines, startText])).toEqual(
    before.map(({ lines }) => [lines, undefined]),
  )
})

it('拒绝重复、逆序、隔镜接用及重字起点，允许清除指定归属', async () => {
  const { s, raw, call } = await started(true)
  for (const lines of [
    ['l1', 'l1'],
    ['l2', 'l1'],
  ])
    expect((await raw(TOOL.addShots, { shots: [{ lines }] })).isError).toBe(true)
  const bad = await raw(TOOL.addShots, { shots: [{ lines: ['l1'] }, { lines: ['l1'], startText: '个' }] })
  expect(bad.content[0]).toMatchObject({ text: expect.stringContaining('多写几个字') })
  expect(
    (await raw(TOOL.addShots, { shots: [{ lines: ['l1'] }, {}, { lines: ['l1'], startText: '神经' }] })).isError,
  ).toBe(true)
  await call(TOOL.addShots, {
    shots: [
      { id: 'a', lines: ['l1'] },
      { id: 'b', panelId: 'hub2', seconds: 2 },
    ],
  })
  expect(s.service.brief().shots[1]?.panels).toEqual(['hub2'])
  await call(TOOL.updateShot, { shot: 'b', version: s.service.list.shots[1]?.version, panelId: null })
  expect(s.service.brief().shots[1]?.panels).toEqual(['hub1'])
})
