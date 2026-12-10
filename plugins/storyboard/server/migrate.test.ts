import { afterEach, describe, expect, it } from 'vitest'
import { DB_FILE, openDatabase } from './db.ts'
import { cleanTempDirs, PROJECT_ID, panelOf, STYLE_A, setup, shotOf, tempDir } from './testing.ts'

afterEach(cleanTempDirs)

const BOARD_STYLE = { styleIds: [], notes: '深底' }
const SCENE_STYLE = { styleIds: [STYLE_A], notes: '杂志版式' }
const MATERIALS = [{ id: 'm1', what: '录一段提问', ref: null }]
const trace = (version: number) => ({ version, by: 'agent', at: version * 1000 })

const A1 = {
  id: 'a1',
  lines: [{ id: 'a1_1', text: '你看这个文件夹' }],
  seconds: null,
  visual: '文件夹大窗口',
  motion: '往下滚',
  html: '<img src="material:m1">',
  ...trace(5),
}
const A2 = { id: 'a2', lines: [], seconds: 2, visual: '', motion: '', html: '<p>一句话</p>', ...trace(3) }
const B1 = { id: 'b1', lines: [], seconds: 1, visual: '', motion: '', html: '<img src="material:m1">', ...trace(4) }

const OLD = {
  width: 1080,
  height: 1920,
  style: BOARD_STYLE,
  scenes: [
    {
      id: 'hook',
      name: '开场',
      visual: '杂志版式，主图偏右',
      style: SCENE_STYLE,
      materials: MATERIALS,
      notes: '人只在第一句全屏',
      segments: [A1, A2],
      picture: 5,
      ...trace(2),
    },
    {
      id: 'hub',
      name: '',
      visual: '',
      style: { styleIds: [], notes: '' },
      materials: [],
      notes: '',
      segments: [B1],
      picture: 4,
      ...trace(4),
    },
  ],
  builds: [
    {
      scene: 'hook',
      dir: 'remotion',
      version: 4,
      revision: 4,
      at: 4000,
      content: {
        visual: '杂志版式，主图偏右',
        style: { board: BOARD_STYLE, scene: SCENE_STYLE, brands: { [STYLE_A]: false } },
        materials: MATERIALS,
        segments: [
          { ...A1, motion: '先停住' },
          { id: 'a2', lines: [], seconds: 2, visual: '', motion: '', html: '<p>一句话</p>' },
        ],
      },
    },
  ],
  ...trace(5),
}

function oldDatabase() {
  const file = `${tempDir()}/${DB_FILE}`
  const db = openDatabase(file)
  db.exec(`
    CREATE TABLE boards (project_id TEXT PRIMARY KEY, revision INTEGER NOT NULL, doc TEXT NOT NULL, updated_at INTEGER NOT NULL);
    CREATE TABLE segment_versions (project_id TEXT NOT NULL, segment_id TEXT NOT NULL, version INTEGER NOT NULL, content TEXT NOT NULL, author TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (project_id, segment_id, version));
  `)
  db.prepare('INSERT INTO boards VALUES (?, ?, ?, ?)').run(PROJECT_ID, 5, JSON.stringify(OLD), 5000)
  const version = db.prepare('INSERT INTO segment_versions VALUES (?, ?, ?, ?, ?, ?)')
  const content = ({ lines, seconds, visual, motion, html }: typeof A1) =>
    JSON.stringify({ lines, seconds, visual, motion, html })
  version.run(PROJECT_ID, 'a1', 1, content({ ...A1, motion: '', html: '<p>旧的</p>' }), 'agent', 1000)
  version.run(PROJECT_ID, 'a1', 5, content(A1), 'agent', 5000)
  version.run(PROJECT_ID, 'a2', 3, content(A2 as unknown as typeof A1), 'agent', 3000)
  version.run(PROJECT_ID, 'b1', 4, content(B1 as unknown as typeof A1), 'agent', 4000)
  db.close()
  return file
}

