import { TURN_ID_HEADER, TURN_THREAD_HEADER } from '@dfs/contracts'
import { ASSET_A, cleanTempDirs, PROJECT_ID, tempDir } from '@dfs/plugin-server/testing'
import { agentTurnOf } from '@dfs/plugin-server/turns'
import { afterEach, describe, expect, it } from 'vitest'
import { DB_FILE, openDatabase } from './db.ts'
import { agent, EFFECT_A, HUB, owner, setup, shotOf } from './testing.ts'

afterEach(cleanTempDirs)

const TURN = { threadId: 't1', turnId: 'u1' }

async function started() {
  const s = await setup()
  await agent(s, [structuredClone(HUB)])
  return s
}

describe('镜头按整片的口播切', () => {
  it('镜头按整片的顺序编号，能跨分镜，写明跨了哪几条；接用同一句须给起点', async () => {
    const s = await setup()
    await agent(s, [
      {
        op: 'add_shots',
        shots: [
          { id: 'a', lines: ['l1', 'l2'] },
          { id: 'b', lines: ['多维表格'] },
        ],
      },
    ])
    const state = s.service.state('')
    expect(state.shots.map(({ id, number, lines, panels }) => ({ id, number, lines, panels }))).toEqual([
      { id: 'a', number: 1, lines: ['l1', 'l2'], panels: ['hub1', 'hub2'] },
      { id: 'b', number: 2, lines: ['l3'], panels: ['hub2'] },
    ])
    expect(state.panels.map((panel) => panel.number)).toEqual([1, 2])
    expect(state.uncovered).toEqual([])
    const again = await s.service.agentWrite([{ op: 'add_shots', shots: [{ id: 'c', lines: ['l3'] }] }])
    expect(again).toMatchObject({ ok: false })
  })

  it('对着的句要连续、按先后；没有口播的写秒数，有口播时秒数清掉', async () => {
    const s = await setup()
    const gap = await s.service.agentWrite([{ op: 'add_shots', shots: [{ id: 'a', lines: ['l1', 'l3'] }] }])
    expect(gap).toMatchObject({ ok: false })
    if (!gap.ok) expect(gap.error).toContain('l2')
    await agent(s, [
      {
        op: 'add_shots',
        shots: [
          { id: 'a', lines: [], seconds: 1.5 },
          { id: 'b', lines: ['l2', 'l3'] },
        ],
      },
    ])
    expect(shotOf(s, 'b').lines).toEqual(['l2', 'l3'])
    await agent(s, [{ op: 'update_shot', id: 'a', lines: ['l1'] }])
    expect(shotOf(s, 'a')).toMatchObject({ lines: ['l1'], seconds: null })
  })

  it('分镜表改了口播：没落进镜头的、对着的句没了、不再连续、先后颠倒都标出来', async () => {
    const s = await started()
    s.host.setStoryboard((board) => {
      const [first, second] = board.panels
      if (!first || !second) throw new Error('少了分镜')
      second.lines = [
        { id: 'l3', text: '多维表格' },
        { id: 'l4', text: '新的一句' },
        { id: 'l2', text: '一边连接飞书云文档' },
      ]
      first.lines = []
    })
    await s.service.refreshStoryboard()
    const state = s.service.state('')
    expect(state.uncovered).toEqual(['l4'])
    expect(state.shots.map((shot) => shot.lineState)).toEqual([
      { lost: ['l1'], broken: null },
      { lost: [], broken: 'order' },
    ])
  })

  it('一句带着 ID 挪到新分镜、再改字，镜头还对着它', async () => {
    const s = await started()
    const lines = [...shotOf(s, 's2').lines]
    for (const text of ['多维表格', '多维表格改了字']) {
      s.host.setStoryboard((board) => {
        const second = board.panels[1]
        if (!second) throw new Error('少了分镜')
        board.panels = board.panels.filter((panel) => panel.id !== 'split')
        second.lines = second.lines.filter((line) => line.id !== 'l3')
        board.panels.push({ ...structuredClone(second), id: 'split', lines: [{ id: 'l3', text }] })
      })
      await s.service.refreshStoryboard()
      const shot = s.service.state('').shots[1]
      expect(shot).toMatchObject({ id: 's2', lines, lineState: null })
      expect(shot?.panels).toContain('split')
    }
  })

  it('分镜表连不上时只读、写明原因，用存着的口播照旧显示；连上了再能写', async () => {
    const s = await started()
    s.host.storyboardDown = true
    await s.service.refreshStoryboard()
    const state = s.service.state('')
    expect(state.readOnlyReason).toMatch(/502/)
    expect(state.script.map((line) => line.id)).toEqual(['l1', 'l2', 'l3'])
    const refused = await s.service.agentWrite([{ op: 'update_shot', id: 's1', html: '<p>新</p>' }])
    expect(refused).toMatchObject({ ok: false })
    s.host.storyboardDown = false
    await agent(s, [{ op: 'update_shot', id: 's1', html: '<p>新</p>' }])
    expect(s.service.state('').readOnlyReason).toBeNull()
  })

  it('不知道项目时只读', async () => {
    const s = await setup({ projectId: null })
    expect(s.service.state('').readOnlyReason).toMatch(/项目 ID/)
  })

  it('配图素材按整份分镜表找，找不到的不让写进关键帧', async () => {
    const s = await started()
    const bad = await s.service.agentWrite([{ op: 'update_shot', id: 's2', html: '<img src="material:nope">' }])
    expect(bad).toMatchObject({ ok: false })
    await agent(s, [{ op: 'update_shot', id: 's2', html: '<img src="material:shot1">' }])
    expect(s.service.state('').shots[1]?.refs).toEqual([
      { ref: 'material:shot1', label: '飞书截图', missing: '暂无：飞书截图' },
    ])
    s.host.library.addAsset(ASSET_A, '飞书.png')
    s.host.setStoryboard((board) => {
      const material = board.panels[0]?.materials[0]
      if (material) material.ref = { kind: 'asset', assetId: ASSET_A }
    })
    await s.service.refreshStoryboard()
    await s.service.whenIdle()
    expect(s.service.state('').shots[1]?.refs[0]?.missing).toBeNull()
  })
})

