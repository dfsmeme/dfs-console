import {
  chmodSync,
  existsSync,
  linkSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
} from 'node:fs'
import path from 'node:path'
import { setAmbientLanguage } from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { SourceMode } from '../shared/api.ts'
import { sourceCopy } from '../shared/copy/sources.ts'
import { Catalog } from './catalog.ts'
import { importerCopy } from './copy/importer.ts'
import { openDatabase } from './db.ts'
import { DerivedFiles } from './derive.ts'
import { Importer } from './importer.ts'
import { Ingest } from './ingest.ts'
import { Library } from './library.ts'
import { identity } from './open-file.ts'
import { Originals } from './originals.ts'
import { ProjectNames } from './projects.ts'
import { Sources } from './sources.ts'
import { storageFor, tempDir, writeFile } from './testing.ts'

const A = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'
const B = 'prj_01BX5ZZKBKACTAV9WEVGEMMVRZ'
let scratch: ReturnType<typeof tempDir>
let root: string
let sources: Sources
let catalog: Catalog
let derived: DerivedFiles
function start() {
  const db = openDatabase(path.join(scratch.dir, 'assets.db'))
  const library = new Library(db)
  const gate = storageFor(path.join(scratch.dir, 'storage'))
  const importer = new Importer({ gate, ingest: new Ingest({ library }) })
  const originals = new Originals(db, library, gate)
  sources = new Sources(originals, importer, undefined, async () => root)
  derived = new DerivedFiles({
    cacheDir: path.join(scratch.dir, 'cache'),
    source: (r) => originals.require(r),
    settings: () => ({ previewWidth: 1920, previewBitrate: 4000 }),
  })
  catalog = new Catalog({ library, gate, derived, sources, names: new ProjectNames({ hostUrl: null, token: null }) })
}
async function stop() {
  sources.close()
  await sources.importer.whenIdle()
  await derived.close()
  sources.db.close()
}
function put(rel: string, data = rel) {
  const file = path.join(root, rel)
  writeFile(file, data)
  utimesSync(file, 100, 100)
  return file
}
beforeEach(() => {
  scratch = tempDir()
  root = path.join(scratch.dir, '测评')
  put('A/实拍.png', 'red')
  put('A/配音.wav', 'voice')
  put('B/实拍.png', 'other')
  start()
})
afterEach(async () => {
  await stop()
  scratch.remove()
})
async function run(req: unknown) {
  const response = await sources.execute(req)
  expect(response).toMatchObject({ ok: true })
  await sources.importer.whenIdle()
  return sources.importer.job
}
const selection = () => ({
  action: 'link',
  projectId: A,
  selections: [{ root, scope: { trees: ['A'], files: [], top: false }, selected: ['A/实拍.png', 'A/配音.wav'] }],
})
const singleFile = (projectId = A) => ({
  action: 'link',
  projectId,
  selections: [{ root, scope: { trees: [''], files: [], top: false }, selected: ['a.wav'] }],
})
async function link(request = selection()) {
  expect((await run(request))?.state).toBe('done')
  return sources.list()[0].id
}
const scan = (id: string, relocate?: string) => run({ action: 'scan', id, relocate })
async function archive(id: string, mode: SourceMode) {
  const { plan } = await sources.plan(id, mode)
  return run({ action: 'confirm', id, mode, version: plan.version })
}
function rescan(id: string, dirty?: string) {
  const source = sources.get(id)
  if (!source) throw new Error()
  const started = sources.importer.startWork(
    source.root,
    null,
    'scan',
    (job, signal) => sources.scan(source, job, signal, { dirty: dirty ? new Set([dirty]) : undefined }),
    true,
  )
  expect(started.ok).toBe(true)
}
async function closeWithoutDirectoryIds() {
  sources.db.exec(
    'ALTER TABLE asset_locations DROP COLUMN root_identity; ALTER TABLE asset_locations DROP COLUMN directories',
  )
  await stop()
}
describe('原位置来源', () => {
  it('只跟踪所选子树，拒绝越界，重启补漏和自动增量都不扩展跨机授权', async () => {
    const id = await link()
    sources.follow(id, 'A', B)
    expect(existsSync(sources.originals.gate.root)).toBe(false)
    symlinkSync(path.join(root, 'B'), path.join(root, 'A', 'link'))
    put('B/跳过.png')
    put('A/复制.png', 'red')
    put('A/镜头/实拍.png')
    await stop()
    start()
    sources.start()
    await expect.poll(() => sources.library.count(), { timeout: 5500 }).toBe(3)
    expect(sources.entries(id)).toHaveLength(4)
    expect(sources.library.list({ project: A, remote: true }).total).toBe(0)
    expect(sources.library.list({ project: B }).total).toBe(2)
    expect((await scan(id))?.imported).toEqual([])
    put('A/镜头/补拍.png')
    await expect.poll(() => sources.library.count(), { timeout: 5500 }).toBe(4)
    expect(sources.list()[0].added).toBe(1)
    expect(sources.library.list({ project: A }).total).toBe(4)
    expect(sources.library.list({ project: B }).total).toBe(3)
    expect(existsSync(sources.originals.gate.root)).toBe(false)
  }, 14000)
  it('打开详情才探测原件，只推这一个的变化，详情的版本已包含它', async () => {
    const tone = Buffer.alloc(44 + 16_000)
    tone.write('RIFF', 0)
    tone.writeUInt32LE(tone.length - 8, 4)
    tone.write('WAVEfmt ', 8)
    for (const [offset, value] of [
      [16, 16],
      [24, 8000],
      [28, 16_000],
      [40, 16_000],
    ])
      tone.writeUInt32LE(value, offset)
    for (const [offset, value] of [
      [20, 1],
      [22, 1],
      [32, 2],
      [34, 16],
    ])
      tone.writeUInt16LE(value, offset)
    tone.write('data', 36)
    writeFile(path.join(root, 'A/配音.wav'), tone)
    await link()
    const { library } = sources
    const voice = library.list({ kind: 'audio' }).records[0]
    expect(voice.duration).toBeNull()
    const events: unknown[] = []
    library.onChange((revision, probed) => events.push([revision, probed && catalog.probe(probed)]))
    const { version, asset } = await catalog.detailResponse(voice.id)
    expect(asset?.duration).toBe(1)
    expect(version?.revision).toBe(library.revision)
    expect(events).toEqual([
      [library.revision, expect.objectContaining({ id: voice.id, duration: 1, kind: 'audio', previousKind: 'audio' })],
    ])
    await catalog.detailResponse(voice.id)
    expect(events).toHaveLength(1)
  })
  it('正式使用先存独立副本，覆盖后保留旧项目和整理信息，确认接纳新内容后仅托管已用', async () => {
    const id = await link()
    const { library, originals } = sources
    const record = library.all().filter((r) => r.name.endsWith('.png'))[0]
    const file = originals.require(record)
    library.collections.favorite([record.id], true)
    library.collections.assign({ ids: [record.id], add: [], remove: [], create: '空镜' })
    library.update(record.id, { name: '标注', kind: 'screen' })
    const content = await catalog.content(record.id, true)
    expect(content.independent).toBe(true)
    expect(statSync(content.localPath ?? '').ino).not.toBe(statSync(file).ino)
    for (const project of [A, B])
      await catalog.registerRefs(project, [{ assetId: record.id, path: 'references/实拍.png' }])
    put('A/实拍.png', 'new')
    await scan(id)
    const entry = sources.entries(id).filter((e) => e.asset_id === record.id)[0]
    expect(entry.state).toBe('changed')
    expect(readFileSync(content.localPath ?? '', 'utf8')).toBe('red')
    expect((await run({ action: 'scan', id, accept: { path: 'A/实拍.png', hash: entry.candidate } }))?.state).toBe(
      'done',
    )
    expect(library.count()).toBe(3)
    expect(library.usesOf(record.id)).toHaveLength(2)
    expect(library.get(record.id)).toMatchObject({ name: '标注', kind: 'screen' })
    expect(library.collections.marks([record.id])(record.id)).toMatchObject({
      favorite: true,
      collections: [expect.any(String)],
    })
    expect(readFileSync(file, 'utf8')).toBe('new')
    expect((await catalog.remove(record.id)).ok).toBe(false)
  })
  it('只托管已用，断盘重连，移动错目录被拒绝，剩余归档后挪走目录仍可用', async () => {
    const id = await link()
    const { library } = sources
    const old = library.all()[0]
    await catalog.registerRefs(A, [{ assetId: old.id, path: 'references/x' }])
    const copy = sources.originals.require(library.get(old.id) ?? old)
    const inode = statSync(copy).ino
    await archive(id, 'used')
    expect(statSync(copy).ino).toBe(inode)
    expect(sources.list()[0].remaining).toBe(1)
    const moved = `${root}-2`
    renameSync(root, moved)
    await scan(id)
    expect(sources.list()[0].offline).toBe(true)
    const offline = (await catalog.list({}, null)).assets
    expect(offline.find((r) => r.id !== old.id)?.onDemand).toBe(false)
    expect(offline.find((r) => r.id === old.id)?.onDemand).toBe(true)
    expect(readFileSync(copy).length).toBe(old.size)
    mkdirSync(root)
    expect((await scan(id, root))?.state).toBe('failed')
    expect(sources.list()[0].offline).toBe(true)
    rmSync(root, { recursive: true })
    renameSync(moved, root)
    await scan(id)
    expect(sources.list()[0].offline).toBe(false)
    renameSync(root, moved)
    expect((await scan(id, moved))?.state).toBe('done')
    expect(sources.list()[0].root).toBe(moved)
    await archive(id, 'all')
    expect(sources.list()).toHaveLength(0)
    expect(sources.inProject(null)).toBe(true)
    expect(sources.inProject(moved)).toBe(true)
    renameSync(moved, root)
    expect(sources.inProject(moved)).toBe(false)
    await stop()
    start()
    for (const record of sources.library.all())
      expect(readFileSync(sources.originals.require(record)).length).toBe(record.size)
    expect(readFileSync(path.join(root, 'A/实拍.png'), 'utf8')).toBe('red')
  })
  it('取消不落库，文件变更拒绝使用，缺失时只归档成功部分，重开可重试', async () => {
    await sources.execute(selection())
    sources.importer.cancel()
    await sources.importer.whenIdle()
    expect(sources.importer.job?.state).toBe('cancelled')
    expect(sources.list()).toHaveLength(0)
    const id = await link()
    const record = sources.library.all()[0]
    const original = sources.originals.require(record)
    renameSync(original, `${original}.part`)
    await expect(catalog.registerRefs(B, [{ assetId: record.id, path: 'references/x' }])).rejects.toThrow()
    expect(sources.library.usesOf(record.id)).toEqual([])
    await scan(id)
    expect(sources.list()[0].missing).toBe(1)
    const job = await archive(id, 'all')
    expect(job?.skipped).toMatchObject([{ kind: 'problem', path: `测评/A/${record.name}` }])
    expect(job?.archive?.saved).toBe(1)
    expect(sources.list()[0].remaining).toBe(1)
    await stop()
    start()
    renameSync(`${original}.part`, original)
    await scan(id)
    await archive(id, 'all')
    expect(sources.list()).toHaveLength(0)
    expect(sources.library.count()).toBe(2)
  })
  it('已失效的预检不可删除来源，移除来源保留外部文件和另一处同内容', async () => {
    const id = await link()
    const { plan } = await sources.plan(id, 'remove')
    put('A/补拍.png')
    await scan(id)
    expect((await sources.execute({ action: 'confirm', id, mode: 'remove', version: plan.version })).ok).toBe(false)
    await run({
      action: 'link',
      projectId: B,
      selections: [{ root, scope: { files: ['A/实拍.png'], trees: [], top: false }, selected: ['A/实拍.png'] }],
    })
    await archive(id, 'remove')
    expect(sources.library.count()).toBe(1)
    expect(sources.list()).toHaveLength(1)
    const unrelated = put('A/未选目录/另一个项目.wav')
    expect(sources.inProject(path.dirname(unrelated))).toBe(false)
    expect(sources.protectedFile(unrelated, identity(statSync(unrelated, { bigint: true })))).toBe(false)
    expect(readFileSync(path.join(root, 'A/配音.wav'), 'utf8')).toBe('voice')
  })
  it('移走和移入分属两次增量扫描时，按文件身份和内容接回原记录', async () => {
    const id = await link()
    const record = sources.library.all()[0]
    const file = sources.originals.require(record)
    const temp = path.join(root, 'B', '移动.png')
    renameSync(file, temp)
    await scan(id)
    expect(sources.list()[0].missing).toBe(1)
    const target = 'A/改名.png'
    renameSync(temp, path.join(root, target))
    const source = sources.get(id)
    if (!source) throw new Error()
    sources.importer.startWork(root, null, 'scan', async (job, signal) => {
      await sources.scan(source, job, signal, { dirty: new Set([target]) })
      job.state = 'done'
    })
    await sources.importer.whenIdle()
    expect(sources.list()[0].missing).toBe(0)
    expect(sources.locations(record.id).map((l) => l.path)).toEqual([`测评/${target}`])
  })
  it('目录权限恢复后可以重试，显示名和文件名分开', async () => {
    const id = await link()
    const record = sources.library.all()[0]
    const file = sources.originals.require(record)
    sources.library.update(record.id, { name: '保留显示名' })
    const dir = path.join(root, 'A')
    chmodSync(dir, 0)
    try {
      await scan(id)
      expect(sources.list()[0].missing).toBe(2)
    } finally {
      chmodSync(dir, 0o755)
    }
    renameSync(file, path.join(dir, '改名.png'))
    await scan(id)
    expect(sources.library.get(record.id)?.name).toBe('保留显示名')
    expect(sources.originals.require(record)).toBe(path.join(dir, '改名.png'))
    expect(sources.list()[0].missing).toBe(0)
  })
})

