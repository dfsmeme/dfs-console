import { createHash } from 'node:crypto'
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { appendFile, open, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PULL_TEMP_MARK, pullAssetFile, removeStaleTemps } from './pull.ts'

let root: string
let repo: string
let library: string
const content = Buffer.from('录屏的原始字节'.repeat(5000))
const hash = createHash('sha256').update(content).digest('hex')

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'editor-pull-'))
  repo = path.join(root, 'repo')
  mkdirSync(repo)
  library = path.join(root, 'storage', 'assets', 'files', 'ab', `${hash}.mov`)
  mkdirSync(path.dirname(library), { recursive: true })
  writeFileSync(library, content)
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

function libraryBytes() {
  return readFileSync(library)
}

const fakeReflink = async (from: string, to: string) => {
  copyFileSync(from, to)
}

describe('把素材拉进项目', () => {
  it('同盘不能 reflink 时整份拷，边拷边核对哈希，文件是项目自己的一份', async () => {
    const progress: number[] = []
    const result = await pullAssetFile({
      repoDir: repo,
      repoPath: 'resources/rec/r01.mov',
      source: { kind: 'local', file: library },
      size: content.length,
      hash,
      onProgress: (bytes) => progress.push(bytes),
      reflink: async () => {
        throw Object.assign(new Error('not supported'), { code: 'ENOTSUP' })
      },
    })
    expect(result).toEqual({ ok: true, method: 'copy' })
    const pulled = path.join(repo, 'resources', 'rec', 'r01.mov')
    expect(readFileSync(pulled)).toEqual(content)
    expect(progress.at(-1)).toBe(content.length)
    expect(statSync(pulled).ino).not.toBe(statSync(library).ino)
    expect(statSync(pulled).mode & 0o777).toBe(0o644)
    expect(readdirSync(path.dirname(pulled))).toEqual(['r01.mov'])
  })

  it('工程里改这个文件（覆盖、截断、追加、整个换掉）改不到素材库里的原文件', async () => {
    for (const reflink of [undefined, fakeReflink]) {
      const repoPath = `resources/rec/${reflink ? 'clone' : 'real'}.mov`
      const result = await pullAssetFile({
        repoDir: repo,
        repoPath,
        source: { kind: 'local', file: library },
        size: content.length,
        hash,
        reflink,
      })
      expect(result.ok).toBe(true)
      const pulled = path.join(repo, ...repoPath.split('/'))
      const handle = await open(pulled, 'r+')
      await handle.write(Buffer.from('改了开头'), 0, undefined, 0)
      await handle.close()
      await appendFile(pulled, '追加')
      await writeFile(pulled, '整个覆盖')
      expect(libraryBytes()).toEqual(content)
      expect(statSync(library).nlink).toBe(1)
    }
  })

  it('references/ 这类允许硬链接的：不能 reflink 时硬链接到素材库的原文件，设成只读，不另占空间', async () => {
    const result = await pullAssetFile({
      repoDir: repo,
      repoPath: 'references/录屏/01.mov',
      source: { kind: 'local', file: library },
      size: content.length,
      hash,
      hardlink: true,
      reflink: async () => {
        throw Object.assign(new Error('not supported'), { code: 'ENOTSUP' })
      },
    })
    expect(result).toEqual({ ok: true, method: 'link' })
    const pulled = path.join(repo, 'references', '录屏', '01.mov')
    expect(statSync(pulled).ino).toBe(statSync(library).ino)
    expect(statSync(pulled).mode & 0o777).toBe(0o444)
    expect(readdirSync(path.dirname(pulled))).toEqual(['01.mov'])
  })

  it('允许硬链接的也先试 reflink', async () => {
    expect(
      await pullAssetFile({
        repoDir: repo,
        repoPath: 'references/a.mov',
        source: { kind: 'local', file: library },
        size: content.length,
        hash,
        hardlink: true,
        reflink: fakeReflink,
      }),
    ).toEqual({ ok: true, method: 'reflink' })
  })

  it('能 reflink 时用 reflink，不再读一遍', async () => {
    const result = await pullAssetFile({
      repoDir: repo,
      repoPath: 'remotion/public/assets/r01.mov',
      source: { kind: 'local', file: library },
      size: content.length,
      hash,
      reflink: fakeReflink,
    })
    expect(result).toEqual({ ok: true, method: 'reflink' })
  })

  it('经工作台下载：哈希对不上不留文件', async () => {
    const download = (body: Buffer) => ({
      kind: 'http' as const,
      open: async () => new Response(body),
    })
    expect(
      await pullAssetFile({
        repoDir: repo,
        repoPath: 'remotion/public/assets/a.mov',
        source: download(content),
        size: content.length,
        hash,
      }),
    ).toEqual({ ok: true, method: 'download' })
    const broken = Buffer.from(content)
    broken[0] = 0
    const failed = await pullAssetFile({
      repoDir: repo,
      repoPath: 'remotion/public/assets/b.mov',
      source: download(broken),
      size: content.length,
      hash,
    })
    expect(failed).toEqual({ ok: false, error: '内容与素材库不一致（SHA-256 不同）' })
    expect(readdirSync(path.join(repo, 'remotion', 'public', 'assets'))).toEqual(['a.mov'])
  })

  it('工程里已经有这个文件就不动它', async () => {
    const dest = path.join(repo, 'resources', 'rec', 'r01.mov')
    mkdirSync(path.dirname(dest), { recursive: true })
    writeFileSync(dest, '手放的')
    const result = await pullAssetFile({
      repoDir: repo,
      repoPath: 'resources/rec/r01.mov',
      source: { kind: 'local', file: library },
      size: content.length,
      hash,
    })
    expect(result).toEqual({ ok: true, method: null })
    expect(readFileSync(dest, 'utf8')).toBe('手放的')
  })

  it('收拾上次没拉完的临时文件', async () => {
    const dir = path.join(repo, 'resources', 'rec')
    mkdirSync(dir, { recursive: true })
    writeFileSync(path.join(dir, `.r01.mov${PULL_TEMP_MARK}abcd.part`), 'x')
    writeFileSync(path.join(dir, 'keep.mov'), 'x')
    const alias = `.keep.mov${PULL_TEMP_MARK}4321.part`
    writeFileSync(path.join(dir, alias), 'original')
    await removeStaleTemps([dir, path.join(repo, 'missing')], async (file) => file.endsWith(alias))
    expect(readdirSync(dir).sort()).toEqual([alias, 'keep.mov'])
  })
})
