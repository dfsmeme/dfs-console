import { afterEach, describe, expect, it } from 'vitest'
import { DB_FILE, openDatabase } from './db.ts'
import {
  ASSET_A,
  agent,
  cleanTempDirs,
  FakeHost,
  HUB,
  owner,
  panelOf,
  STYLE_A,
  STYLE_B,
  STYLE_C,
  STYLE_D,
  setup,
  shotOf,
  tempDir,
  writeFile,
} from './testing.ts'

afterEach(cleanTempDirs)

const TURN = { threadId: 't1', turnId: 'u1' }

function started() {
  const s = setup()
  agent(s, [structuredClone(HUB)])
  return s
}

describe('一份分镜', () => {
  it('没有视频工程、没有工程清单也能写，存在库里，重新打开还在，别的项目看不到', () => {
    const db = openDatabase(`${tempDir()}/${DB_FILE}`)
    const s = setup({ db })
    agent(s, [structuredClone(HUB)])
    const again = setup({ db })
    expect(again.service.board.panels.map((panel) => panel.id)).toEqual(['hub1', 'hub2'])
    expect(setup({ db, projectId: 'prj_01JBQ7Z8J3X6V2M4N5P6Q7R8SA' }).service.board.panels).toEqual([])
  })

  it('不知道项目 ID 时只能看', () => {
    const s = setup({ projectId: null })
    expect(s.service.state('').readOnlyReason).toContain('缺少项目 ID')
    expect(s.service.write('', [structuredClone(HUB)], 'x')).toMatchObject({ ok: false })
  })

  it('两个进程同时开着：一边写了，另一边马上是新的，对着旧的写不覆盖', () => {
    const db = openDatabase(`${tempDir()}/${DB_FILE}`)
    const a = setup({ db })
    const b = setup({ db })
    agent(a, [structuredClone(HUB)])
    const { version } = shotOf(b, 'hub1_s1')
    agent(a, [{ op: 'update_shot', id: 'hub1_s1', version, motion: '先动' }])
    expect(b.service.write('', [{ op: 'update_shot', id: 'hub1_s1', version, motion: '后动' }], 'x')).toMatchObject({
      ok: false,
      conflict: true,
    })
    expect(shotOf(b, 'hub1_s1').motion).toBe('先动')
  })

  it('整组成功或整组不写', () => {
    const s = started()
    const result = s.service.write(
      '',
      [
        { op: 'update_panel', id: 'hub1', name: '改了' },
        { op: 'remove_panel', id: 'nope' },
      ],
      'x',
    )
    expect(result).toMatchObject({ ok: false, conflict: false, error: '分镜表中不存在分镜 nope' })
    expect(panelOf(s, 'hub1').name).toBe('神经中枢')
  })

  it('旧格式的表不读、不删', () => {
    const db = openDatabase(':memory:')
    db.exec('CREATE TABLE storyboards (project_id TEXT PRIMARY KEY, doc TEXT)')
    db.exec(`INSERT INTO storyboards VALUES ('prj_01JBQ7Z8J3X6V2M4N5P6Q7R8S9', '{"scenes":[{"id":"A"}]}')`)
    const s = setup({ db })
    expect(s.service.board.panels).toEqual([])
    agent(s, [structuredClone(HUB)])
    expect(db.prepare('SELECT count(*) AS n FROM storyboards').get()).toEqual({ n: 1 })
  })
})

describe('一条条分镜', () => {
  it('加、挪、删；没给的 ID 自动起，几条按顺序接在一起', () => {
    const s = started()
    agent(s, [
      { op: 'add_panels', panels: [{ seconds: 2 }, { lines: ['你好'] }], after: null },
      { op: 'add_panels', panels: [{ lines: ['插进来'] }], after: 'hub1' },
    ])
    const ids = () => s.service.board.panels.map((panel) => panel.id)
    expect(ids()).toEqual(['p1', 'p2', 'hub1', 'p3', 'hub2'])
    agent(s, [
      { op: 'move_panel', id: 'hub2', after: null },
      { op: 'remove_panel', id: 'p3' },
    ])
    expect(ids()).toEqual(['hub2', 'p1', 'p2', 'hub1'])
    expect(s.service.agentWrite([{ op: 'add_panels', panels: [{ id: 'hub1' }] }])).toMatchObject({
      ok: false,
      error: expect.stringContaining('已经有了'),
    })
  })

  it('改口播：没变的句子留着句 ID，改了一句的按位置留着', () => {
    const s = started()
    const ids = panelOf(s, 'hub2').lines.map((line) => line.id)
    owner(s, [{ op: 'update_panel', id: 'hub2', lines: ['一边能连飞书云文档', '多维表格'] }])
    expect(panelOf(s, 'hub2').lines.map((line) => line.id)).toEqual(ids)
    owner(s, [{ op: 'update_panel', id: 'hub2', lines: ['新的一句', '一边能连飞书云文档', '多维表格'] }])
    const lines = panelOf(s, 'hub2').lines
    expect(lines.slice(1).map((line) => line.id)).toEqual(ids)
    expect(new Set(lines.map((line) => line.id)).size).toBe(3)
  })

  it('画面稿存的是洗过的，写明去掉了什么', () => {
    const s = started()
    const result = agent(s, [{ op: 'update_shot', id: 'hub1_s1', html: '<p onclick="x()">新<script>1</script></p>' }])
    expect(shotOf(s, 'hub1_s1').html).toBe('<p>新</p>')
    expect(result.removed).toEqual(['镜头 hub1_s1：事件属性 onclick', '镜头 hub1_s1：<script>'])
  })

  it('画面稿里的 material: 要在这一条的关联素材里有', () => {
    const s = started()
    agent(s, [{ op: 'update_panel', id: 'hub2', materials: [{ id: 'm9', what: '录一段' }] }])
    expect(s.service.agentWrite([{ op: 'update_shot', id: 'hub1_s1', html: '<img src="material:m9">' }])).toMatchObject(
      {
        ok: false,
        error: expect.stringContaining('material:m9'),
      },
    )
  })
})

