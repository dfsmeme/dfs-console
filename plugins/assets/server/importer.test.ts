import { chmodSync, copyFileSync, mkdirSync, readdirSync, statSync, symlinkSync } from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { ImportJob } from '../shared/api.ts'
import {
  estimateImport,
  Importer,
  isLargeImport,
  LARGE_IMPORT,
  pathFromImportedDir,
  scanDirectory,
} from './importer.ts'
import { ffprobe } from './probe.ts'
import { makeLibrary, makeMedia, tempDir, writeFile } from './testing.ts'

const PROJECT = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'
const FFMPEG_WORK_MS = 30_000
let scratch: ReturnType<typeof tempDir>
let source: string
let media: ReturnType<typeof makeMedia>

function copyMedia(dir: string) {
  mkdirSync(dir, { recursive: true })
  for (const file of Object.values(media)) copyFileSync(file, path.join(dir, path.basename(file)))
}

function snapshot(dir: string): Record<string, number> {
  const out: Record<string, number> = {}
  const walk = (rel: string) => {
    for (const entry of readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const child = path.join(rel, entry.name)
      if (entry.isDirectory()) walk(child)
      else if (entry.isFile()) out[child] = statSync(path.join(dir, child)).mtimeMs
    }
  }
  walk('')
  return out
}

beforeAll(() => {
  scratch = tempDir('dfs-assets-import-')
  source = path.join(scratch.dir, 'resources')
  media = makeMedia(path.join(source, 'rec'))
  copyMedia(path.join(scratch.dir, 'spare'))
  copyFileSync(media.clip, path.join(source, 'same-as-clip.mp4'))
  writeFile(path.join(source, 'voice', 'v01.wav'), Buffer.alloc(0))
  copyFileSync(media.voice, path.join(source, 'voice', 'v01.wav'))
  writeFile(path.join(source, 'notes.txt'), 'notes')
  writeFile(path.join(source, 'clips.json'), '{}')
  writeFile(path.join(source, '.DS_Store'), 'x')
  writeFile(path.join(source, '.cache', 'hidden.mp4'), 'x')
  writeFile(path.join(source, 'broken.mp4'), 'this is not a video')
  writeFile(path.join(source, 'locked.png'), 'x')
  chmodSync(path.join(source, 'locked.png'), 0o000)
  symlinkSync(media.still, path.join(source, 'link.png'))
}, FFMPEG_WORK_MS)

afterAll(() => {
  chmodSync(path.join(source, 'locked.png'), 0o644)
  scratch.remove()
})

let env: ReturnType<typeof makeLibrary>
let jobs: ImportJob[]
let importer: Importer

async function startWhileMoving(dir: string) {
  await env.gate.apply({ config: env.gate.config, moving: true })
  await importer.start(dir, null)
  while (importer.job?.state !== 'waiting') await new Promise((resolve) => setTimeout(resolve, 20))
}

beforeEach(() => {
  env = makeLibrary(path.join(scratch.dir, `storage-${Math.random().toString(36).slice(2)}`), ffprobe)
  jobs = []
  importer = new Importer({
    gate: env.gate,
    ingest: env.ingest,
    publish: (job) => jobs.push(job),
    publishIntervalMs: 0,
  })
})

