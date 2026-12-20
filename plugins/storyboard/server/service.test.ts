import { styleIdsUsed, TURN_ID_HEADER, TURN_THREAD_HEADER } from '@dfs/contracts'
import { ASSET_A, cleanTempDirs, tempDir, writeFile } from '@dfs/plugin-server/testing'
import { agentTurnOf } from '@dfs/plugin-server/turns'
import { afterEach, describe, expect, it } from 'vitest'
import { DB_FILE, openDatabase } from './db.ts'
import { agent, FakeHost, HUB, owner, panelOf, STYLE_A, STYLE_B, STYLE_C, STYLE_D, setup } from './testing.ts'

afterEach(cleanTempDirs)

const TURN = { threadId: 't1', turnId: 'u1' }

function started() {
  const s = setup()
  agent(s, [structuredClone(HUB)])
  return s
}

describe('一份分镜', () => {
  it('没有视频项目、没有项目清单也能写，存在库里，重新打开还在，别的项目看不到', () => {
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
    const { version } = panelOf(b, 'hub1')
    agent(a, [{ op: 'update_panel', id: 'hub1', version, visual: '先改' }])
    expect(b.service.write('', [{ op: 'update_panel', id: 'hub1', version, visual: '后改' }], 'x')).toMatchObject({
      ok: false,
      conflict: true,
    })
    expect(panelOf(b, 'hub1').visual).toBe('先改')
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
      error: expect.stringContaining('已存在'),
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
})

describe('撤销', () => {
  it('撤销负责人最近一次；助手改了同一条的别的字段不影响，改了同一处就不撤', () => {
    const s = started()
    owner(s, [{ op: 'update_panel', id: 'hub1', visual: '负责人写的' }], '改了画面描述')
    expect(s.service.state('').owner.undo).toEqual({ label: '改了画面描述' })
    agent(s, [{ op: 'update_panel', id: 'hub1', notes: '助手写的' }])
    expect(s.service.undo('')).toMatchObject({ ok: true })
    expect(panelOf(s, 'hub1')).toMatchObject({ visual: '深底点阵', notes: '助手写的' })
    expect(s.service.undo('')).toMatchObject({ ok: false })
    owner(s, [{ op: 'update_panel', id: 'hub1', visual: '又改' }])
    agent(s, [{ op: 'update_panel', id: 'hub1', visual: '助手又改' }])
    expect(s.service.undo('')).toMatchObject({ ok: false, conflict: true })
    expect(panelOf(s, 'hub1').visual).toBe('助手又改')
  })

  it('删掉的分镜撤销回来，连顺序；期间别人加的留着', () => {
    const s = started()
    agent(s, [{ op: 'add_panels', panels: [{ id: 'b' }] }])
    owner(s, [{ op: 'remove_panel', id: 'hub1' }])
    agent(s, [{ op: 'add_panels', panels: [{ id: 'c' }] }])
    expect(s.service.undo('')).toMatchObject({ ok: true })
    expect(s.service.board.panels.map((panel) => panel.id)).toEqual(['hub1', 'hub2', 'b', 'c'])
    expect(panelOf(s, 'hub1').visual).toBe('深底点阵')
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
    const first = panelOf(s, 'hub1').version
    agent(s, [{ op: 'update_panel', id: 'hub1', visual: '新的' }])
    agent(s, [{ op: 'update_panel', id: 'hub2', notes: '别的一条' }])
    expect(s.service.versions('hub1').map((version) => [version.version === first, version.by])).toEqual([
      [true, 'agent'],
      [false, 'agent'],
    ])
    expect(s.service.versions('hub1')[0]?.text).toContain('深底点阵')
    const { version } = panelOf(s, 'hub1')
    expect(s.service.revert('', 'hub1', first, version)).toMatchObject({ ok: true })
    expect(panelOf(s, 'hub1').visual).toBe('深底点阵')
    expect(s.service.versions('hub1')).toHaveLength(3)
    expect(s.service.revert('', 'hub1', first, version)).toMatchObject({ ok: false, conflict: true })
    owner(s, [{ op: 'update_panel', id: 'hub2', notes: '再改' }])
    expect(s.service.versions('hub2')).toHaveLength(3)
  })
})

describe('撤销一轮', () => {
  const ask = (s: ReturnType<typeof setup>, action: 'check' | 'apply', confirmed = false) =>
    s.service.turnUndo({ ...TURN, action, confirmed })

  it('别的工作台的远程会话按它的线程记这一轮，和本机同名轮次分开，能撤', () => {
    const remote = agentTurnOf(
      new Headers({ [TURN_THREAD_HEADER]: 'remote:peer_x:thr_y', [TURN_ID_HEADER]: TURN.turnId }),
    )
    expect(remote).toEqual({ threadId: 'remote:peer_x:thr_y', turnId: TURN.turnId })
    if (!remote) return
    const s = started()
    agent(s, [{ op: 'update_panel', id: 'hub1', visual: '远程改的' }], remote)
    expect(s.service.turnUndo({ ...TURN, action: 'check', confirmed: false })).toMatchObject({ changed: false })
    expect(s.service.turnUndo({ ...remote, action: 'apply', confirmed: false })).toMatchObject({
      ok: true,
      undone: true,
    })
    expect(panelOf(s, 'hub1').visual).toBe('深底点阵')
  })

  it('这一轮加的、改的一起撤，没改过的不算', () => {
    const s = started()
    expect(ask(s, 'check')).toMatchObject({ changed: false, files: [] })
    agent(s, [{ op: 'update_panel', id: 'hub1', visual: '一' }], TURN)
    agent(s, [{ op: 'update_panel', id: 'hub1', visual: '二' }], TURN)
    agent(s, [{ op: 'add_panels', panels: [{ id: 'new', name: '新的' }] }], TURN)
    const checked = ask(s, 'check')
    expect(checked).toMatchObject({ changed: true, conflicts: [] })
    expect(checked.items).toHaveLength(2)
    expect(ask(s, 'apply')).toMatchObject({ ok: true, undone: true })
    expect(panelOf(s, 'hub1').visual).toBe('深底点阵')
    expect(s.service.board.panels.map((panel) => panel.id)).toEqual(['hub1', 'hub2'])
    expect(ask(s, 'check')).toMatchObject({ changed: false })
  })
  it('这一轮之后又改过同一处的先问，改了别处的留着', () => {
    const s = started()
    agent(s, [{ op: 'update_panel', id: 'hub1', visual: '一' }], TURN)
    owner(s, [{ op: 'update_panel', id: 'hub1', notes: '负责人写的' }])
    expect(ask(s, 'check')).toMatchObject({ changed: true, conflicts: [] })
    owner(s, [{ op: 'update_panel', id: 'hub1', visual: '负责人的' }])
    expect(ask(s, 'check').conflicts).toHaveLength(1)
    expect(ask(s, 'apply')).toMatchObject({ ok: false, undone: false })
    expect(ask(s, 'apply', true)).toMatchObject({ ok: true, undone: true })
    expect(panelOf(s, 'hub1')).toMatchObject({ visual: '深底点阵', notes: '负责人写的' })
  })
  it('两次写入之间被负责人改过也要问', () => {
    const s = started()
    agent(s, [{ op: 'update_panel', id: 'hub1', visual: '一' }], TURN)
    owner(s, [{ op: 'update_panel', id: 'hub1', visual: '负责人的' }])
    agent(s, [{ op: 'update_panel', id: 'hub1', visual: '二' }], TURN)
    expect(ask(s, 'check').conflicts).toHaveLength(1)
  })
  it('这一轮删掉的分镜撤销回来；期间原句写进了别的分镜就撤不了', () => {
    const s = started()
    const before = structuredClone(panelOf(s, 'hub1'))
    agent(s, [{ op: 'remove_panel', id: 'hub1' }], TURN)
    expect(ask(s, 'check')).toMatchObject({ items: ['分镜 hub1（本轮删除）'] })
    const [line] = before.lines
    owner(s, [{ op: 'add_panels', panels: [{ id: 'other', lines: [line] }] }])
    expect(ask(s, 'apply', true)).toMatchObject({ ok: false, blocked: expect.stringContaining(line?.id ?? '') })
    owner(s, [{ op: 'remove_panel', id: 'other' }])
    expect(ask(s, 'apply', true)).toMatchObject({ ok: true, undone: true })
    expect(panelOf(s, 'hub1')).toEqual(before)
  })
})

describe('用过的编号', () => {
  const ids = (s: ReturnType<typeof setup>) => s.service.board.panels.map((panel) => panel.id)
  const item = (s: ReturnType<typeof setup>, id: string) => s.service.state('').panels.find((panel) => panel.id === id)

  it('删过的编号不再自动起，重开也一样；新分镜的未读里没有别的分镜的内容', () => {
    const file = `${tempDir()}/${DB_FILE}`
    const db = openDatabase(file)
    const s = setup({ db })
    owner(s, [{ op: 'add_panels', panels: [{ name: '临时', lines: ['临时口播'], materials: [{ what: '临时图' }] }] }])
    owner(s, [{ op: 'update_panel', id: 'p1', notes: '临时备注' }])
    owner(s, [{ op: 'remove_panel', id: 'p1' }])
    agent(s, [{ op: 'add_panels', panels: [{ name: '新的', lines: ['新口播'], materials: [{ what: '新图' }] }] }])
    expect(panelOf(s, 'p2')).toMatchObject({ lines: [{ id: 'p2_1' }], materials: [{ id: 'm2' }] })
    expect(item(s, 'p2')?.unread).toEqual({ added: true, known: true, changes: [] })
    expect(s.service.versions('p2')).toHaveLength(1)
    owner(s, [{ op: 'remove_panel', id: 'p2' }])
    db.close()
    const again = setup({ db: openDatabase(file) })
    owner(again, [{ op: 'add_panels', panels: [{}] }])
    expect(ids(again)).toEqual(['p3'])
  })

  it('写进来一个删过的分镜编号不收，整组不写', () => {
    const s = started()
    owner(s, [{ op: 'remove_panel', id: 'hub1' }])
    for (const result of [
      s.service.agentWrite([{ op: 'add_panels', panels: [{ id: 'hub1' }] }]),
      s.service.write('', [{ op: 'add_panels', panels: [{ id: 'fine' }, { id: 'hub1' }] }], '加'),
    ])
      expect(result).toMatchObject({ ok: false, error: 'ID hub1 用过，换一个或不写' })
    expect(ids(s)).toEqual(['hub2'])
  })

  it('同一组里先删后加也不接用', () => {
    const s = started()
    expect(
      s.service.agentWrite([
        { op: 'remove_panel', id: 'hub1' },
        { op: 'add_panels', panels: [{ id: 'hub1' }] },
      ]),
    ).toMatchObject({ ok: false })
  })

  it('删过的句子和素材编号只收原来那一句、那一个；原句重新写进同一个分镜用回原编号', () => {
    const s = setup()
    agent(s, [{ op: 'add_panels', panels: [{ id: 'a', lines: ['一', '二'], materials: [{ what: '截图' }] }] }])
    agent(s, [{ op: 'update_panel', id: 'a', lines: ['一'], materials: [] }])
    const add = (panel: object) => s.service.agentWrite([{ op: 'add_panels', panels: [panel] }])
    expect(add({ lines: [{ id: 'a_2', text: '别的' }] })).toMatchObject({
      ok: false,
      error: expect.stringContaining('a_2'),
    })
    expect(add({ materials: [{ id: 'm1', what: '别的' }] })).toMatchObject({
      ok: false,
      error: expect.stringContaining('m1'),
    })
    agent(s, [{ op: 'update_panel', id: 'a', lines: ['一', '三'] }])
    expect(panelOf(s, 'a').lines[1]?.id).toBe('a_3')
    agent(s, [{ op: 'update_panel', id: 'a', lines: ['一'] }])
    agent(s, [{ op: 'update_panel', id: 'a', lines: ['一', '二'] }])
    expect(panelOf(s, 'a').lines[1]?.id).toBe('a_2')
    agent(s, [{ op: 'update_panel', id: 'a', lines: ['一'] }])
    agent(s, [
      {
        op: 'add_panels',
        panels: [{ id: 'b', lines: [{ id: 'a_2', text: '二' }], materials: [{ id: 'm1', what: '截图' }] }],
      },
    ])
    expect(panelOf(s, 'b')).toMatchObject({ lines: [{ id: 'a_2' }], materials: [{ id: 'm1' }] })
  })

  it('挪到新分镜时改了字被拒；照提示先写回原句、原素材再改，编号都留着', () => {
    const s = setup()
    agent(s, [{ op: 'add_panels', panels: [{ id: 'a', lines: ['第一句', '第二句'], materials: [{ what: '截图' }] }] }])
    agent(s, [{ op: 'update_panel', id: 'a', lines: ['第一句'], materials: [] }])
    const add = (panel: object) => s.service.agentWrite([{ op: 'add_panels', panels: [{ id: 'b', ...panel }] }])
    expect(add({ lines: [{ id: 'a_2', text: '第二句改' }] })).toMatchObject({
      ok: false,
      error: expect.stringContaining('先带 ID 原样写回原句，写成后再改字'),
    })
    expect(add({ materials: [{ id: 'm1', what: '截图改' }] })).toMatchObject({
      ok: false,
      error: expect.stringContaining('先带 ID 原样写回原素材，写成后再改'),
    })
    expect(add({ lines: [{ id: 'a_2', text: '第二句' }], materials: [{ id: 'm1', what: '截图' }] })).toMatchObject({
      ok: true,
    })
    agent(s, [
      {
        op: 'update_panel',
        id: 'b',
        lines: [{ id: 'a_2', text: '第二句改' }],
        materials: [{ id: 'm1', what: '截图改' }],
      },
    ])
    expect(panelOf(s, 'b')).toMatchObject({
      lines: [{ id: 'a_2', text: '第二句改' }],
      materials: [{ id: 'm1', what: '截图改' }],
    })
    expect(s.service.brief().panels.map((panel) => panel.lines.map((line) => line.id))).toEqual([['a_1'], ['a_2']])
  })

  it('撤销删除把编号、备注、历史和已读未读还给原来的分镜', () => {
    const s = started()
    owner(s, [{ op: 'update_panel', id: 'hub1', notes: '我的备注' }])
    s.service.see('', null)
    agent(s, [{ op: 'update_panel', id: 'hub2', visual: '没看过的' }])
    const before = structuredClone(s.service.board.panels)
    const unread = item(s, 'hub2')?.unread
    for (const id of ['hub1', 'hub2']) {
      const count = s.service.versions(id).length
      owner(s, [{ op: 'remove_panel', id }], '删')
      agent(s, [{ op: 'add_panels', panels: [{ name: '新的' }] }], TURN)
      expect(s.service.undo('')).toMatchObject({ ok: true })
      expect(s.service.versions(id)).toHaveLength(count)
    }
    expect(s.service.turnUndo({ ...TURN, action: 'apply', confirmed: true })).toMatchObject({ undone: true })
    expect(s.service.board.panels).toEqual(before)
    expect(item(s, 'hub1')?.unread).toBeNull()
    expect(item(s, 'hub2')?.unread).toEqual(unread)
  })

  it('旧库打开时从现有记录认出删过的编号，内容不变', () => {
    const file = `${tempDir()}/${DB_FILE}`
    const db = openDatabase(file)
    const s = setup({ db })
    owner(s, [{ op: 'add_panels', panels: [{ lines: ['一'], materials: [{ what: '图' }] }, { name: '留着' }] }])
    owner(s, [{ op: 'remove_panel', id: 'p1' }])
    const board = structuredClone(s.service.board)
    db.exec('DROP TABLE used_ids; PRAGMA user_version = 6')
    db.close()
    const opened = openDatabase(file)
    const again = setup({ db: opened })
    expect(again.service.board).toEqual(board)
    const used = again.service.usedIds()
    expect([...used.panel.keys(), ...used.line.keys(), ...used.material.keys()]).toEqual(['p1', 'p2', 'p1_1', 'm1'])
    owner(again, [{ op: 'add_panels', panels: [{ materials: [{ what: '新图' }] }] }])
    expect(again.service.board.panels.at(-1)).toMatchObject({ id: 'p3', materials: [{ id: 'm2' }] })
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
    owner(s, [{ op: 'update_panel', id: 'hub1', notes: '白底' }])
    const { context, through } = s.service.state('').owner
    expect(context?.text).toContain(
      '第 1 个分镜 hub1「神经中枢」：口播 「这个对话框已经变成了一个神经中枢」 → 「改好了」',
    )
    expect(context?.text).not.toContain('第一次改')
    expect(context?.text).toContain('「白底」')
    expect(context?.summary).toBe('分镜里改了 hub1')
    s.service.sent('', through)
    expect(s.service.state('').owner.context).toBeNull()
  })

  it('加一条只写新加了，不另写顺序；换了顺序才写', () => {
    const s = started()
    owner(s, [{ op: 'add_panels', panels: [{ id: 'b', name: '新的' }] }])
    const context = () => s.service.state('').owner.context
    expect(context()?.text).toMatch(/\n- 新加了第 3 个分镜 b「新的」$/)
    expect(context()?.summary).toBe('分镜里改了 b')
    s.service.sent('', s.service.state('').owner.through)
    owner(s, [{ op: 'move_panel', id: 'b', after: null }])
    expect(context()?.text).toContain('整份：分镜的顺序换了')
  })

  it('改了又撤销，只剩"撤销了"', () => {
    const s = started()
    owner(s, [{ op: 'update_panel', id: 'hub1', notes: 'x' }], '改了备注')
    s.service.undo('')
    expect(s.service.state('').owner.context?.text).toContain('已撤销：改了备注')
  })
})

describe('素材', () => {
  it('还没有的列得出来，关联上以后换成真的；几条里同一个 id 的一起关联', async () => {
    const s = started()
    const talk = [{ id: 'talk', what: '录一段提问' }]
    agent(s, [
      { op: 'update_panel', id: 'hub1', materials: talk },
      { op: 'update_panel', id: 'hub2', materials: talk },
    ])
    expect(s.service.state('').panels[0]?.materials[0]).toMatchObject({ ref: null, state: null })
    s.host.library.addAsset(ASSET_A, '提问录屏')
    owner(s, [{ op: 'link_material', id: 'talk', ref: { kind: 'asset', assetId: ASSET_A } }])
    await s.service.whenIdle()
    const after = s.service.state('').panels
    expect(after.map((panel) => panel.materials[0]?.state)).toMatchObject([
      { label: '提问录屏', missing: null },
      { label: '提问录屏', missing: null },
    ])
    owner(s, [{ op: 'link_material', id: 'talk', panel: 'hub2', ref: null }])
    expect(s.service.state('').panels.map((panel) => panel.materials[0]?.ref?.kind ?? null)).toEqual(['asset', null])
  })
  it('关联的素材不在了写明缺哪个；换一个时整份跟着换', async () => {
    const s = started()
    writeFile(s.dir, 'a.png', 'x')
    s.host.library.addAsset(ASSET_A, '大衣')
    agent(s, [
      {
        op: 'update_panel',
        id: 'hub1',
        materials: [
          { id: 'a', what: '图', ref: { kind: 'file', path: 'a.png' } },
          { id: 'b', what: '大衣', ref: { kind: 'asset', assetId: ASSET_A } },
        ],
      },
      {
        op: 'update_panel',
        id: 'hub2',
        materials: [{ id: 'c', what: '没了', ref: { kind: 'file', path: 'gone.png' } }],
      },
    ])
    await s.service.whenIdle()
    s.host.library.assets.clear()
    await s.service.refreshAssets()
    expect(
      s.service.state('').panels.map((panel) => panel.materials.map((material) => material.state?.missing)),
    ).toEqual([[null, '素材库中已删除：大衣'], ['项目中不存在：gone.png']])
    owner(s, [{ op: 'replace_ref', from: 'project:gone.png', to: 'project:a.png' }])
    expect(panelOf(s, 'hub2').materials[0]?.ref).toEqual({ kind: 'file', path: 'a.png' })
  })
  it('素材库连不上时不当成没有了', async () => {
    const host = new FakeHost()
    host.library.down = true
    const s = setup({ host })
    agent(s, [
      {
        op: 'add_panels',
        panels: [{ id: 'a1', materials: [{ id: 'm', what: '图', ref: { kind: 'asset', assetId: ASSET_A } }] }],
      },
    ])
    await s.service.whenIdle()
    const state = s.service.state('')
    expect(state.libraryError).toContain('无法连接素材库')
    expect(state.panels[0]?.materials[0]?.state?.missing).toBeNull()
  })
})

describe('叠好的风格', () => {
  const layers = (s: ReturnType<typeof setup>) =>
    s.service
      .layerViews(s.service.board)
      .map((layer) =>
        layer.kind === 'notes' ? layer.notes : `${layer.style.name} ${layer.style.look} ${layer.style.brand}`,
      )

  async function stacked() {
    const s = started()
    s.host.addStyle(STYLE_A, '杂志', '深底').addStyle(STYLE_B, '白纸', '白底').addStyle(STYLE_C, '品牌', '红标', true)
    owner(s, [{ op: 'update_board', style: { main: STYLE_A, styleIds: [STYLE_C], notes: '别闪' } }])
    await s.service.whenIdle()
    return s
  }

  it('从高到低三层：品牌风格、整份的风格描述、主风格', async () => {
    const s = await stacked()
    expect(layers(s)).toEqual(['品牌 红标 true', '别闪', '杂志 深底 false'])
    expect(styleIdsUsed(s.service.board)).toEqual([STYLE_C, STYLE_A])
    expect(s.service.state('').layers).toHaveLength(3)
  })

  it('一条分镜不能另挂风格', async () => {
    const s = await stacked()
    expect(
      s.service.write('', [{ op: 'update_panel', id: 'hub1', style: { styleIds: [STYLE_B] } }], '挂'),
    ).toMatchObject({ ok: true })
    expect(panelOf(s, 'hub1')).not.toHaveProperty('style')
    expect(styleIdsUsed(s.service.board)).toEqual([STYLE_C, STYLE_A])
  })
  it('库里改了标记、长相，重取以后跟着变；没变不推', async () => {
    const s = await stacked()
    const { stamp } = s.service
    await s.service.refreshStyles()
    expect(s.service.stamp).toBe(stamp)
    s.host.addStyle(STYLE_C, '品牌', '纯红标', true)
    await s.service.refreshStyles()
    expect(s.service.stamp).toBeGreaterThan(stamp)
    expect(layers(s)[0]).toBe('品牌 纯红标 true')
  })

  it('整理中的风格不能挑成主风格、不能挂成品牌：负责人和助手都写不进去，写明还在整理', async () => {
    const s = await stacked()
    s.host.curating.set(STYLE_D, '新导入的')
    await s.service.learnStyles([STYLE_D])
    expect(s.service.style(STYLE_D)).toMatchObject({ curating: true, problem: expect.stringContaining('整理中') })
    const owned = s.service.write('', [{ op: 'update_board', style: { styleIds: [STYLE_C, STYLE_D] } }], '挂风格')
    expect(owned).toMatchObject({ ok: false, error: expect.stringContaining('「新导入的」还在整理中') })
    const agent = s.service.agentWrite([{ op: 'update_board', style: { main: STYLE_D } }])
    expect(agent).toMatchObject({ ok: false, error: expect.stringContaining('整理完才能挑成主风格') })
    expect(styleIdsUsed(s.service.board)).toEqual([STYLE_C, STYLE_A])
  })
  it('删了的照样按 ID 读、照样成层', async () => {
    const s = await stacked()
    const style = s.host.styles.get(STYLE_C)
    if (style) style.deleted = true
    await s.service.refreshStyles()
    expect(layers(s)[0]).toBe('品牌 红标 true')
    expect(s.service.state('').styles[STYLE_C]).toMatchObject({ deleted: true, problem: null })
  })

  it('风格插件不在时按 ID 列出来，写明取不到，分镜照常能改', async () => {
    const s = await stacked()
    s.host.stylesDown = true
    await s.service.refreshStyles()
    expect(layers(s)).toEqual(['品牌 null null', '别闪', '杂志 null null'])
    expect(s.service.style(STYLE_C)).toMatchObject({ brand: null, problem: expect.stringContaining('无法连接风格库') })
    owner(s, [{ op: 'update_panel', id: 'hub1', notes: '照常' }])
    expect(await s.service.listStyles()).toMatchObject({ ok: false, styles: [] })
  })
  it('存成库里新的一条，不带封面', async () => {
    const s = started()
    expect(await s.service.saveStyle('我的风格', '深底，别闪')).toMatchObject({
      ok: true,
      style: { id: STYLE_B, name: '我的风格', cover: false },
    })
  })
})

describe('未读', () => {
  const unread = (s: ReturnType<typeof setup>) =>
    s.service
      .state('')
      .panels.filter((item) => item.unread)
      .map((item) => item.id)
  const viewOf = (s: ReturnType<typeof setup>, id: string) => s.service.state('').panels.find((item) => item.id === id)

  it('助手新加的算未读；标成已读后，助手再改写出改了哪几格和改前改后', () => {
    const s = started()
    expect(unread(s)).toEqual(['hub1', 'hub2'])
    expect(viewOf(s, 'hub1')?.unread).toEqual({ added: true, known: true, changes: [] })
    s.service.see('', null)
    expect(unread(s)).toEqual([])
    agent(s, [
      { op: 'update_panel', id: 'hub1', lines: ['短一点的口播'], notes: '慢一点' },
      { op: 'update_panel', id: 'hub2', visual: '换了' },
    ])
    expect(unread(s)).toEqual(['hub1', 'hub2'])
    expect(viewOf(s, 'hub1')?.unread).toEqual({
      added: false,
      known: true,
      changes: [
        { field: 'voice', before: '这个对话框已经变成了一个神经中枢', after: '短一点的口播' },
        { field: 'notes', before: '', after: '慢一点' },
      ],
    })
    expect(viewOf(s, 'hub2')?.unread?.changes.map((change) => change.field)).toEqual(['visual'])
    s.service.see('', ['hub1'])
    expect(unread(s)).toEqual(['hub2'])
  })

  it('负责人自己改的不算，改了助手刚改的那条也算看过；撤销助手那一轮后那几条已读', () => {
    const s = started()
    s.service.see('', null)
    owner(s, [{ op: 'update_panel', id: 'hub2', notes: '我改的' }])
    expect(unread(s)).toEqual([])
    agent(s, [{ op: 'update_panel', id: 'hub1', notes: '助手改的' }], TURN)
    agent(s, [{ op: 'update_panel', id: 'hub2', visual: '助手改的' }], TURN)
    expect(unread(s)).toEqual(['hub1', 'hub2'])
    owner(s, [{ op: 'update_panel', id: 'hub1', visual: '我又改' }])
    expect(unread(s)).toEqual(['hub2'])
    s.service.turnUndo({ ...TURN, action: 'apply', confirmed: true })
    expect(unread(s)).toEqual([])
  })

  it('看过的那一版不在历史里时只标未读、不列字段；换个进程打开还是已读', () => {
    const db = openDatabase(`${tempDir()}/${DB_FILE}`)
    const s = setup({ db })
    agent(s, [structuredClone(HUB)])
    s.service.see('', ['hub1'])
    db.prepare('DELETE FROM panel_versions').run()
    agent(s, [{ op: 'update_panel', id: 'hub1', notes: '改' }])
    expect(viewOf(s, 'hub1')?.unread).toEqual({ added: false, known: false, changes: [] })
    s.service.see('', ['hub2'])
    expect(unread(setup({ db }))).toEqual(['hub1'])
  })

  it('上线时库里已有的分镜都算看过', () => {
    const file = `${tempDir()}/${DB_FILE}`
    const db = openDatabase(file)
    agent(setup({ db }), [structuredClone(HUB)])
    db.exec('DELETE FROM panel_seen')
    db.exec('PRAGMA user_version = 5')
    db.close()
    expect(unread(setup({ db: openDatabase(file) }))).toEqual([])
  })
})
