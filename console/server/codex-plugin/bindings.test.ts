import { mkdirSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { type Database, openDataDir } from '../db.ts'
import { tempDir } from '../testing.ts'
import { CodexBindings, type Conversation } from './bindings.ts'

const ONE = 'prj_one'
const TWO = 'prj_two'
const INNER = 'prj_inner'

let tmp: ReturnType<typeof tempDir>
let db: Database
let bindings: CodexBindings

const at = (...parts: string[]) => join(tmp.dir, 'work', ...parts)
const talk = (thread: string, cwd: string | null = null, forkedFrom: string | null = null): Conversation => ({
  thread,
  cwd,
  forkedFrom,
})
const found = (conversation: Conversation) => {
  const { project, origin } = bindings.current(conversation)
  return [project, origin]
}
const remove = (id: string) => db.prepare('DELETE FROM projects WHERE id = ?').run(id)

beforeEach(() => {
  tmp = tempDir('dfs-codex-bindings-')
  db = openDataDir(join(tmp.dir, 'data'))
  const dirs: Record<string, string> = { [ONE]: at('one'), [TWO]: at('two'), [INNER]: at('one', 'inner') }
  const columns = db.prepare('PRAGMA table_info(projects)').all() as { name: string; notnull: number; type: string }[]
  const needed = columns.filter((column) => column.notnull || column.name === 'id')
  for (const [id, dir] of Object.entries(dirs)) {
    mkdirSync(join(dir, 'video'), { recursive: true })
    db.prepare(
      `INSERT INTO projects (${needed.map(({ name }) => name).join(', ')}) VALUES (${needed.map(() => '?').join(', ')})`,
    ).run(...needed.map(({ name, type }) => (name === 'id' ? id : type === 'INTEGER' ? 1 : `${name}-${id}`)))
  }
  bindings = new CodexBindings({
    db,
    projects: {
      list: () => db.prepare('SELECT id FROM projects').all() as { id: string }[],
      resolve: (id) => ({ dir: dirs[id] ?? '' }),
    },
    now: () => 1,
  })
})
afterEach(() => {
  db.close()
  tmp.remove()
})

describe('Codex 对话用哪个项目', () => {
  it('对话的目录在一个项目里才自动关联，嵌套时取最里面的，链接按真实位置算', () => {
    expect(found(talk('a', at('one', 'video')))).toEqual([ONE, 'folder'])
    expect(found(talk('b', at('one', 'inner', 'video')))).toEqual([INNER, 'folder'])
    symlinkSync(at('two'), at('link'))
    expect(found(talk('c', at('link')))).toEqual([TWO, 'folder'])
    mkdirSync(at('one-more'))
    expect(found(talk('d', at('one-more')))).toEqual([null, null])
    expect(found(talk('e', at('gone')))).toEqual([null, null])
    expect(found(talk('f'))).toEqual([null, null])
    expect(bindings.current({ thread: null, cwd: at('one'), forkedFrom: null }).project).toBeNull()
  })

  it('目录下有几个项目时只列出来给用户选，不替用户定', () => {
    expect(bindings.current(talk('a', at()))).toEqual({ project: null, origin: null, near: [ONE, TWO, INNER].sort() })
    expect(bindings.current(talk('a', '/')).near).toEqual([])
    expect(db.prepare('SELECT * FROM codex_bindings').all()).toEqual([])
  })

  it('用户选的和明确不选的都盖过目录，重开还在，各对话互不影响', () => {
    bindings.bind('a', TWO)
    bindings.bind('b', null)
    expect(found(talk('a', at('one')))).toEqual([TWO, 'chosen'])
    expect(found(talk('b', at('one')))).toEqual([null, 'none'])
    expect(found(talk('c', at('one')))).toEqual([ONE, 'folder'])
    bindings.bind('c', TWO)
    expect(found(talk('a'))).toEqual([TWO, 'chosen'])
  })

  it('派生的对话沿用来源的项目，晚到的来源不盖用户选的或解除的', () => {
    bindings.bind('source', TWO)
    expect(found(talk('fork', null, 'source'))).toEqual([TWO, 'fork'])
    expect(found(talk('late', at('one')))).toEqual([ONE, 'folder'])
    expect(found(talk('late', at('one'), 'source'))).toEqual([TWO, 'fork'])
    bindings.bind('picked', ONE)
    bindings.bind('cleared', null)
    expect(found(talk('picked', null, 'source'))).toEqual([ONE, 'chosen'])
    expect(found(talk('cleared', null, 'source'))).toEqual([null, 'none'])
    bindings.bind('source', ONE)
    expect(found(talk('fork', null, 'source'))).toEqual([TWO, 'fork'])
    expect(found(talk('other', null, 'unknown'))).toEqual([null, null])
  })

  it('草稿里选的带到新对话：补空缺，盖过自动选的，不盖用户在这个对话里定过的', () => {
    const carry = (thread: string) => bindings.bind(thread, TWO, { carry: true })
    carry('empty')
    expect(found(talk('empty', at('one')))).toEqual([TWO, 'chosen'])
    expect(found(talk('auto', at('one')))).toEqual([ONE, 'folder'])
    bindings.bind('opened', ONE, { origin: 'opened' })
    for (const thread of ['auto', 'opened']) {
      carry(thread)
      expect(found(talk(thread))).toEqual([TWO, 'chosen'])
    }
    bindings.bind('picked', ONE)
    bindings.bind('cleared', null)
    for (const thread of ['picked', 'cleared']) carry(thread)
    expect([found(talk('picked')), found(talk('cleared'))]).toEqual([
      [ONE, 'chosen'],
      [null, 'none'],
    ])
    expect([bindings.knows('picked'), bindings.knows('other'), bindings.knows(null)]).toEqual([true, false, false])
  })

  it('选过的项目被移除后请用户重选，不按目录或来源换成别的', () => {
    bindings.bind('a', TWO)
    bindings.bind('source', ONE)
    expect(found(talk('auto', at('two')))).toEqual([TWO, 'folder'])
    remove(TWO)
    expect(found(talk('a', at('one'), 'source'))).toEqual([null, 'gone'])
    expect(found(talk('auto', at('two')))).toEqual([null, null])
    bindings.bind('a', ONE)
    expect(found(talk('a'))).toEqual([ONE, 'chosen'])
  })
})
