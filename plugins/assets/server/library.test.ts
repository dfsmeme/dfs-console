import { existsSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Catalog } from './catalog.ts'
import { openDatabase } from './db.ts'
import { DerivedFiles } from './derive.ts'
import { sha256Text } from './hash.ts'
import type { AssetRecord } from './library.ts'
import { EMPTY_INFO } from './probe.ts'
import { ProjectNames } from './projects.ts'
import { makeLibrary, tempDir, videoRecord, writeFile } from './testing.ts'

const A = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'
const B = 'prj_01BX5ZZKBKACTAV9WEVGEMMVRZ'
let scratch: ReturnType<typeof tempDir>
let env: ReturnType<typeof makeLibrary>
let catalog: Catalog

function record(name: string, patch?: Partial<AssetRecord>) {
  return videoRecord(name, A, patch)
}

beforeEach(() => {
  scratch = tempDir()
  env = makeLibrary(path.join(scratch.dir, 'storage'))
  const names = new ProjectNames({
    hostUrl: 'http://host',
    token: 't',
    fetch: async () =>
      new Response(
        JSON.stringify({
          projects: [
            { id: A, name: '003_editor_tour', title: '003 剪辑软件上手' },
            { id: B, name: '004_claude', title: '004 claude' },
          ],
        }),
      ),
  })
  const derived = new DerivedFiles({
    cacheDir: path.join(scratch.dir, 'cache'),
    source: (item) => env.gate.path(item.fileKey),
    settings: () => ({ previewWidth: 1920, previewBitrate: 4000 }),
  })
  catalog = new Catalog({ library: env.library, derived, names, gate: env.gate })
})

afterEach(() => {
  env.db.close()
  scratch.remove()
})

