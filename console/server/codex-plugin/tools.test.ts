import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  encodeToolWrites,
  PLUGIN_PROJECT_HEADER,
  setAmbientLanguage,
  TOOL_WRITES_HEADER,
  TURN_ID_HEADER,
  TURN_THREAD_HEADER,
} from '@dfs/contracts'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Checkpoints } from '../checkpoints/checkpoints.ts'
import { type Database, openDataDir } from '../db.ts'
import type { PluginTurnReport } from '../plugins/turn-undo.ts'
import { fileHash } from '../remote/files.ts'
import { RemoteWrites } from '../remote/writes.ts'
import { startHttpServer, tempDir, writeText } from '../testing.ts'
import { type CodexCaller, CodexTools } from './tools.ts'

const ONE = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'
const TWO = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAW'
const OWN = 'ast_01ARYZ6S41TSV4RRFFQ69G5FA1'
const OTHER = 'ast_01ARYZ6S41TSV4RRFFQ69G5FA2'
const EDIT = 'web/edit.json'

interface Seen {
  plugin: string
  instance: string
  tool: string
  args: Record<string, unknown>
  headers: Record<string, string | string[] | undefined>
}

let tmp: ReturnType<typeof tempDir>
let db: Database
let tools: CodexTools
let seen: Seen[]
let busy: string | null
let reports: { checked: Partial<PluginTurnReport['report'] & object>; applied: string[] }
let answers: Record<
  string,
  (args: Record<string, unknown>, dir: string) => Partial<CallToolResult> & { wrote?: string[] }
>
let web: Awaited<ReturnType<typeof startHttpServer>>
let calls = 0

const caller = (thread = 'thread-aaaa', call = `call-${++calls}`): CodexCaller => ({
  thread,
  turn: 'turn-1',
  call,
  cwd: null,
  forkedFrom: null,
  own: true,
})
const dirOf = (project: string) => join(tmp.dir, project === ONE ? 'one' : 'two')
const textOf = (result: CallToolResult) =>
  result.content.map((part) => (part.type === 'text' ? part.text : part.type)).join('\n')
const changeOf = (result: CallToolResult) => /chg_[a-z0-9]+/.exec(textOf(result))?.[0] ?? ''
const read = (project = ONE) => readFileSync(join(dirOf(project), EDIT), 'utf8')
const text = (value: string) => ({ content: [{ type: 'text' as const, text: value }] })

function build() {
  const projects = {
    list: () => [
      { id: ONE, name: '001_a', title: '测评' },
      { id: TWO, name: '002_b', title: null },
    ],
    resolve: (id: string) => ({ dir: dirOf(id) }),
  }
  const plugin = (id: string, scope: string) => ({
    manifest: { id, name: { zh: id, en: id }, scope, mcp: '/mcp', turnUndo: '/undo' },
  })
  const target = { port: Number(new URL(web.origin).port), token: 'secret-token', release: () => {} }
  const report = (part: object): PluginTurnReport => ({
    plugin: 'storyboard',
    name: { zh: '分镜', en: 'Storyboard' },
    error: null,
    report: { ok: true, changed: true, summary: '', files: [], undone: false, conflicts: [], ...part } as never,
  })
  tools = new CodexTools({
    db,
    projects,
    host: {
      plugins: [
        plugin('assets', 'global'),
        plugin('styles', 'global'),
        plugin('storyboard', 'project'),
        plugin('editor', 'project'),
      ],
      ensureStarted: async () => ({ state: 'running' }),
      acquire: () => target,
    } as never,
    writes: new RemoteWrites({
      db,
      dir: join(tmp.dir, 'writes'),
      name: () => '书房',
      localWriter: () => busy,
      waitMs: 30,
    }),
    turns: {
      describe: async () => [],
      check: async () => [report(reports.checked)],
      apply: async (_project, thread, turn, _plugins, recheck) => {
        recheck?.()
        reports.applied.push(`${thread} ${turn}`)
        return [report({ undone: true })]
      },
    },
    checkpoints: new Checkpoints({ db, dir: join(tmp.dir, 'checkpoints') }),
    create: async ({ slug }) =>
      slug === 'taken'
        ? { ok: false, error: '已经有了', cleanup: null, step: null, retry: null }
        : { ok: true, id: TWO, name: slug },
    sources: () => [],
  })
}