describe('撤销', () => {
  it('撤销负责人最近一次；助手改了同一条的别的字段不影响，改了同一处就不撤', () => {
    const s = started()
    owner(s, [{ op: 'update_shot', id: 'hub1_s1', motion: '负责人写的' }], '改了怎么动')
    expect(s.service.state('').owner.undo).toEqual({ label: '改了怎么动' })
    agent(s, [{ op: 'update_shot', id: 'hub1_s1', transition: '助手写的' }])
    expect(s.service.undo('')).toMatchObject({ ok: true })
    expect(shotOf(s, 'hub1_s1')).toMatchObject({ motion: '缩成对话框', transition: '助手写的' })
    expect(s.service.undo('')).toMatchObject({ ok: false })
    owner(s, [{ op: 'update_shot', id: 'hub1_s1', motion: '又改' }])
    agent(s, [{ op: 'update_shot', id: 'hub1_s1', motion: '助手又改' }])
    expect(s.service.undo('')).toMatchObject({ ok: false, conflict: true })
    expect(shotOf(s, 'hub1_s1').motion).toBe('助手又改')
  })

  it('删掉的分镜撤销回来，连顺序；期间别人加的留着', () => {
    const s = started()
    agent(s, [{ op: 'add_panels', panels: [{ id: 'b' }] }])
    owner(s, [{ op: 'remove_panel', id: 'hub1' }])
    agent(s, [{ op: 'add_panels', panels: [{ id: 'c' }] }])
    expect(s.service.undo('')).toMatchObject({ ok: true })
    expect(s.service.board.panels.map((panel) => panel.id)).toEqual(['hub1', 'hub2', 'b', 'c'])
    expect(shotOf(s, 'hub1_s1').html).toBe('<p>中枢</p>')
  })

  it('每个归属各撤各的', () => {
    const s = started()
    s.service.write('a1', [{ op: 'update_panel', id: 'hub1', name: '甲' }], 'x')
    expect(s.service.state('').owner.undo).toBeNull()
    expect(s.service.undo('a1')).toMatchObject({ ok: true })
  })
})

describe('一条分镜的历史', () => {
  it('每改一次留一版，能看上一版、退回，退回也是一版', () => {
    const s = started()
    const first = shotOf(s, 'hub1_s1').version
    agent(s, [{ op: 'update_shot', id: 'hub1_s1', html: '<p>新的</p>' }])
    agent(s, [{ op: 'update_panel', id: 'hub2', notes: '别的一条' }])
    expect(s.service.versions('hub1_s1').map((version) => [version.version === first, version.by])).toEqual([
      [true, 'agent'],
      [false, 'agent'],
    ])
    expect(s.service.versions('hub1')).toHaveLength(1)
    expect(s.service.frameHtml('hub1_s1', first, '/')).toContain('>中枢</p>')
    const { version } = shotOf(s, 'hub1_s1')
    expect(s.service.revert('', 'hub1_s1', first, version)).toMatchObject({ ok: true })
    expect(shotOf(s, 'hub1_s1').html).toBe('<p>中枢</p>')
    expect(s.service.versions('hub1_s1')).toHaveLength(3)
    expect(s.service.revert('', 'hub1_s1', first, version)).toMatchObject({ ok: false, conflict: true })
    owner(s, [{ op: 'update_panel', id: 'hub2', notes: '再改' }])
    expect(s.service.versions('hub2')).toHaveLength(3)
  })
})

