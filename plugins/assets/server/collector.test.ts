import {
  appendFileSync,
  chmodSync,
  existsSync,
  linkSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  truncateSync,
  utimesSync,
} from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type CollectItem, Collector, type CollectView } from './collector.ts'
import { KnownFiles } from './known-files.ts'
import { STALE_PART_MS, sweepStaleParts } from './take-file.ts'
import { fakeProbe, makeLibrary, tempDir, writeFile } from './testing.ts'

const PROJECT = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'
const OTHER = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAW'
const BIG = 600 * 1024 * 1024

let scratch: ReturnType<typeof tempDir>
let root: string
let env: ReturnType<typeof makeLibrary>
let known: KnownFiles
let collector: Collector

function makeCollector(options: Partial<ConstructorParameters<typeof Collector>[0]> = {}) {
  return new Collector({
    gate: env.gate,
    ingest: env.ingest,
    known,
    library: env.library,
    probe: fakeProbe,
    dirOf: async (id) => (id === PROJECT ? root : id === OTHER ? path.join(scratch.dir, 'other') : null),
    ...options,
  })
}

beforeEach(() => {
  scratch = tempDir()
  root = path.join(scratch.dir, 'project')
  mkdirSync(root)
  mkdirSync(path.join(scratch.dir, 'other'))
  env = makeLibrary(path.join(scratch.dir, 'storage'))
  known = new KnownFiles({ db: env.db, library: env.library, gate: env.gate })
  collector = makeCollector()
})

afterEach(async () => {
  await collector.close()
  scratch.remove()
})

function put(rel: string, content: string, dir = root) {
  const file = path.join(dir, rel)
  writeFile(file, content)
  settle(file)
  return file
}

function settle(file: string, at = Date.now() / 1000 - 60) {
  utimesSync(file, at, at)
}

function big(rel: string) {
  const file = put(rel, rel)
  truncateSync(file, BIG)
  settle(file)
  return file
}

async function save(paths: string[], projectId = PROJECT) {
  const job = await collector.run(projectId, paths)
  return (await collector.wait(job.id, 30_000)) as CollectView
}

function brief(view: CollectView | null) {
  return view?.items.map((item) => [item.path, item.state === 'refused' ? item.refusal.code : item.state])
}

function assetOf(item: CollectItem | undefined) {
  return item && 'asset' in item ? item.asset.id : null
}

function parts() {
  const dir = path.join(env.gate.root, 'imports')
  return existsSync(dir) ? readdirSync(dir) : []
}