beforeEach(async () => {
  tmp = tempDir('dfs-codex-tools-')
  db = openDataDir(join(tmp.dir, 'data'))
  seen = []
  busy = null
  reports = { checked: {}, applied: [] }
  for (const id of [ONE, TWO]) {
    mkdirSync(dirOf(id), { recursive: true })
    writeText(join(dirOf(id), EDIT), 'a\nb\nc\nd\ne\n')
    const columns = db.prepare('PRAGMA table_info(projects)').all() as { name: string; notnull: number; type: string }[]
    const needed = columns.filter((column) => column.notnull || column.name === 'id')
    db.prepare(
      `INSERT INTO projects (${needed.map(({ name }) => name).join(', ')}) VALUES (${needed.map(() => '?').join(', ')})`,
    ).run(...needed.map(({ name, type }) => (name === 'id' ? id : type === 'INTEGER' ? 1 : `${name}-${id}`)))
  }
  answers = {
    get_asset: ({ id }) => {
      if (id !== OWN && id !== OTHER) return { ...text('没有'), isError: true }
      const project = { id: id === OWN ? ONE : TWO, name: 'x' }
      const uses = [{ projectId: ONE }, { projectId: TWO }]
      return text(
        JSON.stringify({
          id,
          project,
          usedBy: id === OWN ? uses : [{ projectId: TWO }],
          importedFrom: '/home/x/raw.mp4',
        }),
      )
    },
    edit_layers: ({ ops }, dir) => {
      const [{ line, to }] = ops as { line: string; to: string }[]
      const file = join(dir, EDIT)
      writeText(file, readFileSync(file, 'utf8').replace(line, to))
      return { ...text('已改'), wrote: [EDIT], _meta: { secret: 1 } }
    },
  }
  web = await startHttpServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', () => {
      if (req.url?.endsWith('api/main-style'))
        return res
          .writeHead(200, { 'content-type': 'application/json' })
          .end(JSON.stringify({ main: 'sty_main', brandIds: ['sty_brand'] }))
      const { params } = JSON.parse(Buffer.concat(chunks).toString()) as {
        params: { name: string; arguments: Record<string, unknown> }
      }
      seen.push({
        plugin: '',
        instance: req.url ?? '',
        tool: params.name,
        args: params.arguments,
        headers: req.headers,
      })
      const project = String(req.headers[PLUGIN_PROJECT_HEADER])
      const file = join(dirOf(project), EDIT)
      const before = fileHash(readFileSync(file))
      const { wrote, ...result } = answers[params.name]?.(params.arguments, dirOf(project)) ?? text('好')
      const receipt = req.headers[TOOL_WRITES_HEADER]
      const header =
        typeof receipt === 'string' && wrote
          ? encodeToolWrites(
              receipt,
              wrote.map((path) => ({ path, before, after: fileHash(readFileSync(file)) })) as never,
            )
          : null
      res
        .writeHead(200, { 'content-type': 'application/json', ...(header ? { [TOOL_WRITES_HEADER]: header } : {}) })
        .end(JSON.stringify({ jsonrpc: '2.0', id: 1, result }))
    })
  })
  build()
})

afterEach(async () => {
  setAmbientLanguage('zh')
  await web.close()
  db.close()
  tmp.remove()
})

const grant = (scope: 'read' | 'edit' | 'render' = 'edit', library = false, project = ONE, thread?: string) =>
  tools.grant(caller(thread), project, { scope, library })