describe('撤销一轮', () => {
  const ask = (s: ReturnType<typeof setup>, action: 'check' | 'apply', confirmed = false) =>
    s.service.turnUndo({ ...TURN, action, confirmed })

  it('这一轮加的、改的、标的一起撤，没改过的不算', () => {
    const s = started()
    writeFile(s.dir, 'remotion/package.json', '{"dependencies":{"remotion":"4"}}')
    expect(ask(s, 'check')).toMatchObject({ changed: false, files: [] })
    agent(s, [{ op: 'update_shot', id: 'hub1_s1', html: '<p>一</p>' }], TURN)
    agent(s, [{ op: 'update_shot', id: 'hub1_s1', html: '<p>二</p>' }], TURN)
    agent(s, [{ op: 'add_panels', panels: [{ id: 'new', name: '新的' }] }], TURN)
    agent(s, [{ op: 'mark_built', id: 'hub2_s1', version: shotOf(s, 'hub2_s1').picture }], TURN)
    expect(ask(s, 'check')).toMatchObject({
      changed: true,
      conflicts: [],
      items: [
        '第 1 条的第 1 个镜头 1.1（镜头 ID hub1_s1）',
        '第 3 条分镜 new「新的」（本轮添加）',
        '第 2 条的第 1 个镜头 2.1（镜头 ID hub2_s1）的已制作标记（本轮标记）',
      ],
      summary: '添加 1 条分镜，修改 1 个镜头，标记 1 个镜头已制作',
    })
    expect(ask(s, 'apply')).toMatchObject({ ok: true, undone: true })
    expect(shotOf(s, 'hub1_s1').html).toBe('<p>中枢</p>')
    expect(s.service.board.panels.map((panel) => panel.id)).toEqual(['hub1', 'hub2'])
    expect(s.service.state('').panels[1]?.build).toBeNull()
    expect(ask(s, 'check')).toMatchObject({ changed: false })
  })

  it('这一轮之后又改过同一处的先问，改了别处的留着', () => {
    const s = started()
    agent(s, [{ op: 'update_shot', id: 'hub1_s1', html: '<p>一</p>' }], TURN)
    owner(s, [{ op: 'update_shot', id: 'hub1_s1', motion: '负责人写的' }])
    expect(ask(s, 'check')).toMatchObject({ changed: true, conflicts: [] })
    owner(s, [{ op: 'update_shot', id: 'hub1_s1', html: '<p>负责人的</p>' }])
    expect(ask(s, 'check').conflicts).toEqual(['第 1 条的第 1 个镜头 1.1（镜头 ID hub1_s1）'])
    expect(ask(s, 'apply')).toMatchObject({ ok: false, undone: false })
    expect(ask(s, 'apply', true)).toMatchObject({ ok: true, undone: true })
    expect(shotOf(s, 'hub1_s1')).toMatchObject({ html: '<p>中枢</p>', motion: '负责人写的' })
  })

  it('两次写入之间被负责人改过也要问', () => {
    const s = started()
    agent(s, [{ op: 'update_shot', id: 'hub1_s1', html: '<p>一</p>' }], TURN)
    owner(s, [{ op: 'update_shot', id: 'hub1_s1', html: '<p>负责人的</p>' }])
    agent(s, [{ op: 'update_shot', id: 'hub1_s1', html: '<p>二</p>' }], TURN)
    expect(ask(s, 'check').conflicts).toHaveLength(1)
  })

  it('这一轮删掉的分镜，ID 又被用了就撤不了', () => {
    const s = started()
    agent(s, [{ op: 'remove_panel', id: 'hub1' }], TURN)
    expect(ask(s, 'check')).toMatchObject({ items: ['分镜 hub1（本轮删除）', '镜头 hub1_s1（本轮删除）'] })
    owner(s, [{ op: 'add_panels', panels: [{ id: 'hub1' }] }])
    expect(ask(s, 'apply', true)).toMatchObject({ ok: false, blocked: expect.stringContaining('hub1') })
  })
})

describe('文案', () => {
  it('负责人和助手都能写，存着、能撤销；改了不动分镜；页面拿得到未落入分镜的句子', () => {
    const s = started()
    const panels = structuredClone(s.service.board.panels)
    owner(s, [{ op: 'update_board', script: '这个对话框已经变成了一个神经中枢\n另一边打通生成' }], '改了文案')
    expect(s.service.board.script).toBe('这个对话框已经变成了一个神经中枢\n另一边打通生成')
    expect(s.service.board.panels).toEqual(panels)
    expect(s.service.state('').unplaced).toEqual(['另一边打通生成'])
    expect(s.service.state('').owner.context?.text).toContain('整份：文案改了')
    agent(s, [{ op: 'add_panels', panels: [{ lines: ['另一边打通生成'] }] }])
    expect(s.service.state('').unplaced).toEqual([])
    agent(s, [{ op: 'update_board', script: '助手改的' }])
    expect(s.service.board.script).toBe('助手改的')
    expect(s.service.undo('')).toMatchObject({ ok: false, error: '撤销失败：文案之后又有修改' })
    expect(s.service.board.script).toBe('助手改的')
  })

  it('撤销一轮写出改的是文案', () => {
    const s = started()
    agent(s, [{ op: 'update_board', script: '新文案' }], TURN)
    expect(s.service.turnUndo({ ...TURN, action: 'check', confirmed: false })).toMatchObject({
      summary: '修改文案',
      items: ['文案'],
    })
    s.service.turnUndo({ ...TURN, action: 'apply', confirmed: false })
    expect(s.service.board.script).toBe('')
  })
})

