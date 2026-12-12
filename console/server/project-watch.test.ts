import { chmodSync, mkdirSync, symlinkSync, watch } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { FilesEvent } from '../shared/project-files.ts'
import { openDataDir } from './db.ts'
import { FileSeen, markOfStat } from './file-seen.ts'
import { FilesHub, watchProjectTree } from './project-watch.ts'
import { tempDir, writeText } from './testing.ts'

let scratch: ReturnType<typeof tempDir>
let repo: string

beforeEach(() => {
  scratch = tempDir()
  repo = join(scratch.dir, 'repo')
  writeText(join(repo, 'remotion/src/a.tsx'), '')
  writeText(join(repo, 'remotion/node_modules/x/y/z.js'), '')
  writeText(join(repo, 'node_modules/q/r.js'), '')
  writeText(join(repo, '.git/HEAD'), '')
  writeText(join(repo, 'video/out/.keep'), '')
})

afterEach(() => scratch.remove())

async function waitFor(check: () => boolean, timeoutMs = 4000) {
  const start = Date.now()
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error('等太久')
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

describe('新变化的判定', () => {
  it('新建晚于看过的是新增；挪进来的旧文件 ctime 新，算改动；留 1 秒余量', () => {
    expect(markOfStat({ birthtimeMs: 5000, mtimeMs: 5000, ctimeMs: 5000 }, 1000)).toBe('added')
    expect(markOfStat({ birthtimeMs: 500, mtimeMs: 500, ctimeMs: 5000 }, 1000)).toBe('modified')
    expect(markOfStat({ birthtimeMs: 1500, mtimeMs: 1500, ctimeMs: 1500 }, 1000)).toBeNull()
    expect(markOfStat({ birthtimeMs: 0, mtimeMs: 5000, ctimeMs: 5000 }, 1000)).toBe('modified')
  })
})

describe('Linux 上监听工程目录', () => {
  it('一个目录一个监听，不监听 node_modules 和 .git', () => {
    const watched: string[] = []
    const open = ((path: string, options: object, listener: () => void) => {
      watched.push(path.slice(repo.length + 1))
      return watch(path, options, listener)
    }) as unknown as typeof watch
    const tree = watchProjectTree({ root: repo, platform: 'posix', open, onEvent: () => {}, onError: () => {} })
    tree.close()
    expect(watched.sort()).toEqual(['', 'remotion', 'remotion/src', 'video', 'video/out'])
  })

  it('不顺着链接监听到工程外；读不了的子目录跳过，不整个退成轮询', async () => {
    writeText(join(scratch.dir, 'elsewhere/a/b/c.txt'), '')
    symlinkSync(join(scratch.dir, 'elsewhere'), join(repo, 'linked'))
    mkdirSync(join(repo, 'locked/inner'), { recursive: true })
    chmodSync(join(repo, 'locked'), 0o000)
    const watched: string[] = []
    const open = ((path: string, options: object, listener: () => void) => {
      watched.push(path.slice(repo.length + 1))
      return watch(path, options, listener)
    }) as unknown as typeof watch
    const errors: Error[] = []
    const events: (string | null)[] = []
    const tree = watchProjectTree({
      root: repo,
      platform: 'posix',
      open,
      onEvent: (rel) => events.push(rel),
      onError: (error) => errors.push(error),
    })
    symlinkSync(join(scratch.dir, 'elsewhere/a'), join(repo, 'video/later'))
    await waitFor(() => events.includes('video/later'))
    tree.close()
    chmodSync(join(repo, 'locked'), 0o755)
    expect(errors).toEqual([])
    expect(watched.some((path) => path.includes('linked') || path.includes('later') || path.startsWith('..'))).toBe(
      false,
    )
  })

  it('监听数不够时报错，退成轮询并写明', async () => {
    const db = openDataDir(join(scratch.dir, 'data'))
    const seen = new FileSeen(db)
    const hub = new FilesHub({
      resolve: () => ({ dir: repo }),
      seen,
      platform: 'posix',
      watchTree: (options) => watchProjectTree({ ...options, maxDirs: 2 }),
      pollMs: 50,
      quietMs: 20,
      maxBatchMs: 100,
      writingMs: 50,
    })
    const events: FilesEvent[] = []
    const stop = hub.follow('prj_1', (event) => events.push(event))
    expect(events[0]).toMatchObject({ type: 'snapshot', live: false, liveError: 'ENOSPC' })
    hub.noteListed('prj_1', 'video/out')
    writeText(join(repo, 'video/out/final.mp4'), 'x')
    await waitFor(() => events.some((event) => event.type === 'changed'))
    expect(events.find((event) => event.type === 'changed')).toMatchObject({ dirs: ['video/out'] })
    stop()
    hub.close()
    db.close()
  })

  it('一直在写也每秒最多推一条', async () => {
    const db = openDataDir(join(scratch.dir, 'data'))
    const hub = new FilesHub({ resolve: () => ({ dir: repo }), seen: new FileSeen(db), platform: 'posix' })
    const times: number[] = []
    const stop = hub.follow('prj_1', (event) => {
      if (event.type === 'changed') times.push(Date.now())
    })
    const start = Date.now()
    while (Date.now() - start < 2600) {
      writeText(join(repo, 'video/out/render.mp4'), String(Date.now()))
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    await new Promise((resolve) => setTimeout(resolve, 1200))
    stop()
    hub.close()
    db.close()
    expect(times.length).toBeGreaterThanOrEqual(2)
    for (let index = 1; index < times.length; index += 1)
      expect((times[index] as number) - (times[index - 1] as number)).toBeGreaterThanOrEqual(950)
  }, 10_000)
})