describe('后台重扫和手动操作相遇', () => {
  it('重扫没查到变化时不推进版本，正撞上的确认和检查等它结束后照常完成', async () => {
    const id = await link()
    rescan(id)
    await sources.importer.whenIdle()
    const { revision } = sources.library
    rescan(id)
    await sources.importer.whenIdle()
    expect(sources.library.revision).toBe(revision)
    rescan(id)
    expect((await scan(id))?.state).toBe('done')
    const { plan } = await sources.plan(id, 'all')
    rescan(id, 'A')
    expect((await run({ action: 'confirm', id, mode: 'all', version: plan.version }))?.archive?.saved).toBe(2)
    expect(sources.list()).toHaveLength(0)
  })
  it.each(['all', 'remove'] as const)('重扫查到补拍或覆盖时，按旧预检确认仍被拒绝（%s）', async (mode) => {
    const id = await link()
    for (const [rel, data] of [
      ['A/补拍.png', 'more'],
      ['A/实拍.png', 'new'],
    ]) {
      const { plan } = await sources.plan(id, mode)
      put(rel, data)
      rescan(id, rel)
      const confirm = { action: 'confirm', id, mode, version: plan.version }
      expect(await sources.execute(confirm)).toEqual({ ok: false, error: sourceCopy.zh.stale })
      expect(sources.list()[0].remaining).toBe(3)
    }
    expect(sources.list()[0].changed).toBe(1)
  })
  it('用户自己开始的任务没完时，确认写明在等哪个任务，不说来源已变化', async () => {
    const id = await link()
    const { plan } = await sources.plan(id, 'remove')
    await sources.execute({ action: 'scan', id })
    const confirm = { action: 'confirm', id, mode: 'remove', version: plan.version }
    expect(await sources.execute(confirm)).toEqual({ ok: false, error: importerCopy.zh.importRunning })
    await sources.importer.whenIdle()
    expect(await sources.execute(confirm)).toEqual({ ok: true })
  })
})