describe('告诉助手', () => {
  it('合起来一处一行，发出去以后清掉', () => {
    const s = started()
    owner(s, [{ op: 'update_panel', id: 'hub1', lines: ['第一次改'] }])
    owner(s, [{ op: 'update_panel', id: 'hub1', lines: ['改好了'] }])
    owner(s, [{ op: 'update_panel', id: 'hub1', style: { styleIds: [], notes: '白底' } }])
    const { context, through } = s.service.state('').owner
    expect(context?.text).toContain(
      '第 1 条分镜 hub1「神经中枢」：口播 「这个对话框已经变成了一个神经中枢」 → 「改好了」',
    )
    expect(context?.text).not.toContain('第一次改')
    expect(context?.text).toContain('描述「白底」')
    expect(context?.summary).toBe('分镜里改了 hub1')
    s.service.sent('', through)
    expect(s.service.state('').owner.context).toBeNull()
  })

  it('加一条只写新加了，不另写顺序；换了顺序才写', () => {
    const s = started()
    owner(s, [{ op: 'add_panels', panels: [{ id: 'b', name: '新的' }] }])
    const context = () => s.service.state('').owner.context
    expect(context()?.text).toMatch(/\n- 新加了第 3 条分镜 b「新的」$/)
    expect(context()?.summary).toBe('分镜里改了 b')
    s.service.sent('', s.service.state('').owner.through)
    owner(s, [{ op: 'move_panel', id: 'b', after: null }])
    expect(context()?.text).toContain('整份：分镜的顺序换了')
  })

  it('改了又撤销，只剩"撤销了"', () => {
    const s = started()
    owner(s, [{ op: 'update_panel', id: 'hub1', notes: 'x' }], '改了备注')
    s.service.undo('')
    expect(s.service.state('').owner.context?.text).toContain('撤销了：改了备注')
  })
})

describe('素材', () => {
  it('还没有的列得出来，关联上以后画面稿跟着换成真的；几条里同一个 id 的一起关联', async () => {
    const s = started()
    const talk = [{ id: 'talk', what: '录一段提问' }]
    agent(s, [
      { op: 'update_panel', id: 'hub1', materials: talk },
      { op: 'update_shot', id: 'hub1_s1', html: '<img src="material:talk#t=2">' },
      { op: 'update_panel', id: 'hub2', materials: talk },
    ])
    const before = s.service.state('').panels[0]
    expect(before?.refs).toEqual([{ ref: 'material:talk', label: '录一段提问', missing: '暂无：录一段提问' }])
    expect(s.service.frameHtml('hub1_s1', null, '/')).toContain('data-dfs-missing="暂无：录一段提问"')
    s.host.addAsset(ASSET_A, '提问录屏')
    owner(s, [{ op: 'link_material', id: 'talk', ref: { kind: 'asset', assetId: ASSET_A } }])
    await s.service.whenIdle()
    const after = s.service.state('').panels
    expect(after.map((panel) => panel.materials[0]?.state)).toMatchObject([
      { label: '提问录屏', missing: null },
      { label: '提问录屏', missing: null },
    ])
    expect(after[0]?.shots[0]?.frame).not.toBe(before?.shots[0]?.frame)
    expect(s.service.frameHtml('hub1_s1', null, '/')).toContain(`/api/media/asset/${ASSET_A}?t=2`)
    owner(s, [{ op: 'link_material', id: 'talk', panel: 'hub2', ref: null }])
    expect(s.service.state('').panels.map((panel) => panel.materials[0]?.ref?.kind ?? null)).toEqual(['asset', null])
  })

  it('画面稿里用到的自动算关联，不在了写明缺哪个；换一个时整份跟着换', async () => {
    const s = started()
    writeFile(s.dir, 'a.png', 'x')
    s.host.addAsset(ASSET_A, '大衣')
    agent(s, [
      { op: 'update_shot', id: 'hub1_s1', html: `<img src="project:a.png"><img src="asset:${ASSET_A}">` },
      { op: 'update_shot', id: 'hub2_s1', html: '<img src="project:gone.png">' },
    ])
    await s.service.whenIdle()
    s.host.assets.clear()
    await s.service.refreshAssets()
    expect(s.service.state('').panels.map((panel) => panel.usedRefs)).toEqual([
      [
        { ref: 'project:a.png', label: 'a.png', missing: null },
        { ref: `asset:${ASSET_A}`, label: '大衣', missing: '素材库中已删除：大衣' },
      ],
      [{ ref: 'project:gone.png', label: 'gone.png', missing: '项目中不存在：gone.png' }],
    ])
    owner(s, [{ op: 'replace_ref', from: 'project:gone.png', to: 'project:a.png' }])
    expect(shotOf(s, 'hub2_s1').html).toBe('<img src="project:a.png">')
  })

  it('素材库连不上时不当成没有了', async () => {
    const host = new FakeHost()
    host.libraryDown = true
    const s = setup({ host })
    agent(s, [{ op: 'add_panels', panels: [{ id: 'a1', shots: [{ html: `<img src="asset:${ASSET_A}">` }] }] }])
    await s.service.whenIdle()
    const state = s.service.state('')
    expect(state.libraryError).toContain('无法连接素材库')
    expect(state.panels[0]?.usedRefs[0]?.missing).toBeNull()
  })
})

