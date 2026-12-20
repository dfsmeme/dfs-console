import { cleanTempDirs, tempDir } from '@dfs/plugin-server/testing'
import { afterEach, describe, expect, it } from 'vitest'
import { DB_FILE, openDatabase } from './db.ts'
import { sortMainStyle } from './migrate.ts'
import { FakeHost, HUB, owner, panelOf, type Setup, STYLE_A, STYLE_B, STYLE_C, setup } from './testing.ts'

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

function legacy(raw: { style: Record<string, unknown> }) {
  const { main: _main, noMain: _noMain, ...rest } = raw.style
  raw.style = rest
  return raw
}

async function legacyDatabase(boardIds: string[]) {
  const file = `${tempDir()}/${DB_FILE}`
  const fakes = host()
  const s = setup({ db: openDatabase(file), host: fakes })
  owner(s, [HUB])
  owner(s, [{ op: 'update_board', style: { styleIds: boardIds, notes: '别闪' } }])
  const { doc } = s.db.prepare('SELECT doc FROM panel_boards').get() as { doc: string }
  const raw = legacy(JSON.parse(doc))
  s.db.prepare('UPDATE panel_boards SET doc = ?').run(JSON.stringify(raw))
  s.db.exec('PRAGMA user_version = 4')
  s.db.close()
  return { file, fakes }
}

describe('旧的整份风格变成主风格', () => {
  it('整份第一条不是品牌的成主风格，其余写进整份的风格描述，品牌照旧；只变一次', async () => {
    const { file, fakes } = await legacyDatabase([STYLE_C, STYLE_A, STYLE_B])
    const s = setup({ db: openDatabase(file), host: fakes })
    expect(pending(s)).toBe(1)
    const before = s.service.state('').revision
    await s.service.refreshStyles()
    const { board } = s.service
    expect(board.style).toEqual({
      main: STYLE_A,
      noMain: false,
      styleIds: [STYLE_C],
      notes: '别闪\n原来整份还挂着这几条风格：《白纸》',
    })
    expect(s.service.state('').revision).toBe(before + 1)
    expect(pending(s)).toBe(0)
    await s.service.refreshStyles()
    expect(s.service.state('').revision).toBe(before + 1)
    const again = setup({ db: openDatabase(file), host: fakes })
    expect(pending(again)).toBe(0)
    expect(again.service.board.style.main).toBe(STYLE_A)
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

  it('负责人已在新界面定了主风格或说了不用：旧的都写进整份的风格描述', () => {
    const board = withHub().service.board
    const nameOf = (id: string) => (id === STYLE_A ? '杂志' : id)
    for (const style of [
      { main: STYLE_B, noMain: false },
      { main: null, noMain: true },
    ]) {
      const sorted = sortMainStyle(
        { ...board, style: { ...style, styleIds: [STYLE_A], notes: '' } },
        () => false,
        nameOf,
      )
      expect(sorted?.style).toMatchObject({ ...style, styleIds: [], notes: '原来整份还挂着这几条风格：《杂志》' })
    }
  })

  it('还没搬进镜头表的旧分镜表不变，待迁的记号留着', async () => {
    const { file, fakes } = await legacyDatabase([STYLE_A, STYLE_B])
    const db = openDatabase(file)
    const { doc } = db.prepare('SELECT doc FROM panel_boards').get() as { doc: string }
    db.prepare('UPDATE panel_boards SET doc = ?').run(JSON.stringify({ ...JSON.parse(doc), builds: [] }))
    const s = setup({ db, host: fakes })
    await s.service.refreshStyles()
    expect(s.service.readOnlyReason).not.toBeNull()
    expect(s.service.board.style.main).toBeNull()
    expect(pending(s)).toBe(1)
  })
})

function withHub() {
  const s = setup()
  owner(s, [HUB])
  return s
}