const edit = (line: string, to: string, from = caller(), project = ONE, requestId: string | null = null) =>
  tools.call(from, project, 'edit_layers', { revision: 'r', ops: [{ line, to }] }, requestId)

describe('Codex 对话的项目授权', () => {
  it('没授权、权限不够、别的对话、别的项目和认不出对话都拒绝，不碰插件', async () => {
    await expect(tools.call(caller(), ONE, 'get_edit', {})).rejects.toThrow('还没有允许')
    grant('read')
    await expect(edit('b', 'B')).rejects.toThrow('权限不够')
    await expect(tools.call(caller('thread-bbbb'), ONE, 'get_edit', {})).rejects.toThrow('还没有允许')
    await expect(tools.call(caller(), TWO, 'get_edit', {})).rejects.toThrow('还没有允许')
    await expect(tools.call({ ...caller(), thread: null }, ONE, 'get_edit', {})).rejects.toThrow('认不出')
    await expect(tools.call(caller(), 'prj_none', 'get_edit', {})).rejects.toThrow('没有这个项目')
    await expect(tools.call(caller(), ONE, 'save_to_library', {})).rejects.toThrow('没有这个工具')
    await expect(tools.call(caller(), ONE, 'constructor', {})).rejects.toThrow('没有这个工具')
    expect(() => tools.grant({ ...caller(), thread: null }, ONE, { scope: 'read', library: false })).toThrow()
    expect(seen).toEqual([])
    expect(textOf(await tools.call(caller(), ONE, 'get_edit', {}))).toBe('好')
  })

  it('授权跨重启还在；收回立即失效，在排队的写入也不会落下', async () => {
    grant()
    build()
    expect(tools.projects(caller()).map(({ access }) => access)).toEqual([{ scope: 'edit', library: false }, null])
    busy = '主会话'
    const waiting = edit('b', 'B')
    tools.revoke(caller(), ONE)
    await expect(waiting).rejects.toThrow('还没有允许')
    expect(read()).toBe('a\nb\nc\nd\ne\n')
  })

  it('只改对话当前的项目：换走后旧授权还在也写不进去，排队的写入不落下，换回来不用重新授权', async () => {
    grant()
    const bound = () => tools.listing(caller()).bound
    expect(bound()).toMatchObject({ project: ONE, origin: 'chosen' })
    grant('read', false, TWO)
    expect(bound().project).toBe(ONE)
    busy = '主会话'
    const waiting = edit('b', 'B')
    tools.bind(caller(), TWO)
    await expect(waiting).rejects.toThrow('现在让这个对话用「002_b」')
    busy = null
    await expect(edit('b', 'B')).rejects.toThrow('没有改「测评」')
    await expect(tools.undo(caller(), ONE, null, false)).rejects.toThrow('没有改「测评」')
    await expect(edit('b', 'B', caller(), TWO)).rejects.toThrow('权限不够')
    expect(textOf(await tools.call(caller(), ONE, 'get_edit', {}))).toBe('好')
    expect([read(ONE), read(TWO)]).toEqual(['a\nb\nc\nd\ne\n', 'a\nb\nc\nd\ne\n'])
    tools.bind(caller(), null)
    await expect(edit('b', 'B')).rejects.toThrow('没有给这个对话选项目')
    tools.bind(caller(), ONE)
    await edit('b', 'B')
    expect(read(ONE)).toBe('a\nB\nc\nd\ne\n')
  })

  it('派生的对话沿用项目，不沿用授权；同一个项目在两个对话里权限各算各的', async () => {
    grant()
    const fork = { ...caller('thread-fork'), forkedFrom: 'thread-aaaa' }
    expect(tools.listing(fork).bound).toMatchObject({ project: ONE, origin: 'fork' })
    await expect(tools.call(fork, ONE, 'get_edit', {})).rejects.toThrow('还没有允许')
    grant('read', false, ONE, 'thread-fork')
    await expect(edit('b', 'B', caller('thread-fork'))).rejects.toThrow('权限不够')
    await edit('b', 'B')
    expect(read(ONE)).toBe('a\nB\nc\nd\ne\n')
  })

  it('新建的项目关联到这个对话，不带授权；没建成时说原因，关联不变', async () => {
    const create = async (slug: string) =>
      tools
        .actions()
        ['codex-access']?.({ action: 'create', caller: caller(), slug, title: '' }, new AbortController().signal)
    const made = await create('demo')
    expect(made).toMatchObject({ created: TWO, bound: { project: TWO, origin: 'chosen' } })
    expect(tools.projects(caller()).every(({ access }) => access === null)).toBe(true)
    await expect(create('taken')).rejects.toThrow('已经有了')
    expect(() => tools.bind(caller(), 'prj_none')).toThrow('没有这个项目')
    expect(tools.listing(caller()).bound.project).toBe(TWO)
  })

  it('草稿共用的线程不记项目、不授权，变成对话后照用户选的带过去', async () => {
    const draft = { ...caller('thread-draft', undefined), call: null, own: false }
    const access = (body: object) =>
      tools.actions()['codex-access']?.({ caller: draft, ...body }, new AbortController().signal)
    expect(() => tools.bind(draft, ONE)).toThrow('认不出')
    expect(() => tools.grant(draft, ONE, { scope: 'read', library: false })).toThrow('认不出')
    expect(await access({ action: 'create', slug: 'demo', title: '' })).toMatchObject({
      created: TWO,
      own: false,
      bound: { project: null, origin: null },
    })
    const talk = { ...draft, thread: 'thread-first', own: true }
    expect(await access({ action: 'bind', caller: talk, project: ONE, carry: true })).toMatchObject({
      own: true,
      bound: { project: ONE, origin: 'chosen' },
    })
    expect(tools.projects(talk).every(({ access }) => access === null)).toBe(true)
    expect(tools.listing(draft)).toMatchObject({ own: false, bound: { project: null } })
    expect(tools.listing({ ...talk, own: false }).own).toBe(true)
  })

  it('两个对话、两个项目同时写，各写各的，记录互相看不到', async () => {
    grant()
    grant('edit', false, TWO, 'thread-bbbb')
    await Promise.all([edit('b', 'B'), edit('d', 'D', caller('thread-bbbb'), TWO)])
    expect([read(ONE), read(TWO)]).toEqual(['a\nB\nc\nd\ne\n', 'a\nb\nc\nD\ne\n'])
    expect(tools.changes(caller(), ONE)).toHaveLength(1)
    const [other] = tools.changes(caller('thread-bbbb'), TWO)
    grant('edit', false, ONE, 'thread-bbbb')
    expect(tools.changes(caller('thread-bbbb'), ONE)).toEqual([])
    await expect(tools.undo(caller(), ONE, other?.id ?? '', false)).rejects.toThrow('没有这次改动')
  })

  it('插件只认当前有授权的 Codex 对话，会话键带着项目', async () => {
    grant()
    await edit('b', 'B')
    const key = String(seen.at(-1)?.headers[TURN_THREAD_HEADER])
    expect(key).toBe(`codex:${ONE}:thread-aaaa`)
    const threads = tools.threads({ get: () => null, generated: () => null, addCard: () => null } as never)
    expect(threads.get(key)).toMatchObject({ projectId: ONE, worktree: null })
    expect(threads.get(`codex:${TWO}:thread-aaaa`)).toBeNull()
    tools.revoke(caller(), ONE)
    expect(threads.get(key)).toBeNull()
  })
})