describe('叠好的风格', () => {
  const layers = (s: ReturnType<typeof setup>, id: string | null = 'hub1') =>
    s.service
      .layerViews(s.service.board, id ? panelOf(s, id) : null)
      .map((layer) =>
        layer.kind === 'notes'
          ? `${layer.from} ${layer.notes}`
          : `${layer.from} ${layer.style.name} ${layer.style.look} ${layer.style.brand}`,
      )

  async function stacked() {
    const s = started()
    s.host.addStyle(STYLE_A, '杂志', '深底').addStyle(STYLE_B, '白纸', '白底').addStyle(STYLE_C, '品牌', '红标', true)
    owner(s, [
      { op: 'update_board', style: { styleIds: [STYLE_A, STYLE_C], notes: '别闪' } },
      { op: 'update_panel', id: 'hub1', style: { styleIds: [STYLE_B], notes: '讲录屏' } },
    ])
    await s.service.whenIdle()
    return s
  }

  it('从高到低一层层给全文、来源、是不是品牌', async () => {
    const s = await stacked()
    expect(layers(s)).toEqual([
      'board 品牌 红标 true',
      'panel 讲录屏',
      'panel 白纸 白底 false',
      'board 别闪',
      'board 杂志 深底 false',
    ])
    expect(layers(s, null)).toEqual(['board 品牌 红标 true', 'board 别闪', 'board 杂志 深底 false'])
    expect(layers(s, 'hub2')).toEqual(layers(s, null))
    expect(s.service.styleUses()).toEqual({ styles: [STYLE_A, STYLE_C, STYLE_B] })
    expect(s.service.state('').panels[0]?.layers).toHaveLength(5)
  })

  it('库里改了标记、长相，重取以后跟着变；没变不推', async () => {
    const s = await stacked()
    const { stamp } = s.service
    await s.service.refreshStyles()
    expect(s.service.stamp).toBe(stamp)
    s.host.addStyle(STYLE_B, '白纸', '纯白底', true)
    await s.service.refreshStyles()
    expect(s.service.stamp).toBeGreaterThan(stamp)
    expect(layers(s).slice(0, 2)).toEqual(['panel 白纸 纯白底 true', 'board 品牌 红标 true'])
  })

  it('整理中的风格不能挑成主风格、不能另挂：负责人和助手都写不进去，写明还在整理', async () => {
    const s = await stacked()
    s.host.curating.set(STYLE_D, '新导入的')
    await s.service.learnStyles([STYLE_D])
    expect(s.service.style(STYLE_D)).toMatchObject({ curating: true, problem: expect.stringContaining('整理中') })
    const owned = s.service.write('', [{ op: 'update_panel', id: 'hub2', style: { styleIds: [STYLE_D] } }], '挂风格')
    expect(owned).toMatchObject({ ok: false, error: expect.stringContaining('「新导入的」还在整理中') })
    const agent = s.service.agentWrite([{ op: 'update_board', style: { main: STYLE_D } }])
    expect(agent).toMatchObject({ ok: false, error: expect.stringContaining('整理完才能挑成主风格') })
    expect(s.service.styleUses()).toEqual({ styles: [STYLE_A, STYLE_C, STYLE_B] })
  })

  it('删了的照样按 ID 读、照样成层', async () => {
    const s = await stacked()
    const style = s.host.styles.get(STYLE_C)
    if (style) style.deleted = true
    await s.service.refreshStyles()
    expect(layers(s)[0]).toBe('board 品牌 红标 true')
    expect(s.service.state('').styles[STYLE_C]).toMatchObject({ deleted: true, problem: null })
  })

  it('风格插件不在时按 ID 和来源列出来，写明取不到，分镜照常能改', async () => {
    const s = await stacked()
    s.host.stylesDown = true
    await s.service.refreshStyles()
    expect(layers(s)).toEqual([
      'panel 白纸 null null',
      'board 杂志 null null',
      'board 品牌 null null',
      'panel 讲录屏',
      'board 别闪',
    ])
    expect(s.service.style(STYLE_C)).toMatchObject({ brand: null, problem: expect.stringContaining('无法连接风格库') })
    owner(s, [{ op: 'update_panel', id: 'hub1', style: { styleIds: [STYLE_C], notes: '' } }])
    expect(await s.service.listStyles()).toMatchObject({ ok: false, styles: [] })
  })

  it('存成库里新的一条，封面是一张画面稿的截图', async () => {
    const s = started()
    expect(await s.service.saveStyle('我的风格', '深底，别闪', 'hub1_s1')).toMatchObject({
      ok: true,
      style: { id: STYLE_B, name: '我的风格', cover: true },
    })
    expect(s.snapshots.requests[0]).toMatchObject({ format: 'png' })
    expect(await s.service.saveStyle('没封面', '深底', null)).toMatchObject({ ok: true, style: { cover: false } })
  })
})

