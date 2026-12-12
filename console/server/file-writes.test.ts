import { existsSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { TRASH_KEEP_MS } from '../shared/project-files.ts'
import { findRefs, refNeedles } from './file-refs.ts'
import {
  emptyTrash,
  type FileWriteError,
  listTrash,
  purgeOldTrash,
  queueWrite,
  renameEntry,
  restoreBatch,
  retryBusy,
  trashEntries,
  writablePath,
  writableSegments,
} from './file-writes.ts'
import { tempDir, writeText } from './testing.ts'

let scratch: ReturnType<typeof tempDir>
let root: string

beforeEach(() => {
  scratch = tempDir()
  root = join(scratch.dir, 'p')
  writeText(join(root, 'public/clip.mp4'), 'v')
  writeText(join(root, 'src/scene.tsx'), "const a = staticFile('clip.mp4')\nconst b = 'public/clip.mp4'\n")
  writeText(join(root, 'notes/a.md'), 'see notes/a.md\n')
  writeText(join(root, 'node_modules/x/index.js'), 'public/clip.mp4')
  writeText(join(root, 'out/log.txt'), 'public/clip.mp4')
  writeText(join(root, '.dfs/assets.json'), '{"assets":[{"id":"a1","path":"public/clip.mp4"}]}\n')
})

afterEach(() => scratch.remove())

function errorOf(work: () => unknown) {
  try {
    work()
  } catch (error) {
    return error as FileWriteError
  }
  return null
}

describe('写路径', () => {
  it('拒绝根、.git、.dfs、链接、保留名和结尾的点', () => {
    for (const bad of ['', '.', '..', '../x', '/etc', 'C:\\x', 'a\\b', '.git/x', '.dfs/trash', 'CON', 'a./b', 'a?b'])
      expect(writableSegments(bad), bad).toBeNull()
    expect(writableSegments('public/clip.mp4')).toEqual(['public', 'clip.mp4'])
    mkdirSync(join(scratch.dir, 'out-there'))
    symlinkSync(join(scratch.dir, 'out-there'), join(root, 'link'))
    expect(errorOf(() => writablePath(root, 'link'))?.status).toBe(400)
    expect(errorOf(() => writablePath(root, 'missing.txt'))?.status).toBe(404)
  })

  it('改名：查名字、同名不改、只改大小写在 Windows 上走临时名', async () => {
    await expect(renameEntry(root, 'notes/a.md', 'a.md')).rejects.toMatchObject({ status: 400 })
    await expect(renameEntry(root, 'notes/a.md', 'b/c.md')).rejects.toMatchObject({ status: 400 })
    await expect(renameEntry(root, 'notes/a.md', '.hidden')).rejects.toMatchObject({ status: 400 })
    writeText(join(root, 'notes/b.md'), 'b')
    await expect(renameEntry(root, 'notes/a.md', 'b.md')).rejects.toMatchObject({ status: 409 })
    expect(await renameEntry(root, 'notes/a.md', 'c.md')).toBe('notes/c.md')
    expect(existsSync(join(root, 'notes/c.md'))).toBe(true)
    expect(await renameEntry(root, 'notes/c.md', 'C.md', { platform: 'win32' })).toBe('notes/C.md')
    expect(existsSync(join(root, 'notes/C.md'))).toBe(true)
  })

  it('同一个工程的写操作排队', async () => {
    const order: string[] = []
    const slow = queueWrite('p', async () => {
      await new Promise((resolve) => setTimeout(resolve, 30))
      order.push('slow')
    })
    const fast = queueWrite('p', async () => order.push('fast'))
    await Promise.all([slow, fast])
    expect(order).toEqual(['slow', 'fast'])
  })

  it('Windows 上文件被占用时每 200ms 重试，2 秒后写明', async () => {
    let clock = 0
    const sleeps: number[] = []
    const options = {
      platform: 'win32' as const,
      now: () => clock,
      sleep: async (ms: number) => {
        sleeps.push(ms)
        clock += ms
      },
    }
    let calls = 0
    const busy = Object.assign(new Error('busy'), { code: 'EBUSY' })
    const value = await retryBusy(
      () => {
        calls += 1
        if (calls < 3) throw busy
        return 'done'
      },
      'x.txt',
      options,
    )
    expect(value).toBe('done')
    expect(sleeps).toEqual([200, 200])
    await expect(
      retryBusy(
        () => {
          throw busy
        },
        'x.txt',
        options,
      ),
    ).rejects.toMatchObject({ status: 423 })
    expect(sleeps.length).toBe(12)
    await expect(
      retryBusy(
        () => {
          throw busy
        },
        'x.txt',
        { ...options, platform: 'posix' },
      ),
    ).rejects.toThrow('busy')
  })
})

describe('回收区', () => {
  it('一批挪进去、写 .gitignore 和记录；恢复时原路径占了就放成"(恢复)"', async () => {
    const batch = await trashEntries(root, ['notes', 'notes/a.md', 'public/clip.mp4'], 't1')
    if (batch === 'cross-device') throw new Error('unexpected')
    expect(batch.items.map((item) => item.path)).toEqual(['notes', 'public/clip.mp4'])
    expect(batch.threadId).toBe('t1')
    expect(existsSync(join(root, 'notes'))).toBe(false)
    expect(readFileSync(join(root, '.dfs/trash/.gitignore'), 'utf8')).toBe('*\n')
    expect(existsSync(join(root, '.dfs/trash', batch.id, 'notes/a.md'))).toBe(true)
    expect(listTrash(root).map((item) => item.id)).toEqual([batch.id])
    writeText(join(root, 'public/clip.mp4'), 'new')
    const restored = await restoreBatch(root, batch.id)
    expect(restored).toEqual(['notes', 'public/clip (恢复).mp4'])
    expect(readFileSync(join(root, 'public/clip (恢复).mp4'), 'utf8')).toBe('v')
    expect(listTrash(root)).toEqual([])
  })

  it('30 天前的批次清掉；清空', async () => {
    let clock = Date.now() - TRASH_KEEP_MS - 1000
    const old = await trashEntries(root, ['notes/a.md'], null, { now: () => clock })
    clock = Date.now()
    const fresh = await trashEntries(root, ['src/scene.tsx'], null, { now: () => clock })
    if (old === 'cross-device' || fresh === 'cross-device') throw new Error('unexpected')
    expect(purgeOldTrash(root)).toBe(1)
    expect(listTrash(root).map((item) => item.id)).toEqual([fresh.id])
    emptyTrash(root)
    expect(listTrash(root)).toEqual([])
    expect(existsSync(join(root, '.dfs/trash', fresh.id))).toBe(false)
  })
})

describe('查引用', () => {
  it('查文本文件和素材清单，也查去掉 public/ 的写法，跳过 node_modules 和 out', () => {
    expect(refNeedles(['public/clip.mp4'])).toEqual(['public/clip.mp4', 'clip.mp4'])
    const found = findRefs(root, ['public/clip.mp4'])
    expect(found.complete).toBe(true)
    expect(found.refs.map((ref) => `${ref.file}:${ref.line}`)).toEqual([
      '.dfs/assets.json:1',
      'src/scene.tsx:1',
      'src/scene.tsx:2',
    ])
  })

  it('目录按"目录/"查；前后连着别的名字的不算', () => {
    writeText(join(root, 'docs/x.md'), 'npx hyperframes notes <topic>\nopen notes/a.md\nmy-notes/a.md\n')
    writeText(join(root, 'src/y.ts'), "'public/clip.mp4x'\n'public/clip.mp4.bak'\n")
    const found = findRefs(root, ['notes'])
    expect(found.refs.map((ref) => `${ref.file}:${ref.line}`)).toEqual(['docs/x.md:2', 'notes/a.md:1'])
    const clip = findRefs(root, ['public/clip.mp4'])
    expect(clip.refs.map((ref) => `${ref.file}:${ref.line}`)).toContain('src/y.ts:2')
    expect(clip.refs.map((ref) => `${ref.file}:${ref.line}`)).not.toContain('src/y.ts:1')
  })

  it('超时写明没查完', () => {
    let clock = 0
    const found = findRefs(root, ['public/clip.mp4'], { now: () => (clock += 1000), deadlineMs: 1500 })
    expect(found.complete).toBe(false)
  })
})
