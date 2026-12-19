import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  type CitationSource,
  findItems,
  type ItemKindEntries,
  ItemsRequest,
  PLUGIN_TOKEN_HEADER,
  PluginManifest,
} from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ConsoleEvent } from '../../shared/api.ts'
import { openDatabase } from '../db.ts'
import { startHttpServer, tempDir } from '../testing.ts'
import { Bookmarks } from './bookmarks.ts'
import { FileItems } from './file-items.ts'
import { type ItemsHost, PluginItems } from './plugin-items.ts'
import { ProjectItems } from './project-items.ts'

const placesOnly = PluginManifest.parse({
  id: 'cutter',
  name: '剪辑',
  scope: 'project',
  command: ['node', '{repoDir}', '{port}', '{base}'],
  health: 'health',
  places: [{ key: 'line', with: ['at'] }],
})
const manifest = PluginManifest.parse({
  id: 'board',
  name: { zh: '分镜表', en: 'Storyboard' },
  scope: 'project',
  command: ['node', '{repoDir}', '{port}', '{base}'],
  health: 'health',
  workspace: { order: 10, content: { name: { zh: '项目风格', en: 'Style' }, items: 'style' } },
  items: {
    path: 'api/items',
    kinds: [
      { id: 'style', name: { zh: '风格', en: 'Style' }, key: 'style', params: { section: 'style' } },
      { id: 'panel', name: { zh: '分镜', en: 'Panel' }, icon: 'film', key: 'panel' },
    ],
  },
})

const panel = (id: string): CitationSource => ({ window: 'board', params: { panel: id } })
const file = (path: string): CitationSource => ({ window: 'console.files', params: { path } })

let scratch: ReturnType<typeof tempDir>
let repo: string
let other: string
let db: ReturnType<typeof openDatabase>
let items: ProjectItems
let events: ConsoleEvent[]
let panels: { id: string; name: string; voice: string }[]
let state: 'running' | 'starting' | 'failed'
let installed: boolean
let styleName: string
let server: Awaited<ReturnType<typeof startHttpServer>>
let seen: { token: unknown; url: string | undefined }[]

function kinds(): ItemKindEntries[] {
  return [
    { id: 'style', entries: [{ item: { kind: 'style', id: 'sty_1', name: styleName } }], text: '蓝调纪实' },
    {
      id: 'panel',
      entries: panels.map(({ id, name, voice }, at) => ({
        item: { kind: 'panel', id, code: `P0${at + 1}`, name, thumb: `api/thumb/${id}` },
        words: [voice],
      })),
    },
  ]
}

beforeEach(async () => {
  scratch = tempDir()
  repo = join(scratch.dir, 'one')
  other = join(scratch.dir, 'two')
  mkdirSync(join(repo, 'scripts'), { recursive: true })
  mkdirSync(join(repo, '.dfs'), { recursive: true })
  mkdirSync(other)
  writeFileSync(join(repo, 'scripts/脚本.md'), '')
  writeFileSync(join(repo, 'final.mp4'), '')
  writeFileSync(join(repo, '.dfs/project.json'), '')
  db = openDatabase(':memory:')
  events = []
  seen = []
  state = 'running'
  installed = true
  styleName = '蓝调纪实'
  panels = [
    { id: 'a', name: '第一盏灯', voice: '先亮的是路灯。等电车上了桥' },
    { id: 'b', name: '走到站台', voice: '隔着河看过的电车，现在就在眼前' },
  ]
  server = await startHttpServer((req, res) => {
    seen.push({ token: req.headers[PLUGIN_TOKEN_HEADER], url: req.url })
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => {
      const request = ItemsRequest.parse(JSON.parse(Buffer.concat(chunks).toString()))
      const all = kinds().flatMap((kind) => kind.entries.map((entry) => entry.item))
      const answer =
        request.action === 'find'
          ? findItems(kinds(), request)
          : request.action === 'resolve'
            ? { items: request.refs.flatMap((ref) => all.find((item) => item.id === ref.id) ?? []) }
            : {
                card: {
                  title: `分镜 · ${request.ref.id}`,
                  text: `ID ${request.ref.id}`,
                  handoff: `panel-${request.ref.id}`,
                },
              }
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(answer))
    })
  })
  const host = {
    get plugins() {
      return installed ? [{ manifest }, { manifest: placesOnly }] : []
    },
    status: () => ({ state }),
    ensureStarted: () => (state === 'starting' ? new Promise(() => {}) : Promise.resolve({ state })),
    acquire: () => ({ port: Number(new URL(server.origin).port), token: 'secret' }),
  } as unknown as ItemsHost
  items = new ProjectItems({
    bookmarks: new Bookmarks(db),
    projects: {
      resolve: (id) => ({ id: id as never, name: id, dir: id === 'one' ? repo : other }),
    },
    plugins: new PluginItems(host, { startWaitMs: 10 }),
    publish: (event) => events.push(event),
    files: new FileItems(() => 0),
  })
})