describe('来源的警告和移除的提示', () => {
  it('别处的变动不清掉还读不到的文件，恢复后才清，换语言时跟着换', async () => {
    const id = await link()
    const locked = put('A/镜头/锁住.png')
    chmodSync(locked, 0)
    await scan(id)
    const warning = () => sources.list()[0].warning
    expect(warning()).toBe(`${sourceCopy.zh.unavailable} A/镜头/锁住.png`)
    put('A/补拍.png')
    rescan(id, 'A/补拍.png')
    await sources.importer.whenIdle()
    expect(warning()).toBe(`${sourceCopy.zh.unavailable} A/镜头/锁住.png`)
    setAmbientLanguage('en')
    try {
      expect(warning()).toBe(`${sourceCopy.en.unavailable} A/镜头/锁住.png`)
    } finally {
      setAmbientLanguage('zh')
    }
    chmodSync(locked, 0o644)
    rescan(id, 'A/镜头/锁住.png')
    await sources.importer.whenIdle()
    expect(warning()).toBeNull()
  })
  it('旧库里已写成文字的警告照原样显示', async () => {
    const id = await link()
    sources.db.prepare('UPDATE linked_sources SET warning=? WHERE id=?').run('旧的提示', id)
    expect(sources.list()[0].warning).toBe('旧的提示')
  })
  it('原件读不到和仍在使用分开写，两样都有时都写', async () => {
    const id = await link()
    const [record, other] = sources.library.all()
    rmSync(sources.originals.require(record))
    const blocked = async () => {
      const { plan } = await sources.plan(id, 'remove')
      const reply = await sources.execute({ action: 'confirm', id, mode: 'remove', version: plan.version })
      return [plan.protected, plan.unreadable, reply.ok ? null : reply.error]
    }
    expect(await blocked()).toEqual([1, 1, sourceCopy.zh.unreadable(1)])
    sources.db
      .prepare('INSERT INTO asset_refs(project_id,asset_id,path,registered_at) VALUES(?,?,?,1)')
      .run(A, other.id, 'x')
    expect(await blocked()).toEqual([2, 1, `${sourceCopy.zh.blocked} ${sourceCopy.zh.unreadable(1)}`])
  })
})