describe('动效', () => {
  it('每处接缝要有挂着这两个镜头的动效盖住，长动效不算', async () => {
    const s = await setup()
    await agent(s, [
      {
        op: 'add_shots',
        shots: [
          { id: 'a', lines: ['l1'] },
          { id: 'b', lines: ['l2'] },
          { id: 'c', lines: ['l3'] },
        ],
      },
    ])
    expect(s.service.state('').seams.filter((seam) => seam.motions.length === 0)).toHaveLength(2)
    await agent(s, [{ op: 'add_motions', motions: [{ id: 'm1', from: 'a', to: 'b', text: '卡片放大' }] }])
    expect(s.service.state('').seams).toEqual([
      { after: 'a', before: 'b', motions: ['m1'], relay: { kind: 'noFrame', names: [] } },
      { after: 'b', before: 'c', motions: [], relay: { kind: 'noFrame', names: [] } },
    ])
    await agent(s, [{ op: 'add_motions', motions: [{ from: 'a', to: 'c', text: '底纹一直慢推' }] }])
    const state = s.service.state('')
    expect(state.motions.map((motion) => motion.id)).toEqual(['m1', 'm2'])
    expect(state.seams.map((seam) => seam.motions)).toEqual([['m1'], []])
    expect(state.shots[1]?.motions).toEqual(['m1', 'm2'])
  })

  it('起止写反、挂的镜头不存在的不让加', async () => {
    const s = await started()
    expect(
      await s.service.agentWrite([{ op: 'add_motions', motions: [{ from: 's2', to: 's1', text: '一' }] }]),
    ).toMatchObject({ ok: false })
    expect(
      await s.service.agentWrite([{ op: 'add_motions', motions: [{ from: 'x', to: 's1', text: '一' }] }]),
    ).toMatchObject({
      ok: false,
    })
    expect(
      await s.service.agentWrite([{ op: 'add_motions', motions: [{ from: 's1', to: 's1', text: ' ' }] }]),
    ).toMatchObject({ ok: false })
  })

  it('中间插进来的镜头算在范围里；删了起或止的镜头缩到还在的一头；一个都不剩或挪反了标出来', async () => {
    const s = await setup()
    await agent(s, [
      {
        op: 'add_shots',
        shots: [
          { id: 'a', lines: ['l1'] },
          { id: 'b', lines: ['l2'] },
          { id: 'c', lines: ['l3'] },
        ],
      },
      {
        op: 'add_motions',
        motions: [
          { id: 'm1', from: 'a', to: 'c', text: '留着' },
          { id: 'm2', from: 'c', to: 'c', text: '收尾' },
          { id: 'm3', from: 'a', to: 'b', text: '接' },
        ],
      },
    ])
    await agent(s, [{ op: 'remove_shot', id: 'c' }])
    const state = s.service.state('')
    expect(state.motions.find((motion) => motion.id === 'm1')).toMatchObject({ to: 'b', span: { from: 0, to: 1 } })
    expect(state.motions.find((motion) => motion.id === 'm2')).toMatchObject({ span: null })
    const move = { op: 'move_shot', id: 'a', after: 'b' }
    expect(await s.service.agentWrite([move])).toMatchObject({ ok: false, error: expect.stringContaining('逆序') })
    await agent(s, [{ op: 'update_shot', id: 'a', lines: [], seconds: 1 }, move])
    expect(s.service.state('').motions.find((motion) => motion.id === 'm3')?.span).toBeNull()
  })

  it('挂参照效果：写着效果的名字，效果库里删了的写明', async () => {
    const s = await started()
    s.host.addEffect(EFFECT_A, '卡片故事')
    await agent(s, [
      { op: 'add_motions', motions: [{ id: 'm1', from: 's1', to: 's2', text: '卡片铺开', effect: EFFECT_A }] },
    ])
    await s.service.refreshEffects()
    expect(s.service.state('').motions[0]?.effect).toEqual({ id: EFFECT_A, name: '卡片故事', missing: false })
    s.host.effects.clear()
    await s.service.refreshEffects()
    expect(s.service.state('').motions[0]?.effect).toEqual({ id: EFFECT_A, name: null, missing: true })
    await owner(s, [{ op: 'update_motion', id: 'm1', effect: null }])
    expect(s.service.state('').motions[0]?.effect).toBeNull()
  })
})