describe('素材库的查询', () => {
  it('旧库保留原路径、引用和收藏，重复打开不多记来源', () => {
    const file = path.join(scratch.dir, 'assets.db')
    const item = record('clip.mov', { folderPath: '摄像/clip.mov' })
    env.library.insert(item)
    env.library.collections.favorite([item.id], true)
    env.db
      .prepare('INSERT INTO asset_refs (asset_id, project_id, path, registered_at) VALUES (?,?,?,0)')
      .run(item.id, A, 'references/clip.mov')
    env.db.exec(
      'DROP TABLE asset_locations; ALTER TABLE asset_projects DROP COLUMN available_only; PRAGMA user_version=1',
    )
    env.db.prepare('VACUUM INTO ?').run(file)
    for (let i = 0; i < 2; i++) {
      const db = openDatabase(file)
      try {
        expect(db.prepare('SELECT path,asset_id FROM asset_locations').all()).toEqual([
          { path: item.folderPath, asset_id: item.id },
        ])
        expect(db.prepare('SELECT asset_id FROM asset_favorites JOIN asset_refs USING(asset_id)').get()).toEqual({
          asset_id: item.id,
        })
      } finally {
        db.close()
      }
    }
  })
  it('格式 3 升级后保留原有保护、位置和使用记录，离线保留能跨重开', () => {
    const file = path.join(scratch.dir, 'previous.db')
    const item = record('clip.mov', { preservation: 'protected' })
    env.library.insert(item)
    env.library.replaceRefs(A, [{ assetId: item.id, path: 'references/clip.mov' }])
    env.db.exec(
      'DROP TABLE offline_links; DROP TABLE offline_pins; DROP TABLE offline_cache; DROP TABLE offline_jobs; PRAGMA user_version=3',
    )
    env.db.prepare('VACUUM INTO ?').run(file)
    let db = openDatabase(file)
    try {
      expect(db.prepare('PRAGMA user_version').get()?.user_version).toBe(4)
      db.prepare('INSERT INTO offline_pins(project_id,asset_id) VALUES(?,?)').run(B, item.id)
      db.close()
      db = openDatabase(file)
      expect(db.prepare('PRAGMA integrity_check').get()?.integrity_check).toBe('ok')
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
      expect(
        db
          .prepare(
            'SELECT a.preservation,l.path,r.project_id AS used,p.project_id AS kept FROM assets a JOIN asset_locations l ON l.asset_id=a.id JOIN asset_refs r ON r.asset_id=a.id JOIN offline_pins p ON p.asset_id=a.id',
          )
          .get(),
      ).toMatchObject({ preservation: 'protected', path: item.name, used: A, kept: B })
    } finally {
      if (db.isOpen) db.close()
    }
  })
  it('批量关联幂等，失效选择不部分写入，另一个项目删除时保留原件', async () => {
    const items = [record('同名.mov'), record('同名.mov')]
    for (const item of items) env.library.insert(item)
    const ids = items.map((item) => item.id)
    expect(await catalog.associate([...ids, 'gone'], B)).toBe(false)
    expect(await catalog.associate(ids, 'gone')).toBe(false)
    expect(env.library.list({ project: B }).total).toBe(0)
    for (let i = 0; i < 2; i++) expect(await catalog.associate(ids, B)).toBe(true)
    expect(env.library.list({ project: B }).total).toBe(2)
    expect(env.library.refsOfProject(B)).toEqual([])
    expect(env.library.projectDeletion(A).remove).toEqual([])
    expect(env.library.projectDeletion(B).remove).toEqual([])
  })
  it('助手翻过两万项仍取到尾页，同名项目的素材按并集计数', () => {
    const { db, library } = env
    db.prepare(
      `WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n < 20000)
       INSERT INTO assets (id, hash, name, kind, guessed_kind, file_key, ext, mime_type, media, size, info, project_id, uploaded_at, updated_at)
       SELECT 'ast_'||n, n, 'a.mov', 'screen', 'screen', n, '.mov', 'video/quicktime', 'video', 10, '{}', ?, n, n FROM seq`,
    ).run(A)
    const last = record('last.png', { kind: 'image', projectId: B, uploadedAt: 0 })
    library.insert(last)
    library.linkProject('ast_1', B)
    library.insert(record('other.mov', { projectId: null }))
    const page = library.findPage({ project: [A, B] }, { uploadedAt: 1, id: 'ast_1' }, 5)
    expect(page).toMatchObject({ total: 20001, remaining: 1, assets: [{ id: last.id }] })
    expect(Object.fromEntries(page.counts)).toEqual({ screen: 20000, image: 1 })
  })

  it('按项目（传的、带进来的、用着的）、种类筛，按名字搜', async () => {
    const r01 = record('r01 录屏.mov')
    const voice = record('voice_100%.wav', { kind: 'audio', media: 'audio', projectId: B, info: EMPTY_INFO })
    const other = record('b-roll.mp4', { kind: 'footage', projectId: null })
    for (const item of [r01, voice, other]) env.library.insert(item)
    env.library.linkProject(other.id, A)
    expect(env.library.list({ project: A }).records.map((item) => item.name)).toEqual(['b-roll.mp4', 'r01 录屏.mov'])
    expect(env.library.list({ project: B }).records.map((item) => item.name)).toEqual(['voice_100%.wav'])
    expect(env.library.list({ kind: 'audio' }).total).toBe(1)
    expect(env.library.list({ query: '录屏' }).records.map((item) => item.id)).toEqual([r01.id])
    expect(env.library.list({ query: '100%' }).total).toBe(1)
    expect(env.library.list({ query: '_' }).total).toBe(1)
    expect(env.library.list({ query: 'R01' }).total).toBe(1)
    const list = await catalog.list({}, A)
    expect(list.total).toBe(3)
    expect((await catalog.list({ kind: 'audio' }, A)).libraryTotal).toBe(3)
    expect(list.currentProject).toEqual({ id: A, name: '003 剪辑软件上手', dir: '003_editor_tour' })
    expect(list.projects).toEqual([
      { id: A, name: '003 剪辑软件上手', dir: '003_editor_tour', count: 2 },
      { id: B, name: '004_claude', dir: null, count: 1 },
    ])
    expect(list.assets.find((item) => item.id === r01.id)).toMatchObject({
      projectName: '003 剪辑软件上手',
      projectDir: '003_editor_tour',
      originalPlayable: true,
      derived: { thumbnail: 'pending', preview: 'pending', waveform: 'none' },
    })
  })

  it('读列表和未使用计数时库变了，回复里的版本停在读之前', async () => {
    env.library.insert(record('r01.mov'))
    const before = catalog.version()
    const reading = Promise.all([catalog.list({}, null), catalog.unusedCount({})])
    env.library.insert(record('r02.mov'))
    const [list, unused] = await reading
    expect(list.version).toEqual(before)
    expect(unused.version).toEqual(before)
    expect((await catalog.list({}, null)).version).toEqual({ ...before, revision: before.revision + 1 })
  })

  it('改名字、改种类；空名字和不认识的种类不收', async () => {
    const item = record('r01.mov')
    env.library.insert(item)
    expect(await catalog.edit(item.id, { name: '  第一段录屏  ', kind: 'footage' })).toMatchObject({
      ok: true,
      asset: { name: '第一段录屏', kind: 'footage' },
    })
    expect(env.library.get(item.id)?.guessedKind).toBe('screen')
    expect(await catalog.edit(item.id, { name: ' ' })).toEqual({ ok: false, error: '名字不能为空' })
    expect(await catalog.edit(item.id, { kind: 'music' })).toEqual({ ok: false, error: '种类无效' })
    expect(await catalog.edit('ast_nope', { name: 'x' })).toEqual({ ok: false, error: '素材不存在' })
  })

  it('删素材连文件一起删；被项目用着的不能删，写明是哪个项目', async () => {
    const item = record('r01.mov')
    env.library.insert(item)
    writeFile(env.gate.path(item.fileKey), 'x')
    env.db
      .prepare('INSERT INTO asset_refs (asset_id, project_id, path, registered_at) VALUES (?, ?, ?, 0)')
      .run(item.id, B, 'remotion/public/rec/r01.mov')
    expect(await catalog.remove(item.id)).toEqual({
      ok: false,
      error: '004_claude 仍在使用这个素材，需先从项目中移除',
      usedBy: [{ projectId: B, projectName: '004_claude', projectDir: null, path: 'remotion/public/rec/r01.mov' }],
    })
    expect((await catalog.detail(item.id))?.usedBy).toHaveLength(1)
    env.db.prepare('DELETE FROM asset_refs').run()
    expect(await catalog.remove(item.id)).toEqual({ ok: true })
    expect(env.library.get(item.id)).toBeUndefined()
    expect(existsSync(env.gate.path(item.fileKey))).toBe(false)
  })

  it('项目不在工作台的列表里：没有名字、写明名字读到了；筛的项目没素材了也列出来；没名字的排在后面；删不了时不写 ID', async () => {
    const C = 'prj_01CX5ZZKBKACTAV9WEVGEMMVRZ'
    const item = record('r01.mov', { projectId: C })
    env.library.insert(item)
    env.library.linkProject(item.id, B)
    env.db
      .prepare('INSERT INTO asset_refs (asset_id, project_id, path, registered_at) VALUES (?, ?, ?, ?)')
      .run(item.id, C, 'remotion/public/rec/r01.mov', Date.now() + 60_000)
    const list = await catalog.list({ project: A }, null)
    expect(list.projectNamesKnown).toBe(true)
    expect(list.projects).toEqual([
      { id: A, name: '003 剪辑软件上手', dir: '003_editor_tour', count: 0 },
      { id: B, name: '004_claude', dir: null, count: 1 },
      { id: C, name: null, dir: null, count: 1 },
    ])
    const detail = await catalog.detail(item.id)
    expect(detail).toMatchObject({ projectId: C, projectName: null, projectNamesKnown: true })
    expect(detail?.usedBy).toEqual([
      { projectId: C, projectName: null, projectDir: null, path: 'remotion/public/rec/r01.mov' },
    ])
    expect(await catalog.remove(item.id)).toMatchObject({
      ok: false,
      error: '已移除的项目 仍在使用这个素材，需先从项目中移除',
    })

    const alone = new Catalog({
      library: env.library,
      derived: new DerivedFiles({
        cacheDir: path.join(scratch.dir, 'cache'),
        source: (entry) => env.gate.path(entry.fileKey),
        settings: () => ({ previewWidth: 1920, previewBitrate: 4000 }),
      }),
      names: new ProjectNames({ hostUrl: null, token: null }),
      gate: env.gate,
    })
    expect((await alone.list({}, null)).projectNamesKnown).toBe(false)
    expect((await alone.detail(item.id))?.projectNamesKnown).toBe(false)
    expect(await alone.remove(item.id)).toMatchObject({
      ok: false,
      error: '某个项目 仍在使用这个素材，需先从项目中移除',
    })
  })

  it('存储在换目录时不删', async () => {
    const item = record('r01.mov')
    env.library.insert(item)
    await env.gate.apply({ config: env.gate.config, moving: true })
    expect(await catalog.remove(item.id)).toMatchObject({ ok: false, error: expect.stringContaining('更换存储目录') })
    expect(env.library.get(item.id)).toBeDefined()
  })
})