describe('收工程里的文件', () => {
  it('拷一份进库，原文件不动，记着来自哪个项目、哪个文件；以后改工程里的不影响素材', async () => {
    const file = put('public/cover.png', 'cover')
    const before = statSync(file)
    const view = await save(['public/cover.png'])
    expect(brief(view)).toEqual([['public/cover.png', 'added']])
    const record = env.library.get(assetOf(view.items[0]) as string)
    expect(record).toMatchObject({ name: 'cover.png', projectId: PROJECT, sourcePath: file, kind: 'image', size: 5 })
    const stored = env.gate.path(record?.fileKey as string)
    expect(statSync(stored).ino).not.toBe(before.ino)
    expect(statSync(file).mtimeMs).toBe(before.mtimeMs)
    appendFileSync(file, 'changed')
    expect(readFileSync(stored, 'utf8')).toBe('cover')
    expect(parts()).toEqual([])
  })

  it('收两次、内容一样的、从素材库硬链接来的都是同一个素材；别的项目收也记上项目', async () => {
    put('a.png', 'same')
    put('b.png', 'same')
    const first = await save(['a.png', 'b.png', './a.png', path.join(root, 'a.png')])
    expect(brief(first)).toEqual([
      ['a.png', 'added'],
      ['b.png', 'stored'],
    ])
    const id = assetOf(first.items[0]) as string
    expect(assetOf(first.items[1])).toBe(id)
    expect(assetOf((await save(['a.png'])).items[0])).toBe(id)
    const record = env.library.get(id)
    mkdirSync(path.join(scratch.dir, 'other', 'references'))
    linkSync(env.gate.path(record?.fileKey as string), path.join(scratch.dir, 'other', 'references', 'x.png'))
    const read = vi.spyOn(known, 'remember')
    expect(await collector.states(OTHER, ['references/x.png'])).toEqual([{ path: 'references/x.png', state: 'stored' }])
    expect(read).not.toHaveBeenCalled()
    expect(assetOf((await save(['references/x.png'], OTHER)).items[0])).toBe(id)
    expect(env.library.projectsOf(id)).toEqual([PROJECT, OTHER])
    expect(env.library.count()).toBe(1)
  })

  it('不能收的写明是哪个、为什么，不影响别的', async () => {
    put('good.png', 'good')
    put('.dfs/a.png', 'a')
    put('notes.txt', 'a')
    put('broken.webm', 'a')
    put('locked.png', 'a')
    chmodSync(path.join(root, 'locked.png'), 0)
    put('other/a.png', 'a', scratch.dir)
    symlinkSync(path.join(scratch.dir, 'other'), path.join(root, 'dir'))
    mkdirSync(path.join(root, 'folder'))
    const view = await save([
      '../other/a.png',
      '.dfs/a.png',
      'notes.txt',
      'broken.webm',
      'locked.png',
      'dir/a.png',
      'folder',
      'gone.png',
      'good.png',
    ])
    expect(brief(view)).toEqual([
      ['../other/a.png', 'outside'],
      ['.dfs/a.png', 'hidden'],
      ['notes.txt', 'notMedia'],
      ['broken.webm', 'damaged'],
      ['locked.png', 'unreadable'],
      ['dir/a.png', 'link'],
      ['folder', 'folder'],
      ['gone.png', 'missing'],
      ['good.png', 'added'],
    ])
    expect(env.library.count()).toBe(1)
  })

  it('还在写入的不收', async () => {
    const file = put('rec.mp4', 'start')
    const at = Date.now() / 1000
    settle(file, at)
    const writing = setInterval(() => appendFileSync(file, 'more'), 50)
    const view = await save(['rec.mp4'])
    clearInterval(writing)
    expect(brief(view)).toEqual([['rec.mp4', 'changing']])
    expect(env.library.count()).toBe(0)
    expect(parts()).toEqual([])
  })

  it('没有这个项目时说明白', async () => {
    await expect(collector.run('prj_gone', ['a.png'])).rejects.toThrow('没有找到这个项目的目录')
  })
})