afterEach(async () => {
  await server.close()
  db.close()
  scratch.remove()
})

it('只问一个窗口时不碰别的插件', async () => {
  const ask = (window: string) => items.find('one', { query: '', kind: null, limit: 50, window })
  expect((await ask('console.files')).kinds.map((kind) => kind.window)).toEqual(['console.files'])
  expect((await ask('styles')).kinds).toEqual([])
  expect(seen).toEqual([])
  expect(new Set((await ask('board')).kinds.map((kind) => kind.window))).toEqual(new Set(['board']))
  expect(seen).toHaveLength(1)
})

const find = (query = '', kind: string | null = null, limit = 50) => items.find('one', { query, kind, limit })

describe('项目内容的查找', () => {
  it('合并文件和插件登记的种类，带数量和当前风格名，隐藏的文件不算', async () => {
    const found = await find()
    expect(found.kinds.map(({ id, total, text }) => [id, total, text])).toEqual([
      ['console.files/file', 2, null],
      ['board/style', 1, '蓝调纪实'],
      ['board/panel', 2, null],
    ])
    expect(found.items.map((item) => item.name)).toEqual(['final.mp4', '脚本.md', '蓝调纪实', '第一盏灯', '走到站台'])
    expect(found.items.at(-1)).toMatchObject({
      source: panel('b'),
      code: 'P02',
      icon: 'film',
      thumb: expect.stringMatching(/board\/api\/thumb\/b$/),
    })
    expect(found.items[2]?.source).toEqual({ window: 'board', params: { section: 'style', style: 'sty_1' } })
    expect(seen.every((call) => call.token === 'secret')).toBe(true)
  })

  it('按编号、名字、口播搜，按种类筛选，数量照旧是每类的', async () => {
    writeFileSync(join(repo, '片段 02.mp4'), '')
    expect((await find('p2')).items.map((item) => item.source)).toEqual([panel('b')])
    expect((await find('final')).items.map((item) => item.name)).toEqual(['final.mp4'])
    expect((await find('02')).items.map((item) => item.source)).toEqual([panel('b'), file('片段 02.mp4')])
    expect((await find('路灯等电车')).items.map((item) => item.source)).toEqual([panel('a')])
    const filtered = await find('电车', 'board/panel')
    expect(filtered.items).toHaveLength(2)
    expect((await find('md', 'board/panel')).items).toEqual([])
    expect((await find('md', 'board/panel')).kinds[0]).toMatchObject({ count: 1, total: 3 })
  })

  it('插件没启动好时其余照常，写明是哪个；没装时那一类不出现', async () => {
    state = 'starting'
    expect(await find()).toMatchObject({ starting: [manifest.name], failed: [], items: [{}, {}] })
    state = 'failed'
    expect(await find()).toMatchObject({ starting: [], failed: [manifest.name] })
    installed = false
    expect((await find()).kinds).toHaveLength(1)
  })
})