describe('素材库的排序', () => {
  const names = (order: Parameters<typeof env.library.list>[0]) =>
    env.library.list(order).records.map((item) => item.name)

  it('默认按添加时间从新到旧；能反过来，也能按大小排，大小一样的新的在前', () => {
    const first = record('a.mov', { size: 30 })
    const second = record('b.mov', { size: 10 })
    const third = record('c.mov', { size: 30 })
    for (const item of [first, second, third]) env.library.insert(item)
    expect(names({})).toEqual(['c.mov', 'b.mov', 'a.mov'])
    expect(names({ order: { sort: 'added', order: 'asc' } })).toEqual(['a.mov', 'b.mov', 'c.mov'])
    expect(names({ order: { sort: 'size', order: 'desc' } })).toEqual(['c.mov', 'a.mov', 'b.mov'])
    expect(names({ order: { sort: 'size', order: 'asc' } })).toEqual(['b.mov', 'c.mov', 'a.mov'])
  })

  it('按名字是自然排序：数字按大小，不分大小写；名字一样的新的在前', () => {
    const items = ['clip10.mov', '02_生成.mov', 'Clip2.mov', 'b.mov', '01_导入.mov', 'B.mov'].map((name) =>
      record(name),
    )
    for (const item of items) env.library.insert(item)
    expect(names({ order: { sort: 'name', order: 'asc' } })).toEqual([
      '01_导入.mov',
      '02_生成.mov',
      'B.mov',
      'b.mov',
      'Clip2.mov',
      'clip10.mov',
    ])
    expect(names({ order: { sort: 'name', order: 'desc' } })).toEqual([
      'clip10.mov',
      'Clip2.mov',
      'B.mov',
      'b.mov',
      '02_生成.mov',
      '01_导入.mov',
    ])
    expect(env.library.list({ order: { sort: 'name', order: 'asc' }, query: 'clip' }).total).toBe(2)
  })

  it('超过上限时按当前的排序取前面的', () => {
    const items = ['c.mov', 'a.mov', 'b.mov'].map((name, index) => record(name, { size: index }))
    for (const item of items) env.library.insert(item)
    expect(env.library.list({ order: { sort: 'name', order: 'asc' }, limit: 2 })).toMatchObject({
      total: 3,
      records: [{ name: 'a.mov' }, { name: 'b.mov' }],
    })
    expect(env.library.list({ order: { sort: 'size', order: 'asc' }, limit: 1 })).toMatchObject({
      total: 3,
      records: [{ name: 'c.mov' }],
    })
  })
})