describe('设计到哪了', () => {
  const view = (s: ReturnType<typeof setup>, id = 'hub1') => s.service.state('').panels.find((panel) => panel.id === id)
  const design = (s: ReturnType<typeof setup>, id = 'hub1') => view(s, id)?.design
  const shotDesign = (s: ReturnType<typeof setup>, id = 'hub1', at = 0) => view(s, id)?.shots[at]?.design

  it('没有镜头是粗稿，镜头都画了关键帧是已设计；口播、画面描述、配图素材又改了是设计待更新，写明哪个镜头改了什么', () => {
    const s = started()
    agent(s, [{ op: 'add_panels', panels: [{ id: 'r', lines: ['粗的'] }] }])
    expect(design(s, 'r')).toEqual({ status: 'rough', changes: [], details: [] })
    expect(design(s)).toEqual({ status: 'designed', changes: [], details: [] })
    owner(s, [
      { op: 'update_panel', id: 'hub1', notes: '备注', name: '名字' },
      { op: 'update_shot', id: 'hub1_s1', motion: '换', transition: '叠化' },
    ])
    expect(design(s)?.status).toBe('designed')
    owner(s, [{ op: 'update_panel', id: 'hub1', lines: ['改了口播'], visual: '浅底', materials: [{ what: '录一段' }] }])
    expect(shotDesign(s)).toMatchObject({ status: 'stale', changes: ['口播', '画面描述', '配图素材'] })
    expect(design(s)).toMatchObject({ status: 'stale', changes: ['镜头 1.1的口播、画面描述、配图素材'] })
    expect(design(s)?.details).toContain('镜头 1.1，画面描述：「深底点阵」 → 「浅底」')
  })

  it('一条拆成几个镜头：改了哪句只标对着它的那个镜头；未落入镜头的句子、还没画的镜头标在粗分镜上', () => {
    const s = started()
    agent(s, [
      { op: 'update_shot', id: 'hub2_s1', lines: ['一边连接飞书云文档'], html: '<p>文档</p>' },
      { op: 'add_shots', panel: 'hub2', shots: [{ id: 'hub2_s2', lines: ['多维表格'], html: '<p>表格</p>' }] },
    ])
    expect(view(s, 'hub2')?.shots.map((shot) => [shot.number, shot.lines])).toEqual([
      ['2.1', ['hub2_1']],
      ['2.2', ['hub2_2']],
    ])
    expect(design(s, 'hub2')?.status).toBe('designed')
    owner(s, [{ op: 'update_panel', id: 'hub2', lines: ['一边连接飞书云文档', '多维表格和日历'] }])
    expect(view(s, 'hub2')?.shots.map((shot) => shot.design.status)).toEqual(['designed', 'stale'])
    expect(design(s, 'hub2')).toMatchObject({ status: 'stale', changes: ['镜头 2.2的口播'] })
    owner(s, [{ op: 'update_panel', id: 'hub2', lines: ['一边连接飞书云文档', '多维表格和日历', '还有一句'] }])
    expect(view(s, 'hub2')?.uncovered).toEqual(['hub2_3'])
    agent(s, [{ op: 'add_shots', panel: 'hub2', shots: [{ id: 'hub2_s3', lines: ['hub2_3'] }] }])
    expect(design(s, 'hub2')?.changes).toEqual(['镜头 2.2的口播', '镜头 2.3暂无关键帧'])
  })

  it('一句只落在一个镜头上，对着的句要是这一条的；删了的句子从镜头里去掉', () => {
    const s = started()
    expect(s.service.agentWrite([{ op: 'add_shots', panel: 'hub2', shots: [{ lines: ['多维表格'] }] }])).toMatchObject({
      ok: false,
      error: expect.stringContaining('同时在镜头'),
    })
    expect(s.service.agentWrite([{ op: 'add_shots', panel: 'hub2', shots: [{ lines: ['hub1_1'] }] }])).toMatchObject({
      ok: false,
      error: expect.stringContaining('不在分镜 hub2 的口播里'),
    })
    owner(s, [{ op: 'update_panel', id: 'hub2', lines: ['多维表格'] }])
    expect(shotOf(s, 'hub2_s1').lines).toEqual(['hub2_2'])
  })

  it('配图素材的起止改了是设计待更新，存疑改了不算', () => {
    const s = started()
    const ref = { kind: 'asset', assetId: ASSET_A }
    agent(s, [
      {
        op: 'update_panel',
        id: 'hub1',
        materials: [{ id: 'r1', what: '录屏', ref, segment: { start: 1, end: 2 } }],
      },
      { op: 'update_shot', id: 'hub1_s1', html: '<p>中枢</p>' },
    ])
    expect(design(s)?.status).toBe('designed')
    owner(s, [
      {
        op: 'update_panel',
        id: 'hub1',
        materials: [{ id: 'r1', what: '录屏', ref, segment: { start: 1, end: 2 }, doubt: '也可能是 0:30' }],
      },
    ])
    expect(design(s)?.status).toBe('designed')
    owner(s, [
      { op: 'update_panel', id: 'hub1', materials: [{ id: 'r1', what: '录屏', ref, segment: { start: 3, end: 5 } }] },
    ])
    expect(shotDesign(s)).toMatchObject({ status: 'stale', changes: ['配图素材'] })
    expect(shotDesign(s)?.details[0]).toContain('0:03.0–0:05.0（2.0 秒）')
  })

  it('改关键帧里的字和图不算重新设计；助手重写关键帧算，撤销回去又是待更新', () => {
    const s = started()
    owner(s, [{ op: 'update_panel', id: 'hub1', visual: '浅底' }])
    owner(s, [{ op: 'set_text', id: 'hub1_s1', node: 0, was: '中枢', text: '大脑' }])
    expect(design(s)?.status).toBe('stale')
    agent(s, [{ op: 'update_shot', id: 'hub1_s1', html: '<p>大脑</p>' }])
    expect(design(s)?.status).toBe('designed')
    agent(s, [{ op: 'update_shot', id: 'hub1_s1', html: '' }])
    expect(design(s)?.status).toBe('rough')
    owner(s, [{ op: 'update_panel', id: 'hub2', visual: '浅底' }])
    s.service.undo('')
    expect(design(s, 'hub2')?.status).toBe('designed')
  })

  it('退回一版连设计时的内容一起退', () => {
    const s = started()
    const first = panelOf(s, 'hub1').version
    owner(s, [{ op: 'update_panel', id: 'hub1', visual: '浅底' }])
    expect(design(s)?.status).toBe('stale')
    expect(s.service.revert('', 'hub1', first, panelOf(s, 'hub1').version)).toMatchObject({ ok: true })
    expect(design(s)?.status).toBe('designed')
  })

  it('过渡跟着镜头存，改了告诉助手；设计时的内容不当成改动告诉助手', () => {
    const s = started()
    owner(s, [{ op: 'update_shot', id: 'hub1_s1', transition: '叠化，跟着「一边」' }])
    expect(shotOf(s, 'hub1_s1').transition).toBe('叠化，跟着「一边」')
    const text = s.service.state('').owner.context?.text ?? ''
    expect(text).toContain('第 1 条的第 1 个镜头 1.1（镜头 ID hub1_s1）：和下一个镜头怎么接')
    expect(text).not.toContain('designBasis')
  })
})