describe('停止', () => {
  it('点停止马上停，不留半截；收完的留着', async () => {
    put('a.png', 'a')
    big('big.mp4')
    put('c.png', 'c')
    const job = await collector.run(PROJECT, ['a.png', 'big.mp4', 'c.png'])
    await vi.waitFor(() => expect(collector.view(PROJECT, job.id)?.bytesDone).toBeGreaterThan(1), { timeout: 10_000 })
    expect(collector.busy(PROJECT)).toBe(true)
    expect(await collector.states(PROJECT, ['big.mp4', 'c.png'])).toEqual([
      { path: 'big.mp4', state: 'running', job: job.id },
      { path: 'c.png', state: 'running', job: job.id },
    ])
    expect(await collector.stop(OTHER, job.id)).toBeNull()
    const view = await collector.stop(PROJECT, job.id)
    expect(view).toMatchObject({ ended: true, stopped: true })
    expect(brief(view)).toEqual([
      ['a.png', 'added'],
      ['big.mp4', 'stopped'],
      ['c.png', 'stopped'],
    ])
    expect(parts()).toEqual([])
    expect(collector.busy(PROJECT)).toBe(false)
  })

  it('停掉助手那一轮：正在收的收完，没开始的不收；别的会话不受影响', async () => {
    big('big.mp4')
    put('c.png', 'c')
    const job = await collector.run(PROJECT, ['big.mp4', 'c.png'], 'thr_1')
    await vi.waitFor(() => expect(collector.view(PROJECT, job.id)?.bytesDone).toBeGreaterThan(1), { timeout: 10_000 })
    collector.turnStopped('thr_2')
    expect((await collector.run(PROJECT, ['c.png', 'big.mp4'], 'thr_1')).id).toBe(job.id)
    collector.turnStopped('thr_1')
    const view = await collector.wait(job.id, 60_000)
    expect(brief(view)).toEqual([
      ['big.mp4', 'added'],
      ['c.png', 'stopped'],
    ])
    expect((await collector.run(PROJECT, ['big.mp4', 'c.png'], 'thr_1')).id).not.toBe(job.id)
  }, 90_000)

  it('助手和菜单同时收同一个文件，只拷一次', async () => {
    big('big.mp4')
    const first = await collector.run(PROJECT, ['big.mp4'], 'thr_1')
    const second = await collector.run(PROJECT, ['big.mp4'])
    expect(second.id).not.toBe(first.id)
    const views = [await collector.wait(first.id, 60_000), await collector.wait(second.id, 60_000)]
    expect(views.map((view) => view?.items[0]?.state).sort()).toEqual(['added', 'stored'])
    expect(views.map((view) => view?.bytesDone)).toEqual([BIG, BIG])
  }, 90_000)

  it('没收完先回进度，再要时接着等同一次', async () => {
    big('big.mp4')
    const job = await collector.run(PROJECT, ['big.mp4'], 'thr_1')
    expect(await collector.wait(job.id, 0)).toMatchObject({ ended: false, bytesTotal: BIG })
    const again = await collector.run(PROJECT, ['big.mp4'], 'thr_1')
    expect(again.id).toBe(job.id)
    expect(brief(await collector.wait(again.id, 60_000))).toEqual([['big.mp4', 'added']])
    const third = await collector.run(PROJECT, ['big.mp4'], 'thr_1')
    expect(third.id).not.toBe(job.id)
    expect(brief(await collector.wait(third.id, 60_000))).toEqual([['big.mp4', 'stored']])
  }, 90_000)

  it('换存储目录时等着，换完接着收；关掉插件时停下来清干净', async () => {
    put('a.png', 'a')
    const { config } = env.gate
    await env.gate.apply({ config, moving: true })
    const job = await collector.run(PROJECT, ['a.png'])
    expect(await collector.wait(job.id, 100)).toMatchObject({ ended: false })
    await env.gate.apply({ config, moving: false })
    expect(brief(await collector.wait(job.id, 10_000))).toEqual([['a.png', 'added']])
    big('big.mp4')
    await collector.run(PROJECT, ['big.mp4'])
    await collector.close()
    expect(parts()).toEqual([])
    await expect(collector.run(PROJECT, ['a.png'])).rejects.toThrow()
  })
})

describe('菜单里的状态', () => {
  it('认出已经在库里的；文件改了、素材删了又能收', async () => {
    const file = put('a.png', 'one')
    put('notes.txt', 'x')
    const view = await save(['a.png'])
    expect(await collector.states(PROJECT, ['a.png', 'notes.txt'])).toEqual([
      { path: 'a.png', state: 'stored' },
      { path: 'notes.txt', state: 'refused', refusal: { code: 'notMedia', detail: '.txt' } },
    ])
    put('a.png', 'two')
    expect(await collector.states(PROJECT, ['a.png'])).toEqual([{ path: 'a.png', state: 'ready' }])
    writeFile(file, 'one')
    settle(file)
    expect(await collector.states(PROJECT, ['a.png'])).toEqual([{ path: 'a.png', state: 'stored' }])
    env.library.remove(assetOf(view.items[0]) as string)
    expect(await collector.states(PROJECT, ['a.png'])).toEqual([{ path: 'a.png', state: 'ready' }])
  })

  it('一次开菜单读的总量有上限，读过的记着', async () => {
    for (const name of ['x', 'y', 'z']) put(`${name}.png`, `${name}${'0'.repeat(99)}`)
    await save(['x.png', 'y.png', 'z.png'])
    env.db.exec('DELETE FROM file_hashes')
    collector = makeCollector({ menuReadBytes: 250 })
    const states = async () => (await collector.states(PROJECT, ['x.png', 'y.png', 'z.png'])).map(({ state }) => state)
    expect(await states()).toEqual(['stored', 'stored', 'ready'])
    expect(await states()).toEqual(['stored', 'stored', 'stored'])
  })
})

it('只清一小时没写过的半截文件', async () => {
  const dir = path.join(env.gate.root, 'imports')
  for (const name of ['old.part', 'new.part', 'old.txt']) writeFile(path.join(dir, name), 'x')
  for (const name of ['old.part', 'old.txt']) settle(path.join(dir, name), (Date.now() - STALE_PART_MS) / 1000 - 1)
  await sweepStaleParts(env.gate)
  expect(readdirSync(dir).sort()).toEqual(['new.part', 'old.txt'])
})