describe('项目的引用', () => {
  it('整份重新登记：旧的去掉、新的记上，素材库里没有的写明', async () => {
    const r01 = record('r01.mov')
    const voice = record('voice.wav', { kind: 'audio', media: 'audio', info: EMPTY_INFO })
    for (const item of [r01, voice]) env.library.insert(item)
    const changes: number[] = []
    env.library.onChange((revision) => changes.push(revision))
    const first = await catalog.registerRefs(A, [
      { assetId: r01.id, path: 'resources/rec/r01.mov' },
      { assetId: r01.id, path: 'remotion/public/assets/r01.mov' },
      { assetId: 'ast_01ARYZ6S41TSV4RRFFQ69G5FAZ', path: 'resources/rec/gone.mov' },
    ])
    expect(first.assets[r01.id]).toMatchObject({ name: 'r01.mov', ext: '.mov', projectName: '003 剪辑软件上手' })
    expect(first.assets[r01.id]).not.toHaveProperty('projectDir')
    expect(first.assets.ast_01ARYZ6S41TSV4RRFFQ69G5FAZ).toBeNull()
    expect(env.library.refsOfProject(A)).toEqual([
      { assetId: r01.id, path: 'remotion/public/assets/r01.mov' },
      { assetId: r01.id, path: 'resources/rec/r01.mov' },
    ])
    expect(changes).toHaveLength(1)
    await catalog.registerRefs(A, [
      { assetId: r01.id, path: 'resources/rec/r01.mov' },
      { assetId: r01.id, path: 'remotion/public/assets/r01.mov' },
    ])
    expect(changes).toHaveLength(1)
    await catalog.registerRefs(A, [{ assetId: voice.id, path: 'remotion/public/assets/voice.wav' }])
    expect(env.library.refsOfProject(A)).toEqual([{ assetId: voice.id, path: 'remotion/public/assets/voice.wav' }])
    expect(env.library.usesOf(r01.id)).toEqual([])
    expect(await catalog.remove(r01.id)).toEqual({ ok: true })
    expect((await catalog.remove(voice.id)).ok).toBe(false)
  })

  it('同一个路径登记了几次只认第一行', () => {
    const r01 = record('r01.mov')
    const voice = record('voice.wav')
    env.library.insert(r01)
    env.library.insert(voice)
    env.library.replaceRefs(A, [
      { assetId: 'ast_01ARYZ6S41TSV4RRFFQ69G5FAZ', path: 'resources/rec/gone.mov' },
      { assetId: r01.id, path: 'resources/rec/gone.mov' },
      { assetId: r01.id, path: 'resources/rec/r01.mov' },
      { assetId: voice.id, path: 'resources/rec/r01.mov' },
    ])
    expect(env.library.refsOfProject(A)).toEqual([{ assetId: r01.id, path: 'resources/rec/r01.mov' }])
    expect(env.library.usesOf(voice.id)).toEqual([])
  })

  it('项目移除了引用一起去掉；按工作台的项目列表收拾，刚登记的不动', () => {
    const r01 = record('r01.mov')
    env.library.insert(r01)
    env.library.replaceRefs(A, [{ assetId: r01.id, path: 'resources/rec/r01.mov' }])
    env.library.replaceRefs(B, [{ assetId: r01.id, path: 'resources/rec/r01.mov' }])
    expect(env.library.dropProjectRefs(A)).toBe(1)
    expect(env.library.usesOf(r01.id)).toEqual([{ projectId: B, path: 'resources/rec/r01.mov' }])
    expect(env.library.dropUnknownProjectRefs(new Set([A]), 0)).toBe(0)
    expect(env.library.dropUnknownProjectRefs(new Set([A]), Date.now() + 1000)).toBe(1)
    expect(env.library.usesOf(r01.id)).toEqual([])
  })

  it('给别的插件拉文件：素材的信息和存储里的本机路径', async () => {
    const r01 = record('r01.mov', { hash: sha256Text('0123456789') })
    env.library.insert(r01)
    writeFile(env.gate.path(r01.fileKey), '0123456789')
    expect(await catalog.content(r01.id)).toEqual({
      asset: expect.objectContaining({ id: r01.id, hash: r01.hash, size: 10, originalPlayable: true }),
      localPath: env.gate.path(r01.fileKey),
    })
    expect(await catalog.contentByHash(r01.hash)).toEqual(await catalog.content(r01.id))
    const previewPath = path.join(scratch.dir, 'cache', 'previews', `${r01.hash}-v1920-4000.mp4`)
    writeFile(previewPath, 'ready')
    expect(await catalog.contentByHash(r01.hash)).toMatchObject({ previewPath, asset: { id: r01.id } })
    writeFile(env.gate.path(r01.fileKey), '9876543210')
    expect((await catalog.detail(r01.id))?.available).toBe(false)
    expect(await catalog.contentByHash(r01.hash)).toEqual({ asset: null, localPath: null })
    expect(await catalog.contentByHash('0'.repeat(64))).toEqual({ asset: null, localPath: null })
    expect(await catalog.content('ast_01ARYZ6S41TSV4RRFFQ69G5FAZ')).toEqual({ asset: null, localPath: null })
  })
})