describe('每个镜头做没做、跟没跟上', () => {
  const mark = (s: ReturnType<typeof setup>, version = shotOf(s, 'hub1_s1').picture) =>
    s.service.agentWrite([{ op: 'mark_built', id: 'hub1_s1', version }])
  const builds = (s: ReturnType<typeof setup>) => {
    const build = s.service.state('').panels[0]?.shots[0]?.build
    return build ? [{ status: build.status, changes: build.changes }] : []
  }

  it('每个镜头一个标记；标的不是现在这一版就不标；别的一条改了不算', () => {
    const s = started()
    const seen = shotOf(s, 'hub1_s1').picture
    expect(mark(s)).toMatchObject({ ok: true })
    owner(s, [{ op: 'update_shot', id: 'hub2_s1', html: '<p>别的</p>' }])
    expect(builds(s)).toEqual([{ status: 'built', changes: [] }])
    owner(s, [{ op: 'update_shot', id: 'hub1_s1', html: '<p>换了</p>' }])
    expect(builds(s)).toEqual([{ status: 'stale', changes: ['画面稿'] }])
    expect(mark(s, seen)).toMatchObject({ ok: false, error: expect.stringContaining('又改过') })
    expect(mark(s)).toMatchObject({ ok: true })
    expect(builds(s)).toEqual([{ status: 'built', changes: [] }])
    expect(s.service.board.builds).toHaveLength(1)
  })

  it('口播、画面描述、怎么动、过渡、关键帧、风格、素材改了算待更新，看得到改了哪几处；只改备注、名字不算', () => {
    const s = started()
    mark(s)
    owner(s, [{ op: 'update_panel', id: 'hub1', notes: '备注', name: '换个名字' }])
    expect(builds(s)?.[0]).toMatchObject({ status: 'built' })
    owner(s, [
      { op: 'update_panel', id: 'hub1', lines: ['改短'], visual: '写了', materials: [{ what: '录一段' }] },
      {
        op: 'update_shot',
        id: 'hub1_s1',
        lines: ['改短'],
        motion: '换了',
        transition: '叠化',
        html: '<p>x</p>',
      },
      { op: 'update_board', style: { styleIds: [], notes: '白底' } },
    ])
    expect(builds(s)?.[0]).toMatchObject({
      status: 'stale',
      changes: ['口播', '画面描述', '怎么动', '过渡', '画面稿', '风格', '素材'],
    })
  })

  it('粗分镜上合起来：镜头都做了是已制作，有一个没做或待更新写明是哪个', () => {
    const s = started()
    agent(s, [
      { op: 'update_shot', id: 'hub1_s1', lines: [] },
      { op: 'add_shots', panel: 'hub1', shots: [{ id: 'hub1_s2', lines: ['hub1_1'] }] },
    ])
    mark(s)
    const panel = () => s.service.state('').panels[0]?.build
    expect(panel()).toMatchObject({ status: 'stale', changes: ['镜头 1.2未制作'] })
    s.service.agentWrite([{ op: 'mark_built', id: 'hub1_s2', version: shotOf(s, 'hub1_s2').picture }])
    expect(panel()).toMatchObject({ status: 'built', changes: [] })
  })

  it('改了又撤销回去，又是已制作', () => {
    const s = started()
    mark(s)
    owner(s, [{ op: 'update_shot', id: 'hub1_s1', motion: 'x' }])
    s.service.undo('')
    expect(builds(s)?.[0]).toMatchObject({ status: 'built' })
  })

  it('一次标几个，有一个又改过就都不标', () => {
    const s = started()
    const picture = (id: string) => {
      const found = s.service.findShot(id)
      return found ? s.service.pictureOf(s.service.board, found.panel, found.shot) : ''
    }
    const marks = [
      { id: 'hub1_s1', picture: picture('hub1_s1') },
      { id: 'hub2_s1', picture: picture('hub2_s1') },
    ]
    owner(s, [{ op: 'update_shot', id: 'hub2_s1', motion: '改了' }])
    expect(s.service.markBuilt(marks, null)).toMatchObject({ ok: false })
    expect(s.service.board.builds).toEqual([])
    marks[1] = { id: 'hub2_s1', picture: picture('hub2_s1') }
    expect(s.service.markBuilt(marks, null)).toMatchObject({ ok: true })
    expect(s.service.board.builds.map((build) => build.shot)).toEqual(['hub1_s1', 'hub2_s1'])
  })

  describe('叠的风格', () => {
    async function builtStack() {
      const s = started()
      s.host.addStyle(STYLE_A, '杂志', '深底').addStyle(STYLE_B, '白纸', '白底').addStyle(STYLE_C, '品牌', '红标', true)
      owner(s, [
        { op: 'update_board', style: { main: STYLE_A, styleIds: [STYLE_C], notes: '别闪' } },
        { op: 'update_panel', id: 'hub1', style: { styleIds: [STYLE_B], notes: '讲录屏' } },
      ])
      await s.service.whenIdle()
      mark(s)
      expect(builds(s)?.[0]).toMatchObject({ status: 'built' })
      return s
    }
    const status = (s: ReturnType<typeof setup>) => builds(s)?.[0]?.status
    const boardStyle = (styleIds: string[], notes = '别闪', main: string | null = STYLE_A) => ({
      op: 'update_board',
      style: { main, styleIds, notes },
    })
    const panelStyle = (styleIds: string[], notes = '讲录屏') => ({
      op: 'update_panel',
      id: 'hub1',
      style: { styleIds, notes },
    })
    const picture = (s: ReturnType<typeof setup>) => {
      const found = s.service.findShot('hub1_s1')
      return found ? s.service.pictureOf(s.service.board, found.panel, found.shot) : ''
    }

    it('换主风格、另挂的长相加去换、改品牌、改描述都算待更新，写得出旧的和新的层', async () => {
      for (const op of [
        boardStyle([STYLE_C], '别闪', null),
        boardStyle([STYLE_C], '别闪', STYLE_B),
        boardStyle([]),
        boardStyle([STYLE_C], '可以闪'),
        panelStyle([STYLE_B], '不讲录屏'),
        panelStyle([]),
        panelStyle([STYLE_B, STYLE_C]),
      ]) {
        const s = await builtStack()
        owner(s, [op])
        expect(builds(s)?.[0]).toMatchObject({ status: 'stale', changes: ['风格'] })
      }
      const s = await builtStack()
      owner(s, [panelStyle([STYLE_B, STYLE_A])])
      mark(s)
      owner(s, [panelStyle([STYLE_A, STYLE_B])])
      const build = s.service.state('').panels[0]?.shots[0]?.build
      expect(build?.details[0]).toContain('长相 白纸（本条），长相 杂志（本条）')
      expect(build?.details[0]).toContain('→ 品牌风格 品牌（整份），本条的描述「讲录屏」，长相 杂志（本条）')
      const swapped = await builtStack()
      owner(swapped, [boardStyle([STYLE_C], '别闪', null)])
      expect(swapped.service.state('').panels[0]?.shots[0]?.build?.details[0]).toContain(
        '整份的描述「别闪」，主风格 杂志（整份） → ',
      )
    })

    it('层没变的改法不算：说不用主风格的记号、整份挂上这一条已另挂的那条', async () => {
      const s = await builtStack()
      owner(s, [boardStyle([STYLE_C, STYLE_B])])
      expect(status(s)).toBe('built')
      owner(s, [{ op: 'update_board', style: { main: STYLE_A, noMain: false, styleIds: [STYLE_C], notes: '别闪' } }])
      expect(status(s)).toBe('built')
    })

    it('改品牌标记算，只改库里长相的字不算', async () => {
      const s = await builtStack()
      s.host.addStyle(STYLE_A, '杂志', '深底，一个强调色')
      await s.service.refreshStyles()
      expect(status(s)).toBe('built')
      s.host.addStyle(STYLE_A, '杂志', '深底', true)
      await s.service.refreshStyles()
      expect(builds(s)?.[0]).toMatchObject({ status: 'stale', changes: ['风格'] })
      expect(s.service.builds().builds[0]?.version).not.toBe(s.service.builds().builds[0]?.builtVersion)
    })

    it('取不到风格插件时不因此标待更新；取不到时标的，取到了也不算', async () => {
      const s = await builtStack()
      s.host.stylesDown = true
      await s.service.refreshStyles()
      expect(status(s)).toBe('built')
      mark(s)
      s.host.stylesDown = false
      await s.service.refreshStyles()
      expect(status(s)).toBe('built')
      owner(s, [panelStyle([])])
      expect(status(s)).toBe('stale')
    })

    it('做的时候层变了就不标，哪怕分镜没改', async () => {
      const s = await builtStack()
      const seen = picture(s)
      s.host.addStyle(STYLE_A, '杂志', '深底', true)
      await s.service.refreshStyles()
      expect(s.service.markBuilt([{ id: 'hub1_s1', picture: seen }], null)).toMatchObject({
        ok: false,
        error: expect.stringContaining('叠的风格'),
      })
      expect(s.service.markBuilt([{ id: 'hub1_s1', picture: picture(s) }], null)).toMatchObject({
        ok: true,
      })
    })
  })

  it('标记已制作只能由助手做；给剪辑的列出做到哪一版', () => {
    const s = started()
    expect(s.service.write('', [{ op: 'mark_built', id: 'hub1_s1', version: 1 }], 'x')).toMatchObject({
      ok: false,
    })
    mark(s)
    const [build] = s.service.builds().builds
    expect(build).toMatchObject({ shot: 'hub1_s1' })
    expect(build?.version).toBe(build?.builtVersion)
    owner(s, [{ op: 'update_shot', id: 'hub1_s1', motion: 'x' }])
    const [after] = s.service.builds().builds
    expect(after?.version).not.toBe(after?.builtVersion)
    expect(after?.content).not.toBe(build?.content)
  })
})
