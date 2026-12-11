import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, statSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  conflictingPrefixes,
  type MoveProgress,
  measurePrefixes,
  moveStorage,
  prefixesToMove,
  removePrefixes,
} from './storage-move.ts'
import { tempDir, writeText } from './testing.ts'

let root: ReturnType<typeof tempDir>
let from: string
let to: string

beforeEach(() => {
  root = tempDir('dfs-storage-move-')
  from = join(root.dir, 'old')
  to = join(root.dir, 'new')
  mkdirSync(to, { recursive: true })
  writeText(join(from, 'assets', 'files', 'ab', 'abc.mov'), Buffer.alloc(300_000, 7))
  writeText(join(from, 'assets', 'uploads', 'u1.part'), 'partial')
  writeText(join(from, 'capture', 'x.txt'), 'capture')
  mkdirSync(join(from, 'assets', 'empty'))
})

afterEach(() => {
  chmodSync(root.dir, 0o755)
  for (const dir of [from, to]) if (existsSync(dir)) chmodSync(dir, 0o755)
  root.remove()
})

function read(base: string, rel: string) {
  return readFileSync(join(base, rel))
}

describe('搬存储目录', () => {
  it('只搬里面有文件的前缀，查新目录里同名前缀有没有文件', async () => {
    mkdirSync(join(from, 'intel'))
    expect(await prefixesToMove(from, ['assets/', 'capture/', 'intel/', 'storyboard/'])).toEqual([
      'assets/',
      'capture/',
    ])
    mkdirSync(join(to, 'assets'))
    expect(await conflictingPrefixes(to, ['assets/', 'capture/'])).toEqual([])
    writeText(join(to, 'capture', 'y'), 'y')
    expect(await conflictingPrefixes(to, ['assets/', 'capture/'])).toEqual(['capture/'])
  })

  it('同一块盘直接挪（改名），新目录里空的同名目录先去掉', async () => {
    mkdirSync(join(to, 'assets'))
    const result = await moveStorage({ from, to, prefixes: ['assets/', 'capture/'] })
    expect(result).toMatchObject({ ok: true, mode: 'rename' })
    expect(read(to, 'assets/files/ab/abc.mov').length).toBe(300_000)
    expect(read(to, 'capture/x.txt').toString()).toBe('capture')
    expect(existsSync(join(from, 'assets'))).toBe(false)
    expect(existsSync(join(to, 'assets', 'empty'))).toBe(true)
  })

  it('跨盘时拷过去、逐个核对，原来的留着，确认后才删；进度按字节和文件数算', async () => {
    symlinkSync('files/ab/abc.mov', join(from, 'assets', 'latest'))
    const mtime = statSync(join(from, 'assets', 'files', 'ab', 'abc.mov')).mtimeMs
    const progress: MoveProgress[] = []
    const result = await moveStorage({
      from,
      to,
      prefixes: ['assets/', 'capture/'],
      sameDevice: async () => false,
      onProgress: (p) => progress.push(p),
    })
    if (!result.ok) throw new Error(result.error)
    expect(result.mode).toBe('copy')
    expect(read(to, 'assets/files/ab/abc.mov').equals(Buffer.alloc(300_000, 7))).toBe(true)
    expect(read(to, 'assets/uploads/u1.part').toString()).toBe('partial')
    expect(readlinkSync(join(to, 'assets', 'latest'))).toBe('files/ab/abc.mov')
    expect(lstatSync(join(to, 'assets', 'empty')).isDirectory()).toBe(true)
    expect(Math.abs(statSync(join(to, 'assets', 'files', 'ab', 'abc.mov')).mtimeMs - mtime)).toBeLessThan(0.01)
    expect(existsSync(join(from, 'assets', 'files', 'ab', 'abc.mov'))).toBe(true)
    const copying = progress.filter((p) => p.phase === 'moving').at(-1)
    expect(copying).toMatchObject({ doneBytes: 300_014, totalBytes: 300_014, doneFiles: 3, totalFiles: 3 })
    expect(progress.at(-1)).toMatchObject({ phase: 'verifying', doneFiles: 3, doneBytes: 300_014 })
    expect(await measurePrefixes(from, ['assets/', 'capture/'])).toEqual([
      { prefix: 'assets/', files: 2, bytes: 300_007 },
      { prefix: 'capture/', files: 1, bytes: 7 },
    ])
    expect(await removePrefixes(from, ['assets/', 'capture/'])).toEqual([])
    expect(existsSync(join(from, 'assets'))).toBe(false)
    expect(existsSync(join(from, 'capture'))).toBe(false)
  })

  it.each(['EXDEV', 'EPERM', 'EBUSY'])('改名遇到 %s 就改成拷', async (code) => {
    const result = await moveStorage({
      from,
      to,
      prefixes: ['assets/'],
      sameDevice: async () => true,
      renameDir: async () => {
        throw Object.assign(new Error(code), { code })
      },
    })
    expect(result).toMatchObject({ ok: true, mode: 'copy' })
    expect(read(to, 'assets/uploads/u1.part').toString()).toBe('partial')
  })

  it('拷到一半读不了：新目录里拷了的删掉，原来的不动，写明是哪个文件', async () => {
    chmodSync(join(from, 'capture', 'x.txt'), 0o000)
    const result = await moveStorage({ from, to, prefixes: ['assets/', 'capture/'], sameDevice: async () => false })
    chmodSync(join(from, 'capture', 'x.txt'), 0o644)
    expect(result).toEqual({ ok: false, error: '复制 capture/x.txt 失败：没有权限（EACCES）' })
    expect(existsSync(join(to, 'assets'))).toBe(false)
    expect(existsSync(join(to, 'capture'))).toBe(false)
    expect(read(from, 'assets/files/ab/abc.mov').length).toBe(300_000)
    expect(read(from, 'capture/x.txt').toString()).toBe('capture')
  })

  it('核对不上：新目录里的删掉，原来的不动', async () => {
    const result = await moveStorage({
      from,
      to,
      prefixes: ['assets/'],
      sameDevice: async () => false,
      hashFile: async () => '0'.repeat(64),
    })
    expect(result).toEqual({
      ok: false,
      error: expect.stringMatching(/^核对 assets\/.+ 失败：复制后的内容与原文件不一致$/),
    })
    expect(existsSync(join(to, 'assets'))).toBe(false)
    expect(read(from, 'assets/uploads/u1.part').toString()).toBe('partial')
  })

  it('改名中途失败：已经挪过去的挪回来', async () => {
    let calls = 0
    const result = await moveStorage({
      from,
      to,
      prefixes: ['assets/', 'capture/'],
      sameDevice: async () => true,
      renameDir: async (a, b) => {
        calls++
        if (calls === 2) throw Object.assign(new Error('io'), { code: 'EIO' })
        const { rename } = await import('node:fs/promises')
        await rename(a, b)
      },
    })
    expect(result).toEqual({ ok: false, error: '移动 capture/ 失败：读写错误（EIO）' })
    expect(read(from, 'assets/files/ab/abc.mov').length).toBe(300_000)
    expect(existsSync(join(to, 'assets'))).toBe(false)
  })

  it('改名中途被占用：挪过去的挪回来，整批改成拷', async () => {
    let calls = 0
    const result = await moveStorage({
      from,
      to,
      prefixes: ['assets/', 'capture/'],
      sameDevice: async () => true,
      renameDir: async (a, b) => {
        calls++
        if (calls === 2) throw Object.assign(new Error('busy'), { code: 'EBUSY' })
        const { rename } = await import('node:fs/promises')
        await rename(a, b)
      },
    })
    expect(result).toEqual({ ok: true, mode: 'copy' })
    expect(read(from, 'assets/files/ab/abc.mov').length).toBe(300_000)
    expect(read(to, 'capture/x.txt').toString()).toBe('capture')
  })

  it('没有要搬的前缀时什么都不做', async () => {
    expect(await moveStorage({ from, to, prefixes: [] })).toMatchObject({ ok: true })
    expect(existsSync(join(from, 'assets'))).toBe(true)
  })
})
