import { afterEach, describe, expect, it } from 'vitest'
import { DB_FILE, openDatabase } from './db.ts'
import { sortMainStyle } from './migrate.ts'
import {
  cleanTempDirs,
  FakeHost,
  HUB,
  owner,
  panelOf,
  type Setup,
  STYLE_A,
  STYLE_B,
  STYLE_C,
  setup,
  tempDir,
} from './testing.ts'

afterEach(cleanTempDirs)

function host() {
  return new FakeHost()
    .addStyle(STYLE_A, '杂志', '深底')
    .addStyle(STYLE_B, '白纸', '白底')
    .addStyle(STYLE_C, '品牌', '红标', true)
}

function pending(s: Setup) {
  return (s.db.prepare('SELECT count(*) AS n FROM main_style_pending').get() as { n: number }).n
}

function legacy(raw: { style: Record<string, unknown>; builds: { content: { style: { board: object } } }[] }) {
  const strip = (style: Record<string, unknown>) => {
    const { main: _main, noMain: _noMain, ...rest } = style
    return rest
  }
  raw.style = strip(raw.style)
  for (const build of raw.builds)
    build.content.style.board = strip(build.content.style.board as Record<string, unknown>)
  return raw
}

async function legacyDatabase(boardIds: string[]) {
  const file = `${tempDir()}/${DB_FILE}`
  const fakes = host()
  const s = setup({ db: openDatabase(file), host: fakes })
  owner(s, [HUB])
  owner(s, [
    { op: 'update_board', style: { styleIds: boardIds, notes: '别闪' } },
    { op: 'update_panel', id: 'hub2', style: { styleIds: [STYLE_B], notes: '讲录屏' } },
  ])
  const { doc } = s.db.prepare('SELECT doc FROM panel_boards').get() as { doc: string }
  const raw = legacy(JSON.parse(doc))
  s.db.prepare('UPDATE panel_boards SET doc = ?').run(JSON.stringify(raw))
  s.db.exec('PRAGMA user_version = 4')
  s.db.close()
  return { file, fakes }
}

