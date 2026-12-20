import { DatabaseSync } from 'node:sqlite'
import { openSeams, Storyboard } from '@dfs/contracts'
import { cleanTempDirs, tempDir } from '@dfs/plugin-server/testing'
import { afterEach, describe, expect, it } from 'vitest'
import { DB_FILE, openDatabase, Store } from './db.ts'
import { planMigration, planProject, readStyles, writeShotList, writeStoryboard } from './storyboard-migration.ts'

afterEach(cleanTempDirs)

const P1 = 'prj_01JBQ7Z8J3X6V2M4N5P6Q7R8S9'
const P2 = 'prj_01JBQ7Z8J3X6V2M4N5P6Q7R8SA'
const BRAND = 'sty_01ARYZ6S41TSV4RRFFQ69G5FAA'
const LOOK = 'sty_01ARYZ6S41TSV4RRFFQ69G5FAB'
const NOW = 5000
const trace = (version: number, by = 'agent') => ({ version, by, at: version * 10 })

function oldBoard() {
  return {
    width: 1080,
    height: 1920,
    style: { styleIds: [], notes: '', main: null, noMain: false },
    inheritedStyle: null,
    script: '',
    panels: [
      {
        id: 'p1',
        name: '开场',
        lines: [
          { id: 'l1', text: '第一句' },
          { id: 'l2', text: '第二句' },
        ],
        seconds: null,
        visual: '大字',
        style: { styleIds: [BRAND, LOOK], notes: '暖色' },
        materials: [],
        notes: '',
        shots: [
          {
            id: 'a',
            lines: ['l1'],
            motion: '字砸下',
            transition: '推近接下一个',
            html: '<p>a</p>',
            designBasis: null,
            picture: '',
            ...trace(3),
          },
          {
            id: 'b',
            lines: ['l2'],
            motion: '',
            transition: '卡片留着进第 2 条',
            html: '',
            designBasis: null,
            picture: '',
            ...trace(4),
          },
        ],
        ...trace(4),
      },
      {
        id: 'p2',
        name: '空镜',
        lines: [],
        seconds: 4,
        visual: '城市',
        style: { styleIds: [], notes: '' },
        materials: [],
        notes: '',
        shots: [
          {
            id: 'c',
            lines: [],
            motion: '慢推',
            transition: '',
            html: '',
            designBasis: null,
            picture: '',
            ...trace(5, 'owner'),
          },
          {
            id: 'd',
            lines: [],
            motion: '',
            transition: '黑场收尾',
            html: '',
            designBasis: null,
            picture: '',
            ...trace(5),
          },
        ],
        ...trace(5),
      },
    ],
    builds: [{ shot: 'a', version: 3, revision: 3, at: 1, content: {} }],
    ...trace(5),
  }
}

function storyboardDb(seen = true) {
  const db = new DatabaseSync(`${tempDir()}/storyboard.db`)
  db.exec(`
    CREATE TABLE panel_boards (project_id TEXT PRIMARY KEY, revision INTEGER NOT NULL, doc TEXT NOT NULL, updated_at INTEGER NOT NULL);
    CREATE TABLE panel_versions (project_id TEXT NOT NULL, panel_id TEXT NOT NULL, version INTEGER NOT NULL, content TEXT NOT NULL, author TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (project_id, panel_id, version));
    CREATE TABLE shot_versions (project_id TEXT NOT NULL, shot_id TEXT NOT NULL, version INTEGER NOT NULL, content TEXT NOT NULL, author TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (project_id, shot_id, version));
    CREATE TABLE panel_turns (project_id TEXT NOT NULL, turn_id TEXT NOT NULL, thread_id TEXT NOT NULL, entry TEXT NOT NULL, updated_at INTEGER NOT NULL, undone_at INTEGER, PRIMARY KEY (project_id, turn_id));
  `)
  if (seen) {
    db.exec(
      'CREATE TABLE panel_seen (project_id TEXT NOT NULL, item_id TEXT NOT NULL, version INTEGER NOT NULL, PRIMARY KEY (project_id, item_id)); PRAGMA user_version = 6',
    )
    const see = db.prepare('INSERT INTO panel_seen VALUES (?, ?, ?)')
    for (const [item, version] of [
      ['p1', 4],
      ['a', 2],
      ['b', 4],
    ] as const)
      see.run(P1, item, version)
  } else db.exec('PRAGMA user_version = 5')
  for (const project of [P1, P2])
    db.prepare('INSERT INTO panel_boards VALUES (?, ?, ?, ?)').run(project, 5, JSON.stringify(oldBoard()), 1)
  const version = db.prepare('INSERT INTO shot_versions VALUES (?, ?, ?, ?, ?, ?)')
  version.run(
    P1,
    'a',
    2,
    JSON.stringify({ lines: ['l1'], motion: '旧', transition: '', html: '<p>旧</p>' }),
    'agent',
    20,
  )
  version.run(
    P1,
    'a',
    3,
    JSON.stringify({ lines: ['l1'], motion: '字砸下', transition: '推近接下一个', html: '<p>a</p>' }),
    'agent',
    30,
  )
  version.run(P1, 'gone', 2, JSON.stringify({ lines: ['l1'], motion: '', transition: '', html: '' }), 'agent', 20)
  db.prepare('INSERT INTO panel_versions VALUES (?, ?, ?, ?, ?, ?)').run(
    P1,
    'p1',
    4,
    JSON.stringify({
      name: '开场',
      lines: [],
      seconds: null,
      visual: '大字',
      style: { styleIds: [], notes: '' },
      materials: [],
      notes: '',
    }),
    'agent',
    40,
  )
  db.prepare('INSERT INTO panel_turns VALUES (?, ?, ?, ?, ?, ?)').run(
    P1,
    'u1',
    't1',
    JSON.stringify({
      diff: {
        'panel:p1': {
          before: { name: '旧', shots: ['a'], seconds: null },
          after: { name: '开场', shots: ['a', 'b'], seconds: null },
        },
        'panel:p2': { before: { shots: [] }, after: { shots: ['c'] } },
        'shot:a': { before: null, after: { lines: ['l1'] } },
        'build:a': { before: null, after: { mark: {} } },
      },
      interleaved: ['shot:a', 'panel:p1'],
    }),
    1,
    null,
  )
  return db
}