describe('素材只在项目范围内', () => {
  it('默认只查这个项目和本机；没允许整个素材库时，写 library、别的项目的素材和远程素材都拒绝', async () => {
    grant()
    await tools.call(caller(), ONE, 'find_assets', { query: 'x', project: TWO, machine: 'other' })
    expect(seen.at(-1)).toMatchObject({ args: { query: 'x', project: 'current', machine: 'this' } })
    expect(seen.at(-1)?.instance).not.toContain(ONE)
    await expect(tools.call(caller(), ONE, 'find_assets', { scope: 'library' })).rejects.toThrow('只包括这个项目')
    await expect(tools.call(caller(), ONE, 'get_asset', { id: OTHER })).rejects.toThrow('不在这个项目')
    await expect(tools.call(caller(), ONE, 'get_asset', { id: `remote:x:${OWN}` })).rejects.toThrow('这台电脑')
    await expect(
      tools.call(caller(), ONE, 'update_panel', { panel: 'p1', version: 1, visual: `用 asset:${OTHER}` }),
    ).rejects.toThrow('不在这个项目')
    await expect(tools.call(caller(), ONE, 'list_styles', {})).rejects.toThrow('只包括这个项目')
    expect(seen.filter(({ tool }) => tool === 'update_panel')).toEqual([])
    grant('edit', true)
    await tools.call(caller(), ONE, 'find_assets', { scope: 'library' })
    expect(seen.at(-1)?.args).toEqual({ machine: 'this' })
    await tools.call(caller(), ONE, 'get_asset', { id: OTHER })
  })

  it('看素材时不带别的项目的用处，也不带导入前的本机路径', async () => {
    grant()
    const shown = textOf(await tools.call(caller(), ONE, 'get_asset', { id: OWN }))
    expect(JSON.parse(shown)).toMatchObject({ id: OWN, usedBy: [{ projectId: ONE }] })
    expect(shown).not.toContain(TWO)
    expect(shown).not.toContain('/home/x')
  })
})