describe('整批导入', { timeout: FFMPEG_WORK_MS }, () => {
  it('扫目录：跳过隐藏的、不支持的格式、软链接', async () => {
    const scanned = await scanDirectory(source)
    expect(scanned.files.map((file) => file.rel)).toEqual([
      'broken.mp4',
      'locked.png',
      'rec/clip.mp4',
      'rec/pro.mov',
      'rec/still.png',
      'rec/voice.wav',
      'same-as-clip.mp4',
      'voice/v01.wav',
    ])
    expect(scanned.skipped).toEqual([
      { path: '.cache', kind: 'ignored', reason: '隐藏项' },
      { path: '.DS_Store', kind: 'ignored', reason: '隐藏项' },
      { path: 'clips.json', kind: 'not-media', reason: '不是媒体文件（.json）' },
      { path: 'link.png', kind: 'ignored', reason: '软链接，已跳过' },
      { path: 'notes.txt', kind: 'not-media', reason: '不是媒体文件（.txt）' },
    ])
  })

  it('按预扫选择收取，重名不覆盖，重复内容保留多条路径，失败后重试', async () => {
    const root = path.join(scratch.dir, '同名')
    for (const [name, text] of [
      ['a/1.png', 'a'],
      ['b/1.png', 'b'],
      ['c/1.png', 'b'],
      ['cache/1.png', 'x'],
      ['~1.png', 'x'],
    ])
      writeFile(path.join(root, name), text)
    expect((await scanDirectory(root, 1)).more).toBe(true)
    const scanned = await scanDirectory(root)
    expect(scanned.files).toHaveLength(3)
    const selected = ['a/1.png', 'b/1.png', 'd/2.png']
    await importer.start(root, PROJECT, { confirmed: true, selected })
    await importer.whenIdle()
    expect(importer.job?.skipped).toContainEqual(expect.objectContaining({ path: 'd/2.png', kind: 'problem' }))
    expect(env.library.count()).toBe(2)
    expect(env.library.list({ query: 'c/1.png' }).total).toBe(0)
    expect(env.library.list({ project: PROJECT }).total).toBe(2)
    expect(env.library.list({ project: PROJECT, remote: true }).total).toBe(0)
    writeFile(path.join(root, 'd/2.png'), 'd')
    await importer.start(root, PROJECT)
    await importer.whenIdle()
    expect(env.library.count()).toBe(3)
    const [match] = env.library.list({ query: 'c/1.png' }).records
    expect(env.library.locations(match.id).map((item) => item.path)).toEqual(['同名/b/1.png', '同名/c/1.png'])
    expect(env.library.folders()[0].count).toBe(3)
    expect(env.library.inFolder('同名/c', env.library.folders()[0].source)).toMatchObject([
      { id: match.id, folderPath: '同名/c/1.png' },
    ])
    expect(env.library.inFolder('同名/c', 'device')).toEqual([])
    const scope = { source: env.library.folders()[0].source, folder: '同名/c', project: PROJECT }
    expect(env.library.list(scope).total).toBe(1)
    expect(env.library.list({ ...scope, query: 'c/1.png' }).total).toBe(1)
    expect(env.library.list({ ...scope, query: 'b/1.png' }).total).toBe(0)
  })

  it('导入完列出导入了几个、跳过了哪些和为什么，不改原目录', async () => {
    const before = snapshot(source)
    const started = await importer.start(source, PROJECT)
    expect(started).toMatchObject({ ok: true, job: { state: 'scanning', dir: source } })
    await importer.whenIdle()
    const job = importer.job
    expect(job?.state).toBe('done')
    expect(job?.imported.map((item) => item.name).sort()).toEqual(['clip.mp4', 'pro.mov', 'still.png', 'voice.wav'])
    expect(job?.skipped).toEqual(
      expect.arrayContaining([
        { path: 'notes.txt', kind: 'not-media', reason: '不是媒体文件（.txt）' },
        { path: 'broken.mp4', kind: 'problem', reason: '媒体信息读取失败：文件损坏或格式无法识别' },
        { path: 'locked.png', kind: 'problem', reason: '读取失败：没有权限' },
        { path: 'same-as-clip.mp4', kind: 'duplicate', reason: '重复：与素材库中的「clip.mp4」内容相同' },
        { path: 'voice/v01.wav', kind: 'duplicate', reason: '重复：与素材库中的「voice.wav」内容相同' },
      ]),
    )
    expect(job?.processed).toBe(8)
    expect(job?.found).toBe(8)
    expect(job?.bytesDone).toBe(job?.bytesTotal)
    expect(jobs.at(-1)?.state).toBe('done')
    expect(snapshot(source)).toEqual(before)
    const records = env.library.all()
    expect(records).toHaveLength(4)
    const byName = Object.fromEntries(records.map((record) => [record.name, record]))
    expect(byName['clip.mp4']).toMatchObject({ kind: 'screen', media: 'video', projectId: PROJECT, width: 320 })
    expect(byName['pro.mov']?.sourcePath).toBe(path.join(source, 'rec', 'pro.mov'))
    expect(byName['voice.wav']).toMatchObject({ kind: 'audio', media: 'audio' })
    expect(byName['still.png']).toMatchObject({ kind: 'image', media: 'image', duration: null })
    expect(readdirSync(env.gate.path('imports'))).toEqual([])
  })

  it('再导一次全是重复的，记下这个项目也带进来过，修正旧记录里不符的大小', async () => {
    await importer.start(source, null)
    await importer.whenIdle()
    const [record] = env.library.all()
    env.db.prepare('UPDATE assets SET size = 0 WHERE id = ?').run(record.id)
    const other = 'prj_01BX5ZZKBKACTAV9WEVGEMMVRZ'
    await importer.start(path.join(scratch.dir, 'spare'), other)
    await importer.whenIdle()
    const job = importer.job
    expect(job?.imported).toEqual([])
    expect(job?.linked.map((item) => item.path).sort()).toEqual(['clip.mp4', 'pro.mov', 'still.png', 'voice.wav'])
    expect(env.library.list({ project: other }).total).toBe(4)
    expect(env.library.get(record.id)?.size).toBe(record.size)
  })

  it('猜种类时导入的那个目录自己的名字也算：选"二月录屏"导入，里面的视频是录屏', async () => {
    await importer.start(path.join(scratch.dir, 'spare'), null)
    await importer.whenIdle()
    expect(env.library.all().find((record) => record.name === 'clip.mp4')?.kind).toBe('render')
    const dir = path.join(scratch.dir, '二月录屏')
    copyMedia(dir)
    const fresh = makeLibrary(path.join(scratch.dir, `storage-${Math.random().toString(36).slice(2)}`), ffprobe)
    const feb = new Importer({ gate: fresh.gate, ingest: fresh.ingest, publish: () => {}, publishIntervalMs: 0 })
    await feb.start(dir, null)
    await feb.whenIdle()
    expect(fresh.library.all().find((record) => record.name === 'clip.mp4')?.kind).toBe('screen')
    expect(pathFromImportedDir('/home/u/二月录屏', 'a/b.mp4')).toBe('二月录屏/a/b.mp4')
    expect(pathFromImportedDir('/', 'b.mp4')).toBe('b.mp4')
  })

  it('不带项目导入时重复的不记到任何项目上', async () => {
    await importer.start(source, PROJECT)
    await importer.whenIdle()
    await importer.start(path.join(scratch.dir, 'spare'), null)
    await importer.whenIdle()
    const job = importer.job
    expect(job?.imported).toEqual([])
    expect(job?.skipped.filter((skip) => skip.kind === 'duplicate')).toHaveLength(4)
    expect(job?.linked).toEqual([])
  })

  it('不能导存储目录自己；目录不在时写明', async () => {
    expect(await importer.start(env.gate.root, null)).toEqual({
      ok: false,
      error: '不能导入素材库的存储目录',
    })
    expect(await importer.start(path.join(scratch.dir, 'nope'), null)).toMatchObject({
      ok: false,
      error: expect.stringContaining('目录打开失败'),
    })
    expect(await importer.start('relative', null)).toEqual({ ok: false, error: '需为绝对路径' })
  })

  it('存储在换目录时等着，换完接着导，按实际拷入的大小入库和计进度', async () => {
    const dir = path.join(scratch.dir, 'recording')
    copyMedia(dir)
    const voice = path.join(dir, path.basename(media.voice))
    writeFile(voice, Buffer.alloc(0))
    await startWhileMoving(dir)
    expect(env.library.all()).toHaveLength(0)
    copyFileSync(media.voice, voice)
    await env.gate.apply({ config: env.gate.config, moving: false })
    await importer.whenIdle()
    expect(importer.job?.state).toBe('done')
    expect(env.library.all()).toHaveLength(4)
    const total = Object.values(media).reduce((sum, file) => sum + statSync(file).size, 0)
    expect(env.library.all().find((record) => record.sourcePath === voice)?.size).toBe(statSync(voice).size)
    expect(importer.job).toMatchObject({ bytesDone: total, bytesTotal: total })
    expect(jobs.every((job) => job.bytesDone <= job.bytesTotal)).toBe(true)
  })

  it('看过结果记在这一次导入上：还在跑的、不是这一次的不记，记过推一次', async () => {
    const started = await importer.start(path.join(source, 'rec'), null)
    if (!started.ok) throw new Error(started.error)
    expect(started.job.seen).toBe(false)
    expect(importer.markSeen(started.job.id)).toBe(false)
    await importer.whenIdle()
    expect(importer.job).toMatchObject({ state: 'done', seen: false })
    expect(importer.markSeen('imp_other')).toBe(false)
    const published = jobs.length
    expect(importer.markSeen(started.job.id)).toBe(true)
    expect(importer.job?.seen).toBe(true)
    expect(jobs.slice(published)).toEqual([expect.objectContaining({ id: started.job.id, seen: true })])
    expect(importer.markSeen(started.job.id)).toBe(true)
    expect(jobs).toHaveLength(published + 1)
    const next = await importer.start(path.join(source, 'voice'), null)
    expect(next.ok && next.job.seen).toBe(false)
    await importer.whenIdle()
  })

  it('估一下要导多少：媒体文件的个数和大小，跳过的不算，数到上限写明没数完', async () => {
    const estimate = await estimateImport(source)
    const sizes = ['broken.mp4', 'locked.png', 'same-as-clip.mp4', 'voice/v01.wav', 'rec/clip.mp4', 'rec/pro.mov']
      .concat(['rec/still.png', 'rec/voice.wav'])
      .reduce((sum, rel) => sum + statSync(path.join(source, rel)).size, 0)
    expect(estimate).toEqual({ dir: source, files: 8, bytes: sizes, more: false })
    expect(isLargeImport(estimate)).toBe(false)
    expect(await estimateImport(source, 3)).toMatchObject({ more: true })
    expect(isLargeImport({ ...estimate, more: true })).toBe(true)
    expect(isLargeImport({ ...estimate, files: LARGE_IMPORT.files + 1 })).toBe(true)
    expect(isLargeImport({ ...estimate, bytes: LARGE_IMPORT.bytes + 1 })).toBe(true)
  })

  it('大目录先回个数和大小，并发确认只开始一次', async () => {
    const strict = new Importer({
      gate: env.gate,
      ingest: env.ingest,
      publish: (job) => jobs.push(job),
      publishIntervalMs: 0,
      large: { files: 2, bytes: LARGE_IMPORT.bytes },
    })
    const refused = await strict.start(source, PROJECT)
    expect(refused).toMatchObject({ ok: false, large: { dir: source, files: 8, more: false } })
    expect(strict.job).toBeNull()
    expect(jobs).toEqual([])
    expect(await strict.start(path.join(source, 'voice'), null)).toMatchObject({ ok: true })
    await strict.whenIdle()
    const confirm = () => strict.start(source, PROJECT, { confirmed: true })
    const starts = await Promise.all([confirm(), confirm()])
    await strict.whenIdle()
    expect(starts.filter((result) => result.ok)).toMatchObject([{ job: { dir: source, id: strict.job?.id } }])
    expect(starts.find((result) => !result.ok)?.error).toContain('已有导入正在进行')
    expect(strict.job).toMatchObject({ state: 'done', processed: 8 })
  })

  it('停止时只算已处理的文件，等待存储时中断的仍未处理', async () => {
    await importer.start(source, null)
    importer.cancel()
    await importer.whenIdle()
    expect(importer.job).toMatchObject({ state: 'cancelled', processed: 0 })

    const dir = path.join(source, 'rec')
    await startWhileMoving(dir)
    importer.cancel()
    await importer.whenIdle()
    expect(importer.job).toMatchObject({ state: 'cancelled', found: 4, processed: 0, imported: [], skipped: [] })

    await env.gate.apply({ config: env.gate.config, moving: false })
    env.library.onChange(() => importer.cancel())
    await importer.start(dir, null)
    await importer.whenIdle()
    expect(importer.job).toMatchObject({ state: 'cancelled', processed: 1, imported: [{ name: 'clip.mp4' }] })
    expect(env.library.count()).toBe(1)
  })
})