const styles = new Map([
  [BRAND, { name: '品牌', brand: true }],
  [LOOK, { name: '杂志', brand: false }],
])

function plan(db: DatabaseSync) {
  const result = planProject(db, { id: P1, name: '一号' }, styles, NOW)
  if ('skip' in result) throw new Error(result.skip)
  return result
}

describe('从分镜表搬出镜头表', () => {
  it('镜头照原来的条和镜头排，ID、对着的句、关键帧、版本都在；没有口播的写上 get_panels 给的秒数', () => {
    const { list, revision } = plan(storyboardDb())
    expect(revision).toBe(6)
    expect(list.shots.map(({ id, lines, seconds, html, version }) => ({ id, lines, seconds, html, version }))).toEqual([
      { id: 'a', lines: ['l1'], seconds: null, html: '<p>a</p>', version: 3 },
      { id: 'b', lines: ['l2'], seconds: null, html: '', version: 4 },
      { id: 'c', lines: [], seconds: 2, html: '', version: 5 },
      { id: 'd', lines: [], seconds: 2, html: '', version: 5 },
    ])
  })

  it('怎么动挂自己，过渡挂它和下一个（跨分镜也是），整片最后一个只挂自己；空的不建；接缝全盖住', () => {
    const { list } = plan(storyboardDb())
    expect(list.motions.map(({ id, from, to, text, by, version }) => ({ id, from, to, text, by, version }))).toEqual([
      { id: 'm1', from: 'a', to: 'a', text: '字砸下', by: 'agent', version: 6 },
      { id: 'm2', from: 'a', to: 'b', text: '推近接下一个', by: 'agent', version: 6 },
      { id: 'm3', from: 'b', to: 'c', text: '卡片留着进第 2 条', by: 'agent', version: 6 },
      { id: 'm4', from: 'c', to: 'c', text: '慢推', by: 'owner', version: 6 },
      { id: 'm5', from: 'd', to: 'd', text: '黑场收尾', by: 'agent', version: 6 },
    ])
    expect(openSeams(list).map((seam) => seam.after)).toEqual(['c'])
  })

  it('单条的风格接在画面描述末尾，品牌的改挂到整份；秒数、镜头、已制作都去掉', () => {
    const { board, panelVersions, counts } = plan(storyboardDb())
    const parsed = Storyboard.parse(board)
    expect(parsed.style.styleIds).toEqual([BRAND])
    expect(parsed.panels[0]).toMatchObject({ visual: '大字\n风格：《杂志》；暖色', version: 6 })
    expect(parsed.panels[1]?.version).toBe(5)
    expect(board).not.toHaveProperty('builds')
    for (const panel of board.panels as object[])
      for (const field of ['shots', 'seconds', 'style']) expect(panel).not.toHaveProperty(field)
    expect(panelVersions.map((version) => [version.id, version.version])).toEqual([['p1', 6]])
    expect(counts).toEqual({ panels: 2, shots: 4, motions: 5, silent: 2, styled: 1 })
  })

  it('写进两个库：镜头表有历史、看过的版本和分镜的口播；分镜表去掉镜头、改写撤销记录和旧版本', () => {
    const storyboard = storyboardDb()
    const shotlist = openDatabase(`${tempDir()}/${DB_FILE}`)
    const project = plan(storyboard)
    writeShotList(shotlist, project, NOW)
    writeStoryboard(storyboard, project, NOW)
    const store = new Store(shotlist, P1)
    expect(store.load()?.list.shots).toHaveLength(4)
    expect(store.shotVersions('a').map((version) => [version.version, version.content.html])).toEqual([
      [2, '<p>旧</p>'],
      [3, '<p>a</p>'],
    ])
    expect(store.shotVersions('b').map((version) => version.version)).toEqual([4])
    expect(store.motionVersions('m2').map((version) => version.content.to)).toEqual(['b'])
    expect(Object.fromEntries(store.seen())).toMatchObject({ a: 2, b: 4, m1: 6 })
    expect(store.seen().has('c')).toBe(false)
    expect(store.shotVersions('gone')).toEqual([])
    expect(store.usedIds().has('gone')).toBe(true)
    expect(store.storyboard()?.panels.map((panel) => panel.id)).toEqual(['p1', 'p2'])

    const row = storyboard.prepare('SELECT revision, doc FROM panel_boards WHERE project_id = ?').get(P1) as {
      revision: number
      doc: string
    }
    expect(row.revision).toBe(6)
    expect(JSON.parse(row.doc)).not.toHaveProperty('builds')
    expect(storyboard.prepare('SELECT count(*) AS n FROM shot_versions WHERE project_id = ?').get(P1)).toEqual({ n: 0 })
    expect(storyboard.prepare('SELECT count(*) AS n FROM shot_versions WHERE project_id = ?').get(P2)).toEqual({ n: 0 })
    const turn = JSON.parse(
      (storyboard.prepare('SELECT entry FROM panel_turns WHERE turn_id = ?').get('u1') as { entry: string }).entry,
    )
    expect(turn).toEqual({
      diff: { 'panel:p1': { before: { name: '旧' }, after: { name: '开场' } } },
      interleaved: ['panel:p1'],
    })
    const versions = storyboard
      .prepare('SELECT version, content FROM panel_versions WHERE panel_id = ? ORDER BY version')
      .all('p1') as {
      version: number
      content: string
    }[]
    expect(versions.map((version) => version.version)).toEqual([4, 6])
    expect(JSON.parse(versions[0]?.content ?? '{}')).not.toHaveProperty('style')
    const seen = storyboard
      .prepare('SELECT item_id, version FROM panel_seen WHERE project_id = ? ORDER BY item_id')
      .all(P1)
    expect(seen.map((item) => [item.item_id, item.version])).toEqual([['p1', 6]])
  })

  it('分镜表还没记看过的版本时镜头都算看过', () => {
    const { shotSeen } = plan(storyboardDb(false))
    expect(Object.fromEntries(shotSeen)).toMatchObject({ a: 3, b: 4, c: 5, d: 5 })
  })

  it('搬过的、不在列表里的、预演以后又改过的都不写', () => {
    const storyboard = storyboardDb()
    const shotlist = openDatabase(`${tempDir()}/${DB_FILE}`)
    const project = plan(storyboard)
    storyboard.prepare('UPDATE panel_boards SET revision = 9 WHERE project_id = ?').run(P1)
    expect(() => writeStoryboard(storyboard, project, NOW)).toThrow(/又改过/)
    storyboard.prepare('UPDATE panel_boards SET revision = 5 WHERE project_id = ?').run(P1)
    writeShotList(shotlist, project, NOW)
    writeStoryboard(storyboard, project, NOW)
    expect(() => writeShotList(shotlist, project, NOW)).toThrow(/已经有/)
    const again = planMigration(storyboard, [{ id: P1, name: '一号' }], styles, NOW)
    expect(again.skipped).toEqual([{ id: P1, why: '已经搬过' }])
    expect(planMigration(storyboard, [{ id: 'prj_x', name: '无' }], styles, NOW).skipped[0]?.why).toMatch(
      /没有这个项目/,
    )
  })

  it('风格的名字和是不是品牌从风格库读', () => {
    const db = new DatabaseSync(':memory:')
    db.exec(
      "CREATE TABLE styles (id TEXT, name TEXT, brand INTEGER); INSERT INTO styles VALUES ('s1', '品牌', 1), ('s2', '杂志', 0)",
    )
    expect([...readStyles(db)]).toEqual([
      ['s1', { name: '品牌', brand: true }],
      ['s2', { name: '杂志', brand: false }],
    ])
    expect(readStyles(null).size).toBe(0)
  })
})