describe('未读、撤销、历史', () => {
  it('助手改的按镜头、动效记未读，看过的版本存在库里', async () => {
    const db = openDatabase(`${tempDir()}/${DB_FILE}`)
    const s = await setup({ db })
    await agent(s, [structuredClone(HUB)])
    expect(s.service.state('').shots.map((shot) => shot.unread?.added)).toEqual([true, true])
    s.service.see('', ['s1'])
    await agent(s, [{ op: 'update_shot', id: 's1', lines: ['l1'], html: '<p>改</p>' }])
    const reopened = await setup({ db })
    const [first, second] = reopened.service.state('').shots
    expect(first?.unread).toEqual({
      added: false,
      known: true,
      changes: [{ field: 'frame', before: null, after: null }],
    })
    expect(second?.unread?.added).toBe(true)
    reopened.service.see('', null)
    expect(reopened.service.state('').shots.every((shot) => shot.unread === null)).toBe(true)
  })

  it('负责人改的能撤销，改动写进给助手的说明', async () => {
    const s = await started()
    await owner(s, [{ op: 'add_motions', motions: [{ id: 'm1', from: 's1', to: 's2', text: '卡片放大' }] }], '加动效')
    const state = s.service.state('')
    expect(state.owner.undo).toEqual({ label: '加动效' })
    expect(state.owner.context?.text).toContain('动效 m1（第 1–2 个镜头）')
    const undone = s.service.undo('')
    expect(undone).toMatchObject({ ok: true })
    expect(s.service.list.motions).toEqual([])
  })

  it('发送确认只清掉当时的改动，之后的改动和另一归属的撤销都保留', async () => {
    const s = await started()
    await owner(s, [{ op: 'update_shot', id: 's1', html: '<p>第一次</p>' }])
    const { through } = s.service.state('').owner
    await owner(s, [{ op: 'update_shot', id: 's2', html: '<p>第二次</p>' }])
    expect(
      await s.service.write(
        'other',
        [{ op: 'add_motions', motions: [{ id: 'm1', from: 's1', to: 's2', text: '收尾' }] }],
        '加动效',
      ),
    ).toMatchObject({ ok: true })
    s.service.sent('', through)
    const text = s.service.state('').owner.context?.text
    expect(text).toContain('s2')
    expect(text).not.toContain('s1')
    expect(s.service.undo('other')).toMatchObject({ ok: true })
    expect(s.service.list.motions).toEqual([])
    expect(s.service.undo('')).toMatchObject({ ok: true })
    expect(shotOf(s, 's1').html).toContain('第一次')
    expect(shotOf(s, 's2').html).toBe('<p>数据</p>')
  })

  it('别的工作台的远程会话按它的线程记这一轮，和本机同名轮次分开，能撤', async () => {
    const remote = agentTurnOf(
      new Headers({ [TURN_THREAD_HEADER]: 'remote:peer_x:thr_y', [TURN_ID_HEADER]: TURN.turnId }),
    )
    expect(remote).toEqual({ threadId: 'remote:peer_x:thr_y', turnId: TURN.turnId })
    if (!remote) return
    const s = await started()
    await agent(s, [{ op: 'add_shots', after: 's2', shots: [{ id: 's3', lines: [], seconds: 2 }] }], remote)
    expect(s.service.turnUndo({ ...TURN, action: 'check', confirmed: false })).toMatchObject({ changed: false })
    expect(s.service.turnUndo({ ...remote, action: 'apply', confirmed: false })).toMatchObject({ undone: true })
    expect(s.service.list.shots.map((shot) => shot.id)).toEqual(['s1', 's2'])
  })

  it('撤销一轮把这一轮助手改的镜头和动效一起撤，之后改过的要确认', async () => {
    const s = await started()
    await agent(
      s,
      [
        { op: 'add_shots', after: 's2', shots: [{ id: 's3', lines: [], seconds: 2 }] },
        { op: 'add_motions', motions: [{ id: 'm1', from: 's2', to: 's3', text: '收尾' }] },
      ],
      TURN,
    )
    const check = s.service.turnUndo({ ...TURN, action: 'check', confirmed: false })
    expect(check).toMatchObject({ changed: true, summary: '添加 1 个镜头，添加 1 条动效', conflicts: [] })
    await owner(s, [{ op: 'update_motion', id: 'm1', text: '收尾放慢' }])
    const refused = s.service.turnUndo({ ...TURN, action: 'apply', confirmed: false })
    expect(refused.ok).toBe(false)
    const done = s.service.turnUndo({ ...TURN, action: 'apply', confirmed: true })
    expect(done.undone).toBe(true)
    expect(s.service.list.shots.map((shot) => shot.id)).toEqual(['s1', 's2'])
    expect(s.service.list.motions).toEqual([])
  })

  it('撤销删掉的镜头和动效，编号、版本和已读照旧；删过的编号不再发、写进来不收', async () => {
    const s = await started()
    await agent(s, [{ op: 'add_motions', motions: [{ id: 'm1', from: 's1', to: 's2', text: '收尾' }] }])
    s.service.see('', null)
    const before = structuredClone(s.service.list)
    await agent(
      s,
      [
        { op: 'remove_motion', id: 'm1' },
        { op: 'remove_shot', id: 's2' },
      ],
      TURN,
    )
    const reused = await s.service.agentWrite([{ op: 'add_shots', shots: [{ id: 's2', lines: [], seconds: 1 }] }])
    expect(reused).toMatchObject({ ok: false, error: expect.stringContaining('用过') })
    expect(s.service.turnUndo({ ...TURN, action: 'apply', confirmed: true })).toMatchObject({ undone: true })
    expect(s.service.list.shots).toEqual(before.shots)
    expect(s.service.list.motions).toEqual(before.motions)
    expect(s.service.state('').shots.every((shot) => shot.unread === null)).toBe(true)
  })

  it('镜头和动效都有历史，能退回', async () => {
    const s = await started()
    await agent(s, [{ op: 'add_motions', motions: [{ id: 'm1', from: 's1', to: 's2', text: '一版' }] }])
    await agent(s, [{ op: 'update_motion', id: 'm1', text: '二版' }])
    await agent(s, [{ op: 'update_shot', id: 's1', html: '<p>二版</p>' }])
    expect(s.service.versions('m1').map((version) => version.text)).toEqual(['动效：一版', '动效：二版'])
    const first = s.service.versions('m1')[0]?.version ?? 0
    const motion = s.service.findMotion('m1')
    expect(await s.service.revert('', 'm1', first, motion?.version ?? 0)).toMatchObject({ ok: true })
    expect(s.service.findMotion('m1')?.text).toBe('一版')
    const shotFirst = s.service.versions('s1')[0]?.version ?? 0
    await s.service.revert('', 's1', shotFirst, shotOf(s, 's1').version)
    expect(shotOf(s, 's1').html).toBe('<p>中枢</p>')
  })
})