describe('场和段搬成一条条分镜', () => {
  it('一段一条分镜加一个镜头，ID、口播跟着分镜，怎么动、画面稿跟着镜头；场的名字、画面描述、风格、素材、备注拷到每一条', () => {
    const s = setup({ db: openDatabase(oldDatabase()) })
    const { board } = s.service
    expect(board.panels.map((panel) => panel.id)).toEqual(['a1', 'a2', 'b1'])
    expect(panelOf(s, 'a1')).toMatchObject({
      name: '开场',
      lines: A1.lines,
      seconds: null,
      visual: '杂志版式，主图偏右\n\n文件夹大窗口',
      style: SCENE_STYLE,
      materials: MATERIALS,
      notes: '人只在第一句全屏',
      version: 5,
    })
    expect(shotOf(s, 'a1_s1')).toMatchObject({
      lines: ['a1_1'],
      motion: '往下滚',
      html: '<img src="material:m1">',
      version: 5,
      picture: 5,
    })
    expect(panelOf(s, 'a2')).toMatchObject({ seconds: 2, visual: '杂志版式，主图偏右', style: SCENE_STYLE })
    expect(panelOf(s, 'b1')).toMatchObject({ name: '', materials: MATERIALS, style: { styleIds: [] } })
    expect(board.style).toEqual({ ...BOARD_STYLE, main: null, noMain: false })
  })

  it('已制作标记搬到每一条的镜头：段没改的已制作，改了的待更新', () => {
    const s = setup({ db: openDatabase(oldDatabase()) })
    const builds = s.service.state('').panels.map((panel) => panel.shots[0]?.build?.status ?? null)
    expect(builds).toEqual(['stale', 'built', null])
    expect(s.service.state('').panels[0]?.shots[0]?.build?.changes).toEqual(['怎么动'])
  })

  it('历史跟着段，能看能退回；版本号接着往上，再打开不再搬', () => {
    const file = oldDatabase()
    const s = setup({ db: openDatabase(file) })
    expect(s.service.state('').revision).toBe(6)
    expect(s.service.storedVersions('a1').map((version) => version.version)).toEqual([1, 5])
    expect(s.service.versions('a1_s1').map((version) => [version.version, version.hasHtml])).toEqual([
      [1, true],
      [5, true],
    ])
    expect(s.service.revert('', 'a1_s1', 1, 5)).toMatchObject({ ok: true })
    expect(shotOf(s, 'a1_s1').html).toBe('<p>旧的</p>')
    const again = openDatabase(file)
    expect(setup({ db: again }).service.state('').revision).toBe(7)
    expect(again.prepare('SELECT revision FROM boards').get()).toEqual({ revision: 5 })
    expect(again.prepare('SELECT count(*) AS n FROM segment_versions').get()).toEqual({ n: 4 })
  })
})

const FLAT = {
  width: 1080,
  height: 1920,
  style: BOARD_STYLE,
  script: '你看这个文件夹',
  panels: [
    {
      id: 'p1',
      name: '开场',
      lines: [
        { id: 'p1_1', text: '你看这个文件夹' },
        { id: 'p1_2', text: '一百多张图' },
      ],
      seconds: null,
      visual: '文件夹',
      motion: '往下滚',
      transition: '卡片留着放大',
      style: SCENE_STYLE,
      materials: MATERIALS,
      notes: '快',
      html: '<img src="material:m1">',
      designBasis: { lines: ['你看这个文件夹', '一百多张图'], visual: '文件夹', materials: MATERIALS },
      picture: 7,
      ...trace(7),
    },
    { id: 'p1_s1', lines: [], seconds: 2, visual: '粗的', picture: 3, ...trace(3) },
  ],
  builds: [
    {
      panel: 'p1',
      dir: 'remotion',
      version: 7,
      revision: 7,
      at: 7000,
      content: {
        lines: [
          { id: 'p1_1', text: '你看这个文件夹' },
          { id: 'p1_2', text: '一百多张图' },
        ],
        seconds: null,
        visual: '文件夹',
        motion: '往下滚',
        transition: '卡片留着放大',
        materials: MATERIALS.map((material) => ({ ...material, segment: null, doubt: '' })),
        html: '<img src="material:m1">',
        style: { board: BOARD_STYLE, panel: SCENE_STYLE, brands: { [STYLE_A]: false } },
      },
    },
  ],
  ...trace(7),
}

