import { existsSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { openDatabase } from './db.ts'
import { keptBuilds, migratedTurn, migrateOneEngine, planText } from './one-engine-migration.ts'
import { boardOf, recordsOf } from './records.ts'
import { agent, cleanTempDirs, HUB, setup, shotOf, tempDir, writeFile } from './testing.ts'

afterEach(cleanTempDirs)

const content = { lines: [], seconds: null, visual: '', motion: '', transition: '', materials: [], html: '' }
const build = (shot: string, dir: string, at: number) => ({ shot, dir, version: 1, revision: 0, at, content })

describe('keptBuilds', () => {
  it('留 project.json 的工程目录那份，别的目录去掉', () => {
    const { kept, shots, rule } = keptBuilds(
      [build('a', 'remotion', 1), build('a', 'video', 2), build('b', 'remotion', 3)],
      'video',
    )
    expect(rule).toBe('engine-dir')
    expect(kept).toEqual([{ shot: 'a', version: 1, revision: 0, at: 2, content }])
    expect(shots).toEqual([
      { shot: 'a', kept: 'video', dropped: ['remotion'] },
      { shot: 'b', kept: null, dropped: ['remotion'] },
    ])
  })

  it('不知道工程目录：只有一个目录就留它，几个就留最新的', () => {
    expect(keptBuilds([build('a', '.', 1), build('b', './', 2)], null)).toMatchObject({
      rule: 'only-dir',
      kept: [{ shot: 'a' }, { shot: 'b' }],
    })
    const latest = keptBuilds([build('a', 'r', 5), build('a', 'h', 3)], null)
    expect(latest.rule).toBe('latest')
    expect(latest.kept.map((item) => item.at)).toEqual([5])
  })

  it('迁过的不再动', () => {
    const once = keptBuilds([build('a', 'video', 1)], 'video').kept
    expect(keptBuilds(once, 'video')).toMatchObject({ kept: once, shots: [] })
  })
})

describe('migratedTurn', () => {
  it('撤销记录里的标记键改成每个镜头一个，去掉的目录不留', () => {
    const keptDirs = new Map([['a', 'video']])
    const { entry, changed } = migratedTurn(
      {
        diff: { 'build:a:video': { before: null, after: {} }, 'build:a:remotion': { before: null, after: {} }, x: 1 },
        interleaved: ['build:a:video'],
      },
      keptDirs,
      'video',
    )
    expect(changed).toBe(true)
    expect(entry).toEqual({ diff: { 'build:a': { before: null, after: {} }, x: 1 }, interleaved: ['build:a'] })
    expect(migratedTurn({ diff: { 'build:a': 1 } }, keptDirs, 'video').changed).toBe(false)
  })
})

function storyboardDb(dir: string, doc: unknown, turn: unknown) {
  const file = path.join(dir, 'storyboard.db')
  const db = openDatabase(file)
  db.prepare('INSERT INTO panel_boards (project_id, revision, doc, updated_at) VALUES (?, ?, ?, ?)').run(
    'prj_a',
    3,
    JSON.stringify(doc),
    1,
  )
  db.prepare(
    'INSERT INTO panel_turns (project_id, turn_id, thread_id, entry, updated_at, undone_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run('prj_a', 't1', 'th', JSON.stringify(turn), 1, null)
  db.close()
  return file
}

function consoleDb(dir: string, projectDir: string) {
  const file = path.join(dir, 'console.db')
  const db = new DatabaseSync(file)
  db.exec('CREATE TABLE projects (id TEXT PRIMARY KEY, dir TEXT NOT NULL, name TEXT NOT NULL)')
  db.prepare('INSERT INTO projects (id, dir, name) VALUES (?, ?, ?)').run('prj_a', projectDir, 'a')
  db.close()
  return file
}

describe('migrateOneEngine', () => {
  it('空跑只打印；--apply 带 --backup 先备份再改，分镜表上的标记和迁移前按项目的工程看到的一样', () => {
    const s = setup()
    agent(s, [structuredClone(HUB)])
    s.service.agentWrite([{ op: 'mark_built', id: 'hub1_s1', version: shotOf(s, 'hub1_s1').picture }])
    const board = s.service.board
    const stored = recordsOf(board)
    const mark = board.builds[0]
    if (!mark) throw new Error('没标上')
    const doc = {
      ...board,
      builds: [
        { ...mark, dir: 'video' },
        { ...mark, dir: 'remotion', at: mark.at + 1 },
      ],
    }
    expect(stored.size).toBeGreaterThan(0)
    const dir = tempDir()
    writeFile(dir, 'p/.dfs/project.json', '{"id":"prj_a","engine":"hyperframes","engineDir":"video"}')
    const dbFile = storyboardDb(dir, doc, { diff: { 'build:hub1_s1:video': { before: null, after: {} } } })
    const options = { storyboardDb: dbFile, consoleDb: consoleDb(dir, path.join(dir, 'p')), now: 7 }

    const dry = migrateOneEngine({ ...options, apply: false, backup: false })
    expect(planText(dry, false)).toContain('镜头 hub1_s1：留 video，去掉 remotion')
    expect(dry.plans[0]).toMatchObject({ before: 2, after: 1, turns: 1, engineDir: 'video', rule: 'engine-dir' })
    const read = () => {
      const db = new DatabaseSync(dbFile, { readOnly: true })
      const row = db.prepare('SELECT revision, doc FROM panel_boards').get() as { revision: number; doc: string }
      const turn = db.prepare('SELECT entry FROM panel_turns').get() as { entry: string }
      db.close()
      return { revision: row.revision, doc: JSON.parse(row.doc), turn: JSON.parse(turn.entry) }
    }
    expect(read().doc.builds).toHaveLength(2)

    const applied = migrateOneEngine({ ...options, apply: true, backup: true })
    expect(applied.backup).toBe(`${dbFile}.before-one-engine-7`)
    expect(existsSync(applied.backup as string)).toBe(true)
    const after = read()
    expect(after.revision).toBe(4)
    expect(after.doc.builds).toEqual([{ ...mark }])
    expect(after.turn.diff).toEqual({ 'build:hub1_s1': { before: null, after: {} } })
    expect(boardOf(recordsOf(after.doc), board).builds).toEqual([mark])

    const backup = new DatabaseSync(applied.backup as string, { readOnly: true })
    const old = backup.prepare('SELECT doc FROM panel_boards').get() as { doc: string }
    backup.close()
    expect(JSON.parse(old.doc).builds).toHaveLength(2)

    expect(migrateOneEngine({ ...options, apply: true, backup: true }).plans[0]).toMatchObject({ changed: false })
  })
})