describe('给别的插件的镜头表', () => {
  it('镜头的编号、对着的口播、跨了哪几条和动效', async () => {
    const s = await started()
    const brief = s.service.brief()
    expect(brief.shots.map((shot) => [shot.id, shot.number, shot.panels])).toEqual([
      ['s1', 1, ['hub1']],
      ['s2', 2, ['hub2']],
    ])
    expect(brief.problem).toBeNull()
    expect(s.service.projectId).toBe(PROJECT_ID)
  })
})

describe('画面用上素材时加进项目（0204）', () => {
  it('新用上的素材先加进项目、拉好才写；再用同一个不再问；加不上时这次不写', async () => {
    const asked: string[][] = []
    let fail: string | null = null
    const s = await setup({
      adopt: async (ids) => {
        asked.push([...ids])
        return fail ? { ok: false, error: fail } : { ok: true }
      },
    })
    s.host.library.addAsset(ASSET_A, '飞书.png')
    await agent(s, [{ op: 'add_shots', shots: [{ id: 'a', lines: ['l1'], html: `<img src="asset:${ASSET_A}">` }] }])
    expect(asked).toEqual([[ASSET_A]])
    await agent(s, [{ op: 'update_shot', id: 'a', html: `<p>新</p><img src="asset:${ASSET_A}">` }])
    expect(asked).toEqual([[ASSET_A]])
    await agent(s, [{ op: 'update_shot', id: 'a', html: '<p>空</p>' }])
    fail = '哈希对不上'
    const refused = await s.service.agentWrite([{ op: 'update_shot', id: 'a', html: `<img src="asset:${ASSET_A}">` }])
    expect(refused).toEqual({ ok: false, error: '哈希对不上' })
    expect(shotOf(s, 'a').html).toBe('<p>空</p>')
    const owned = await s.service.write(
      '',
      [{ op: 'update_shot', id: 'a', html: `<img src="asset:${ASSET_A}">` }],
      '改',
    )
    expect(owned).toMatchObject({ ok: false, error: '哈希对不上' })
  })
  it('等着加进项目时别人写了一次，那一次不被盖掉', async () => {
    let release: () => void = () => {}
    const s = await setup({ adopt: () => new Promise((done) => (release = () => done({ ok: true }))) })
    s.host.library.addAsset(ASSET_A, '飞书.png')
    await owner(s, [
      {
        op: 'add_shots',
        shots: [
          { id: 'a', lines: ['l1'] },
          { id: 'b', lines: ['l2'] },
        ],
      },
    ])
    const slow = s.service.agentWrite([{ op: 'update_shot', id: 'a', html: `<img src="asset:${ASSET_A}">` }])
    await new Promise((done) => setTimeout(done, 10))
    await owner(s, [{ op: 'update_shot', id: 'b', html: '<p>负责人改的</p>' }])
    release()
    expect(await slow).toMatchObject({ ok: true })
    expect(shotOf(s, 'b').html).toBe('<p>负责人改的</p>')
    expect(shotOf(s, 'a').html).toBe(`<img src="asset:${ASSET_A}">`)
  })
})