describe('项目书签', () => {
  const names = async (project = 'one') => (await items.list(project)).map((entry) => [entry.name, entry.state])

  it('重复加、重复移除都不出错，只有一条，变了才通知', async () => {
    await Promise.all([items.set('one', panel('a'), true), items.set('one', panel('a'), true)])
    await items.set('one', panel('a'), true)
    expect(await names()).toEqual([['第一盏灯', 'here']])
    expect(events).toEqual([{ type: 'bookmarks', projectId: 'one' }])
    await items.set('one', panel('a'), false)
    expect(await items.set('one', panel('a'), false)).toEqual({ ok: true, bookmarks: [] })
    expect(events).toHaveLength(2)
  })

  it('按项目分开，忘掉一个项目不动另一个', async () => {
    writeFileSync(join(other, 'a.txt'), '')
    await items.set('one', file('final.mp4'), true)
    await items.set('two', file('a.txt'), true)
    expect(await names('two')).toEqual([['a.txt', 'here']])
    items.forget('one')
    expect(await names()).toEqual([])
    expect(await names('two')).toHaveLength(1)
  })

  it('名字跟着原件，删了留着原名，回来后恢复', async () => {
    await items.set('one', panel('a'), true)
    const first = panels[0] as (typeof panels)[number]
    panels = [{ ...first, name: '第一盏路灯' }]
    expect(await names()).toEqual([['第一盏路灯', 'here']])
    panels = []
    expect(await names()).toEqual([['第一盏路灯', 'missing']])
    panels = [first]
    expect(await names()).toEqual([['第一盏灯', 'here']])
  })

  it('原件还在但一时答不出名字时，留着上次的名字', async () => {
    const style: CitationSource = { window: 'board', params: { section: 'style', style: 'sty_1' } }
    await items.set('one', style, true)
    styleName = ''
    expect(await names()).toEqual([['蓝调纪实', 'here']])
    expect(await items.set('one', style, true)).toMatchObject({ ok: true })
    styleName = '旷野晨光'
    expect(await names()).toEqual([['旷野晨光', 'here']])
  })

  it('插件停着时显示上次的名字，不当成已删除；没装时不显示，装回来还在', async () => {
    await items.set('one', panel('a'), true)
    state = 'failed'
    expect(await names()).toEqual([['第一盏灯', 'unknown']])
    installed = false
    expect(await names()).toEqual([])
    installed = true
    state = 'running'
    expect(await names()).toEqual([['第一盏灯', 'here']])
  })

  it('没登记的窗口、多余的参数、已经不在的内容加不进来，移除不用原件在', async () => {
    expect(await items.set('one', { window: 'board', params: { panel: 'a', x: '1' } }, true)).toMatchObject({
      ok: false,
    })
    expect(await items.set('one', { window: 'other', params: { id: 'a' } }, true)).toMatchObject({ ok: false })
    expect(await items.set('one', panel('nope'), true)).toMatchObject({ ok: false })
    expect(await items.set('one', file('../two'), true)).toMatchObject({ ok: false })
    expect(items.locates(panel('a'))).toBe(true)
    expect(items.locates({ window: 'board', params: { panel: 'a', cite: '1' } })).toBe(false)
    expect(items.locates({ window: 'other', params: { id: 'a' } })).toBe(false)
    expect(items.locates({ window: 'cutter', params: { line: 'l1', at: '2' } })).toBe(true)
    expect(await items.set('one', { window: 'cutter', params: { line: 'l1' } }, true)).toMatchObject({ ok: false })
    state = 'starting'
    expect(await items.set('one', panel('a'), true)).toMatchObject({ ok: false })
    state = 'running'
    await items.set('one', file('final.mp4'), true)
    rmSync(join(repo, 'final.mp4'))
    expect(await names()).toEqual([['final.mp4', 'missing']])
    expect(await items.set('one', file('final.mp4'), false)).toMatchObject({ ok: true, bookmarks: [] })
  })

  it('在工作台里改文件或目录的名字，书签跟着走', async () => {
    await items.set('one', file('scripts/脚本.md'), true)
    items.filesChanged('one', { from: 'scripts', to: '文稿' })
    mkdirSync(join(repo, '文稿'))
    writeFileSync(join(repo, '文稿/脚本.md'), '')
    expect((await items.list('one'))[0]).toMatchObject({ source: file('文稿/脚本.md'), state: 'here', detail: '文稿' })
    expect(events.at(-1)).toEqual({ type: 'items', projectId: 'one' })
    items.filesChanged('one', { from: '文稿/脚本.md', to: '文稿/旁白.md' })
    expect((await items.list('one'))[0]).toMatchObject({ name: '旁白.md', state: 'missing' })
  })

  it('引用由插件写卡片，已经不在的说明白', async () => {
    expect(await items.cite('one', panel('a'))).toEqual({
      ok: true,
      title: '分镜 · a',
      text: 'ID a',
      handoff: 'panel-a',
    })
    expect(await items.cite('one', file('final.mp4'))).toMatchObject({ ok: false })
  })
})

describe('匹配', () => {
  const search = (query: string) =>
    findItems(
      [
        {
          id: 'panel',
          entries: Array.from({ length: 12 }, (_, at) => ({
            item: { kind: 'panel', id: `p${at}`, code: `P${String(at + 1).padStart(2, '0')}`, name: `名字${at}` },
          })),
        },
      ],
      { query, kind: null, limit: 50 },
    ).items.map((item) => item.code)

  it('编号不分大小写和补零，正好对上的排最前', () => {
    for (const query of ['p1', 'P01', '1', '01']) expect(search(query)[0], query).toBe('P01')
    expect(search('12')[0]).toBe('P12')
    expect(search('不存在')).toEqual([])
  })
})