function flatDatabase() {
  const file = `${tempDir()}/${DB_FILE}`
  const db = openDatabase(file)
  db.prepare('INSERT INTO panel_boards VALUES (?, ?, ?, ?)').run(PROJECT_ID, 7, JSON.stringify(FLAT), 7000)
  const version = db.prepare('INSERT INTO panel_versions VALUES (?, ?, ?, ?, ?, ?)')
  const {
    id: _id,
    picture: _picture,
    version: _version,
    by: _by,
    at: _at,
    ...content
  } = FLAT.panels[0] as (typeof FLAT.panels)[0]
  version.run(PROJECT_ID, 'p1', 2, JSON.stringify({ ...content, html: '<p>旧的</p>', motion: '' }), 'agent', 2000)
  version.run(PROJECT_ID, 'p1', 7, JSON.stringify(content), 'agent', 7000)
  db.prepare('INSERT INTO panel_turns VALUES (?, ?, ?, ?, ?, ?)').run(
    PROJECT_ID,
    'u1',
    't1',
    '{"diff":{},"interleaved":[]}',
    1,
    null,
  )
  db.close()
  return file
}

describe('一层的分镜搬成粗分镜加一个镜头', () => {
  it('每条变成一条粗分镜加一个镜头；口播、画面描述、素材、备注、风格留在粗分镜，画面稿、怎么动、过渡、设计跟着镜头', () => {
    const s = setup({ db: openDatabase(flatDatabase()) })
    expect(s.service.board.panels.map((panel) => [panel.id, panel.shots.map((shot) => shot.id)])).toEqual([
      ['p1', ['p1_s2']],
      ['p1_s1', ['p1_s1_s1']],
    ])
    expect(panelOf(s, 'p1')).toMatchObject({
      name: '开场',
      visual: '文件夹',
      style: SCENE_STYLE,
      materials: MATERIALS,
      notes: '快',
      version: 7,
    })
    expect(panelOf(s, 'p1')).not.toHaveProperty('html')
    expect(shotOf(s, 'p1_s2')).toMatchObject({
      lines: ['p1_1', 'p1_2'],
      motion: '往下滚',
      transition: '卡片留着放大',
      html: '<img src="material:m1">',
      picture: 7,
      version: 7,
    })
    const [first, second] = s.service.state('').panels
    expect(first?.design.status).toBe('designed')
    expect(second?.design.status).toBe('rough')
    expect(first?.shots[0]?.build?.status).toBe('built')
    expect(s.service.board.script).toBe('你看这个文件夹')
  })

  it('历史跟着走：粗分镜和镜头各留各的版本，能退回；搬一次版本号加一，再打开不再搬，旧的撤销一轮不留', () => {
    const file = flatDatabase()
    const s = setup({ db: openDatabase(file) })
    expect(s.service.state('').revision).toBe(8)
    expect(s.service.storedVersions('p1').map((version) => version.version)).toEqual([2, 7])
    expect(s.service.storedVersions('p1')[0]?.content).not.toHaveProperty('html')
    expect(s.service.versions('p1_s2').map((version) => version.version)).toEqual([2, 7])
    expect(s.service.revert('', 'p1_s2', 2, 7)).toMatchObject({ ok: true })
    expect(shotOf(s, 'p1_s2').html).toBe('<p>旧的</p>')
    const again = openDatabase(file)
    expect(setup({ db: again }).service.state('').revision).toBe(9)
    expect(again.prepare('SELECT count(*) AS n FROM panel_turns').get()).toEqual({ n: 0 })
  })
})