describe('原件和依赖的边界', () => {
  it('外部覆盖和中途取消不提升半成品，重试前只保留跟踪', async () => {
    const id = await link()
    const record = sources.library.all()[0]
    const external = sources.originals.require(record)
    const before = readFileSync(external)
    const controller = new AbortController()
    await expect(sources.originals.preserve(record, controller.signal, () => controller.abort())).rejects.toThrow()
    const dest = sources.originals.gate.path(record.fileKey)
    expect(existsSync(dest)).toBe(false)
    await expect(sources.originals.preserve(record, undefined, () => writeFile(external, 'changed'))).rejects.toThrow()
    expect(existsSync(dest)).toBe(false)
    expect(sources.tracking(record.id)).toBe(true)
    writeFile(external, before)
    await scan(id)
    await archive(id, 'all')
    expect(readFileSync(dest)).toEqual(before)
  })
  it('同内容的旧托管文件有硬链接时，正式使用前保留独立版本', async () => {
    await link()
    const { originals, library } = sources
    const record = library.all()[0]
    const file = originals.require(record)
    const dest = originals.gate.path(record.fileKey)
    const previous = path.join(scratch.dir, 'references', '旧项目.png')
    const bytes = readFileSync(file)
    writeFile(dest, bytes)
    mkdirSync(path.dirname(previous))
    linkSync(dest, previous)
    library.preserve(record.id, 'managed')
    const id = sources.list()[0].id
    const info = statSync(file, { bigint: true })
    expect(sources.protectedFile(file, null)).toBe(true)
    expect(sources.protectedFile(previous, `${info.dev}-${info.ino}`)).toBe(true)
    renameSync(root, `${root}-offline`)
    const plan = await sources.plan(id, 'all')
    expect(plan.plan.bytes).toBe(library.all().reduce((sum, item) => sum + item.size, 0))
    const job = await archive(id, 'all')
    expect(job?.bytesDone).toBe(record.size)
    expect(job?.bytesTotal).toBe(plan.plan.bytes)
    expect(job?.imported).toHaveLength(0)
    expect(sources.tracking(record.id)).toBe(true)
    await catalog.registerRefs(A, [{ assetId: record.id, path: 'references/旧项目.png' }])
    const content = await catalog.content(record.id, true)
    expect(content.independent).toBe(true)
    expect(statSync(dest).ino).not.toBe(statSync(previous).ino)
    renameSync(`${root}-offline`, root)
    await scan(id)
    expect((await archive(id, 'all'))?.bytesDone).toBe(plan.plan.bytes - record.size)
    expect(sources.tracking(record.id)).toBe(false)
    writeFile(previous, 'new')
    expect(readFileSync(dest)).toEqual(bytes)
    expect(readFileSync(file)).toEqual(bytes)
  })
  it('已用旧版与同内容另一处分别归档，保留待核对的覆盖和项目删除保护', async () => {
    const id = await link()
    const file = put('A/副机.png', 'red')
    await scan(id)
    const record = sources.library.all().find((r) => r.name === '实拍.png')
    if (!record) throw new Error()
    await catalog.registerRefs(A, [{ assetId: record.id, path: 'references/原版.png' }])
    put('A/副机.png', 'new')
    await scan(id)
    const hash = sources.locations(record.id).find((l) => l.state === 'changed')?.candidate
    expect(hash).toBeTruthy()
    const used = await archive(id, 'used')
    expect(used?.archive).toEqual({ source: id, saved: 1, matched: ['测评/A/实拍.png'] })
    expect(used?.skipped).toMatchObject([{ kind: 'review', path: '测评/A/副机.png' }])
    expect(
      sources
        .locations(record.id)
        .map((l) => l.state)
        .sort(),
    ).toEqual(['archived', 'changed'])
    const pending = await archive(id, 'used')
    expect(pending?.archive).toEqual({ source: id, saved: 1, matched: [] })
    expect(pending?.imported).toHaveLength(0)
    await archive(id, 'all')
    await stop()
    start()
    expect(sources.inProject(scratch.dir)).toBe(true)
    expect(sources.list()[0]).toMatchObject({ remaining: 1, changed: 1 })
    expect((await run({ action: 'scan', id, accept: { path: 'A/副机.png', hash } }))?.state).toBe('done')
    expect(sources.library.byHash(hash ?? '')?.id).toEqual(expect.any(String))
    expect(sources.library.byHash(hash ?? '')?.id).not.toBe(record.id)
    expect(sources.library.usesOf(record.id)).toHaveLength(1)
    expect(readFileSync(file, 'utf8')).toBe('new')
  })
  it('归档前后目录改名，核对目录和文件身份，保留原子替换后的两代别名', async () => {
    const id = await link()
    const record = sources.library.all().find((item) => item.name === '实拍.png')
    if (!record) throw new Error()
    const refs = [{ assetId: record.id, path: 'references/原版.png' }]
    await catalog.registerRefs(A, refs)
    const file = sources.originals.require(record)
    const legacy = path.join(scratch.dir, '旧版.png')
    linkSync(file, legacy)
    renameSync(put('A/临时.png', 'new'), file)
    const dir = path.join(scratch.dir, '项目')
    mkdirSync(dir)
    const alias = path.join(dir, '另一份.png')
    linkSync(file, alias)
    const key = (name: string) => identity(statSync(name, { bigint: true }))
    expect(sources.protectedFile(alias, key(alias))).toBe(true)
    const moved = path.join(scratch.dir, '另一个目录')
    renameSync(root, moved)
    await stop()
    start()
    expect(sources.protectedFile(alias, key(alias))).toBe(true)
    await scan(id)
    expect((await archive(id, 'used'))?.imported).toHaveLength(0)
    expect((await scan(id, moved))?.state).toBe('done')
    const hash = sources.entries(id).find((entry) => entry.asset_id === record.id)?.candidate
    expect(hash).toBeTruthy()
    const camera = path.join(dir, 'camera')
    renameSync(moved, camera)
    await stop()
    start()
    expect(sources.protectedFile(alias, key(alias))).toBe(true)
    expect(sources.protectedFile(legacy, key(legacy))).toBe(true)
    expect(sources.inProject(dir)).toBe(true)
    expect(sources.library.refsOfProject(A)).toEqual(refs)
    rmSync(alias)
    expect((await scan(id, camera))?.state).toBe('done')
    await run({ action: 'scan', id, accept: { path: 'A/实拍.png', hash } })
    await archive(id, 'all')
    expect(sources.list()).toHaveLength(0)
    const renamed = path.join(dir, 'camera_2')
    renameSync(camera, renamed)
    renameSync(put('另一版.png', 'now'), path.join(renamed, 'A/实拍.png'))
    rmSync(path.join(renamed, 'A/配音.wav'))
    await stop()
    start()
    expect(sources.inProject(dir)).toBe(true)
    const replaced = path.join(renamed, 'A/实拍.png')
    expect(sources.protectedFile(replaced, key(replaced))).toBe(true)
    const folder = path.join(renamed, '改名')
    const edited = path.join(folder, '新名字.wav')
    renameSync(path.dirname(replaced), folder)
    renameSync(path.join(folder, path.basename(replaced)), edited)
    await stop()
    start()
    expect(sources.protectedFile(edited, key(edited))).toBe(true)
    expect(sources.inProject(dir)).toBe(true)
    expect(sources.inProject(path.join(renamed, 'B'))).toBe(false)
    renameSync(renamed, moved)
    expect(sources.inProject(dir)).toBe(false)
    expect(readFileSync(sources.originals.gate.path(record.fileKey), 'utf8')).toBe('red')
  })
  it('来源内只认剪辑实际拉取的工程副本，清单同名或内容相同不能证明归属', async () => {
    const id = await link()
    const record = sources.library.all().find((r) => r.name === '实拍.png')
    if (!record) throw new Error()
    const rel = 'A/工程.png'
    const refs = [{ assetId: record.id, path: rel }]
    await catalog.registerRefs(A, refs)
    const file = put(rel, 'red')
    const key = () => identity(statSync(file, { bigint: true }))
    expect(sources.protectedFile(file, key())).toBe(true)
    await sources.rememberCopy(A, file, rel, key())
    await catalog.registerRefs(A, refs)
    await stop()
    start()
    expect(sources.protectedFile(file, key())).toBe(false)
    await scan(id)
    expect(sources.entries(id)).toHaveLength(2)
    renameSync(put('原件.png', 'red'), file)
    expect(sources.protectedFile(file, key())).toBe(true)
  })
  it('旧开发库缺少已归档的目录身份，核实原路径后补齐，无法核实时阻止删除', async () => {
    await archive(await link(), 'all')
    await closeWithoutDirectoryIds()
    const moved = path.join(scratch.dir, '改名')
    renameSync(root, moved)
    start()
    expect(sources.inProject(scratch.dir)).toBe(true)
    await stop()
    renameSync(moved, root)
    start()
    expect(sources.db.prepare('SELECT root_identity FROM asset_locations LIMIT 1').get()?.root_identity).toBeTruthy()
    renameSync(put('新版', 'new'), path.join(root, 'A/实拍.png'))
    rmSync(path.join(root, 'A/配音.wav'))
    renameSync(root, moved)
    await stop()
    start()
    expect(sources.inProject(scratch.dir)).toBe(true)
  })
  it('旧库归档后替换再移入关联项目，确认原目录并校验成功前拒绝删除', async () => {
    const original = put('a.wav', 'old')
    const selection = singleFile()
    const source = await link(selection)
    const refs = [{ assetId: sources.entries(source)[0].asset_id, path: 'references/a.wav' }]
    await catalog.registerRefs(A, refs)
    await archive(source, 'all')
    await closeWithoutDirectoryIds()
    renameSync(put('替换', 'new'), original)
    const dir = path.join(scratch.dir, 'project')
    const moved = path.join(dir, 'camera_2')
    const file = path.join(moved, 'a.wav')
    mkdirSync(dir)
    renameSync(root, moved)
    start()
    await stop()
    start()
    expect(sources.protectedFile(file, identity(statSync(file, { bigint: true })), A)).toBe(true)
    expect(sources.inProject(dir, A)).toBe(true)
    const other = path.join(scratch.dir, 'other', 'b.wav')
    writeFile(other, 'new')
    expect(sources.protectedFile(other, identity(statSync(other, { bigint: true })), B)).toBe(false)
    expect(sources.inProject(path.dirname(other), B)).toBe(false)
    put('a.wav', 'unrelated')
    await archive(await link(selection), 'all')
    expect(sources.inProject(dir, A)).toBe(true)
    renameSync(root, path.join(scratch.dir, 'unrelated'))
    renameSync(moved, root)
    const id = await link(selection)
    const { plan } = await sources.plan(id, 'all')
    expect(plan.canRestore).toBe(true)
    await run({ action: 'confirm', id, mode: 'all', version: plan.version, restore: true })
    await stop()
    start()
    expect(sources.inProject(dir, A)).toBe(false)
    expect(sources.library.refsOfProject(A)).toEqual(refs)
    expect(readFileSync(original, 'utf8')).toBe('new')
  })
  it.each([
    { name: '只改时间', same: false, auto: false },
    { name: '相同内容仍有歧义', same: true, auto: false },
    { name: '相同内容且开库已认出第二处', same: true, auto: true },
    { name: '升级后再添加相同内容', same: true, auto: true, mixed: true },
  ])('两处来源先后使用同一路径，确认第二处不改第一处的归属（$name）', async ({ same, auto, mixed }) => {
    const first = put('a.wav', 'one')
    const sourceA = await link(singleFile())
    await archive(sourceA, 'all')
    renameSync(put('换版', 'new'), first)
    const dir = path.join(scratch.dir, 'project')
    mkdirSync(dir)
    renameSync(root, path.join(dir, 'camera_2'))
    if (mixed) {
      await closeWithoutDirectoryIds()
      start()
    }
    const file = put('a.wav', same ? 'one' : 'two')
    const sourceB = await link(singleFile(B))
    await archive(sourceB, 'all')
    if (mixed) await stop()
    else await closeWithoutDirectoryIds()
    if (!auto) utimesSync(file, 101, 101)
    start()
    const id = await link(singleFile(B))
    const { plan } = await sources.plan(id, 'all')
    expect(plan.canRestore).toBe(!same)
    await run({ action: 'confirm', id, mode: 'all', version: plan.version, restore: true })
    await stop()
    start()
    const bound = (source: string) =>
      sources.db.prepare('SELECT root_identity FROM asset_locations WHERE source=?').get(source)?.root_identity
    expect(bound(sourceA)).toBeNull()
    expect(bound(sourceB)).toBe(!same || auto ? identity(statSync(root, { bigint: true })) : null)
    expect(sources.inProject(dir, A)).toBe(true)
    const other = path.join(scratch.dir, 'other')
    writeFile(path.join(other, 'a.wav'), 'new')
    expect(sources.inProject(other, 'prj_01BX5ZZKBKACTAV9WEVGEMMVRX')).toBe(false)
  })
  it('预检之后原件被同长覆盖，即便尚未收到监听事件也不能解除跟踪', async () => {
    const id = await link()
    const record = sources.library.all().find((r) => r.name === '实拍.png')
    if (!record) throw new Error()
    await catalog.content(record.id, true)
    const { plan } = await sources.plan(id, 'all')
    put('A/实拍.png', 'new')
    await run({ action: 'confirm', id, mode: 'all', version: plan.version })
    expect(sources.tracking(record.id)).toBe(true)
    await scan(id)
    expect(sources.list()[0].changed).toBe(1)
  })
  it('断源后托管副本缺失或同长损坏，不能登记新清单或信任旧引用', async () => {
    const id = await link()
    await archive(id, 'all')
    const [record, other] = sources.library.all()
    const file = sources.originals.require(record)
    const bytes = readFileSync(file)
    renameSync(root, `${root}-offline`)
    rmSync(file)
    await stop()
    start()
    const original = [{ assetId: other.id, path: 'references/原有' }]
    const refs = [{ assetId: record.id, path: 'references/新增' }]
    await catalog.registerRefs(A, original)
    await expect(catalog.registerRefs(A, refs)).rejects.toThrow()
    expect(sources.library.refsOfProject(A)).toEqual(original)
    writeFile(file, bytes)
    await catalog.registerRefs(A, refs)
    writeFile(file, Buffer.alloc(bytes.length))
    await expect(catalog.content(record.id, true)).rejects.toThrow()
    await expect(catalog.registerRefs(B, refs)).rejects.toThrow()
    expect(sources.library.refsOfProject(B)).toHaveLength(0)
  })
  it('复用已托管文件，损坏时拒绝解除依赖，取另一有效路径恢复', async () => {
    const id = await link()
    const { originals, library } = sources
    const record = library.all()[0]
    const external = originals.require(record)
    const saved = await originals.preserve(record)
    const copy = originals.require(saved)
    const before = readFileSync(external)
    writeFile(copy, Buffer.alloc(before.length))
    expect((await sources.plan(id, 'remove')).plan.protected).toBe(1)
    await expect(catalog.content(record.id, true)).rejects.toThrow()
    expect(readFileSync(copy)).toEqual(Buffer.alloc(before.length))
    await archive(id, 'all')
    expect(readFileSync(copy)).toEqual(before)
    expect(readFileSync(external)).toEqual(before)
  })
  it('同内容另行托管仍用原 ID，解除一个目录保留单独关联、其他来源及正式引用', async () => {
    const id = await link()
    const { library, originals } = sources
    const record = library.all()[0]
    const bytes = readFileSync(originals.require(record))
    writeFile(originals.gate.path('imports/test.part'), bytes)
    const input = {
      name: 'alias.png',
      projectId: null,
      relativePath: null,
      sourcePath: null,
      hash: record.hash,
      tempKey: 'imports/test.part',
    }
    const stored = await new Ingest({ library }).commit(originals.gate.root, input)
    expect(stored.record.id).toBe(record.id)
    expect(readFileSync(originals.require(stored.record))).toEqual(bytes)
    library.associate([record.id], A)
    await catalog.registerRefs(B, [{ assetId: record.id, path: 'references/x' }])
    await sources.execute({ action: 'detach', id, projectId: A, folder: '' })
    expect(library.list({ project: A }).total).toBe(1)
    await sources.execute({ action: 'detach', id: record.id, projectId: A })
    expect(library.list({ project: A }).total).toBe(0)
    expect(library.refsOfProject(B)).toHaveLength(1)
    expect(sources.inProject(null)).toBe(true)
    expect(sources.inProject(scratch.dir)).toBe(true)
    expect(sources.inProject(path.join(root, 'B'))).toBe(false)
  })
})