describe('项目的风格和约定', () => {
  it('普通授权只读得到这个项目用的风格，别的要整个风格库的授权', async () => {
    grant('read')
    for (const id of ['sty_main', 'sty_brand']) await tools.call(caller(), ONE, 'get_usage', { id })
    expect(seen.map(({ tool }) => tool)).toEqual(['get_usage', 'get_usage'])
    for (const id of ['sty_other', undefined, ['sty_main']])
      await expect(tools.call(caller(), ONE, 'get_usage', { id })).rejects.toThrow('它用的风格')
    grant('read', true)
    await tools.call(caller(), ONE, 'get_usage', { id: 'sty_other' })
  })

  it('项目约定要这个对话对这个项目的授权，收回后读不到；通用规矩不用授权', () => {
    writeText(join(dirOf(ONE), 'AGENTS.md'), '口播用第一人称')
    expect(tools.guide({ ...caller(), thread: null }, 'general', null)).not.toContain('第一人称')
    expect(() => tools.guide(caller(), 'general', ONE)).toThrow('还没有允许')
    grant('read')
    expect(tools.guide(caller(), 'general', ONE)).toContain('口播用第一人称')
    expect(() => tools.guide(caller('thread-bbbb'), 'general', ONE)).toThrow('还没有允许')
    expect(() => tools.guide(caller(), 'general', TWO)).toThrow('还没有允许')
    tools.revoke(caller(), ONE)
    expect(() => tools.guide(caller(), 'general', ONE)).toThrow('还没有允许')
  })
})