describe('旧的整份风格变成主风格', () => {
  it('整份第一条不是品牌的成主风格，其余改挂到每一条只当长相，品牌照旧；只变一次', async () => {
    const { file, fakes } = await legacyDatabase([STYLE_C, STYLE_A, STYLE_B])
    const s = setup({ db: openDatabase(file), host: fakes })
    expect(pending(s)).toBe(1)
    const before = s.service.state('').revision
    await s.service.refreshStyles()
    const { board } = s.service
    expect(board.style).toEqual({ main: STYLE_A, noMain: false, styleIds: [STYLE_C], notes: '别闪' })
    expect(panelOf(s, 'hub1').style).toEqual({ styleIds: [STYLE_B], notes: '' })
    expect(panelOf(s, 'hub2').style).toEqual({ styleIds: [STYLE_B], notes: '讲录屏' })
    expect(s.service.state('').revision).toBe(before + 1)
    expect(pending(s)).toBe(0)
    await s.service.refreshStyles()
    expect(s.service.state('').revision).toBe(before + 1)
    const again = setup({ db: openDatabase(file), host: fakes })
    expect(pending(again)).toBe(0)
    expect(again.service.board.style.main).toBe(STYLE_A)
  })

  it('已制作的镜头跟着一起变，不因为迁移标成画面待更新', async () => {
    const file = `${tempDir()}/${DB_FILE}`
    const fakes = host()
    const first = setup({ db: openDatabase(file), host: fakes })
    owner(first, [HUB, { op: 'update_board', style: { styleIds: [STYLE_C, STYLE_A, STYLE_B], notes: '' } }])
    await first.service.refreshStyles()
    const found = first.service.findShot('hub1_s1')
    const picture = found ? first.service.pictureOf(first.service.board, found.panel, found.shot) : ''
    first.service.agentWrite([{ op: 'mark_built', id: 'hub1_s1', version: Number(picture.split('-')[0]) }])
    expect(first.service.shotBuild(first.service.board, ...pick(first))?.status).toBe('built')
    const { doc } = first.db.prepare('SELECT doc FROM panel_boards').get() as { doc: string }
    first.db.prepare('UPDATE panel_boards SET doc = ?').run(JSON.stringify(legacy(JSON.parse(doc))))
    first.db.exec('PRAGMA user_version = 4')
    first.db.close()
    const s = setup({ db: openDatabase(file), host: fakes })
    await s.service.refreshStyles()
    expect(s.service.board.style.main).toBe(STYLE_A)
    expect(s.service.board.builds[0]?.content.style.board).toMatchObject({ main: STYLE_A, styleIds: [STYLE_C] })
    expect(s.service.board.builds[0]?.content.style.panel.styleIds).toEqual([STYLE_B])
    expect(s.service.shotBuild(s.service.board, ...pick(s))?.status).toBe('built')
  })

  it('取不到是不是品牌时不变，下次取到了再变；期间负责人的改动留着', async () => {
    const { file, fakes } = await legacyDatabase([STYLE_A])
    fakes.stylesDown = true
    const s = setup({ db: openDatabase(file), host: fakes })
    const other = setup({ db: s.db, host: fakes })
    await s.service.refreshStyles()
    expect(s.service.board.style).toMatchObject({ main: null, styleIds: [STYLE_A] })
    expect(pending(s)).toBe(1)
    owner(other, [{ op: 'update_panel', id: 'hub1', notes: '负责人刚写的' }])
    fakes.stylesDown = false
    await s.service.refreshStyles()
    expect(s.service.board.style).toMatchObject({ main: STYLE_A, styleIds: [] })
    expect(panelOf(s, 'hub1').notes).toBe('负责人刚写的')
    expect(pending(s)).toBe(0)
  })

  it('没有风格、只有品牌风格的整份：不改内容，只去掉待迁的记号', async () => {
    const { file, fakes } = await legacyDatabase([STYLE_C])
    const s = setup({ db: openDatabase(file), host: fakes })
    const revision = s.service.state('').revision
    await s.service.refreshStyles()
    expect(s.service.board.style).toMatchObject({ main: null, styleIds: [STYLE_C] })
    expect(s.service.state('').revision).toBe(revision)
    expect(pending(s)).toBe(0)
  })

  it('另挂的放不下（一条最多 8 条）时留在整份上，不丢', () => {
    const ids = Array.from({ length: 10 }, (_, n) => `${STYLE_A.slice(0, -2)}${String(n).padStart(2, '0')}`)
    const board = {
      ...setup().service.board,
      style: { main: null, noMain: false, styleIds: ids.slice(0, 3), notes: '' },
      panels: [
        { ...panelOf(withHub(), 'hub1'), style: { styleIds: ids.slice(3, 10), notes: '' } },
        { ...panelOf(withHub(), 'hub2'), style: { styleIds: [], notes: '' } },
      ],
    }
    const sorted = sortMainStyle(board, () => false)
    expect(sorted?.style).toMatchObject({ main: ids[0], styleIds: [ids[2]] })
    expect(sorted?.panels[0]?.style.styleIds).toEqual([...ids.slice(3, 10), ids[1]])
    expect(sorted?.panels[1]?.style.styleIds).toEqual([ids[1], ids[2]])
  })

  it('负责人已在新界面定了主风格或说了不用：旧的都改挂到每一条', () => {
    const board = withHub().service.board
    for (const style of [
      { main: STYLE_B, noMain: false },
      { main: null, noMain: true },
    ]) {
      const sorted = sortMainStyle({ ...board, style: { ...style, styleIds: [STYLE_A], notes: '' } }, () => false)
      expect(sorted?.style).toMatchObject({ ...style, styleIds: [] })
      expect(sorted?.panels.map((panel) => panel.style.styleIds)).toEqual([[STYLE_A], [STYLE_A]])
    }
  })
})

function withHub() {
  const s = setup()
  owner(s, [HUB])
  return s
}

function pick(s: Setup) {
  const found = s.service.findShot('hub1_s1')
  if (!found) throw new Error('没有 hub1_s1')
  return [found.panel, found.shot] as const
}