describe('写入和撤销', () => {
  it('同一个请求重放只做一次，拿回同一个改动；插件的内部信息不回给模型', async () => {
    grant()
    const from = caller()
    const first = await edit('b', 'bb', from)
    build()
    const again = await edit('b', 'bb', from)
    expect(again).toEqual(first)
    expect(await edit('c', 'cc', caller(), ONE, 'req-1')).toEqual(await edit('c', 'cc', caller(), ONE, 'req-1'))
    expect(read()).toBe('a\nbb\ncc\nd\ne\n')
    expect(JSON.stringify(first)).not.toMatch(/secret/)
    expect(tools.changes(caller(), ONE)).toHaveLength(2)
  })

  it('插件拒绝时原样说明、不记改动，之后同一个请求能再做', async () => {
    grant()
    const real = answers.edit_layers
    answers.edit_layers = () => ({ ...text('版本对不上'), isError: true })
    const from = caller()
    expect(await edit('b', 'B', from)).toEqual({ ...text('版本对不上'), isError: true })
    expect(tools.changes(caller(), ONE)).toEqual([])
    if (real) answers.edit_layers = real
    expect((await edit('b', 'B', from)).isError).toBeUndefined()
  })

  it('本机对话在写时等一会就让开，之后重试能成', async () => {
    grant()
    busy = '主会话'
    const from = caller()
    await expect(edit('b', 'B', from)).rejects.toThrow()
    busy = null
    await edit('b', 'B', from)
    expect(read()).toContain('B')
  })

  it('撤销只退这一次改的，用户之后改的别处留着；再撤一次说撤过了', async () => {
    grant()
    const done = await edit('b', 'B')
    writeText(join(dirOf(ONE), EDIT), read().replace('e', '手改'))
    writeText(join(dirOf(ONE), 'note.md'), '用户写的')
    expect(await tools.undo(caller(), ONE, changeOf(done), false)).toMatchObject({ state: 'undone' })
    expect(read()).toBe('a\nb\nc\nd\n手改\n')
    expect(readFileSync(join(dirOf(ONE), 'note.md'), 'utf8')).toBe('用户写的')
    await expect(tools.undo(caller(), ONE, changeOf(done), false)).rejects.toThrow('已经撤销过')
    await expect(tools.undo(caller(), ONE, null, false)).rejects.toThrow('没有能撤销的改动')
  })

  it('写入前后用户也在手改同一个文件：照常写入，但说清不能撤销，不把手改算进来', async () => {
    grant()
    const real = answers.edit_layers
    answers.edit_layers = (args, dir) => {
      const done = real?.(args, dir) ?? {}
      setImmediate(() => writeText(join(dir, EDIT), read().replace('e', '手改')))
      return done
    }
    expect(textOf(await edit('b', 'B'))).toContain('不能撤销')
    expect(tools.changes(caller(), ONE)).toEqual([])
    expect(read()).toBe('a\nB\nc\nd\n手改\n')
  })

  it('用户之后手改过同一处：不覆盖，说出是哪个文件，确认也不强来', async () => {
    grant()
    await edit('b', 'B')
    writeText(join(dirOf(ONE), EDIT), read().replace('B', '手改'))
    await expect(tools.undo(caller(), ONE, null, true)).rejects.toThrow(EDIT)
    expect(read()).toContain('手改')
    expect(tools.changes(caller(), ONE)[0]?.undone).toBe(false)
  })

  it('表里的改动走插件自己的撤销，有重叠先交给用户确认', async () => {
    grant()
    const done = await tools.call(caller(), ONE, 'update_panel', { panel: 'p1', version: 1, visual: '新' })
    const id = changeOf(done)
    expect(seen.at(-1)?.headers[TURN_ID_HEADER]).toBe(id)
    reports.checked = { conflicts: ['分镜 p1 的画面'] }
    expect(await tools.undo(caller(), ONE, id, false)).toEqual({ state: 'confirm', items: ['分镜 p1 的画面'] })
    expect(reports.applied).toEqual([])
    expect(await tools.undo(caller(), ONE, id, true)).toMatchObject({ state: 'undone', change: id })
    expect(reports.applied).toEqual([`codex:${ONE}:thread-aaaa ${id}`])
  })

  it('出片要单独的权限，不留撤销记录', async () => {
    grant()
    await expect(tools.call(caller(), ONE, 'render', {})).rejects.toThrow('render')
    grant('render')
    expect(textOf(await tools.call(caller(), ONE, 'render', {}))).toBe('好')
    expect(tools.changes(caller(), ONE)).toEqual([])
  })
})
