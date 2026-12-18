import { readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { type AssetFileSource, callAssetFile, safeFileName } from './asset-file.ts'
import { tempDir, writeFile } from './testing.ts'

const ID = 'ast_01JD0000000000000000000001'
const THREAD = 'thr_0f688b72-0cd5-480c-9cf5-558299480000'

let dir: ReturnType<typeof tempDir>
let files: AssetFileSource
let original: string

function textOf(result: Awaited<ReturnType<typeof callAssetFile>>) {
  return (result.content[0] as { text: string }).text
}

beforeEach(() => {
  dir = tempDir()
  original = path.join(dir.dir, 'storage', 'ab', 'cd.mp3')
  writeFile(original, 'mp3 bytes')
  files = {
    cacheDir: path.join(dir.dir, 'cache'),
    record: (id) => (id === ID ? { id, name: '12月14日(1).mp3', source: original } : null),
  }
})

afterEach(() => dir.remove())

describe('取原件（0203）', () => {
  it('放进这个对话的只读目录，名字照原样，回路径；再取同一个不重放', async () => {
    const result = await callAssetFile(files, { asset_id: ID }, THREAD)
    const file = path.join(dir.dir, 'cache', 'threads', THREAD, ID, '12月14日(1).mp3')
    expect(result.isError).toBeUndefined()
    expect(textOf(result)).toContain(file)
    expect(readFileSync(file, 'utf8')).toBe('mp3 bytes')
    expect(statSync(file).mode & 0o222).toBe(0)
    const again = await callAssetFile(files, { asset_id: ID }, THREAD)
    expect(textOf(again)).toContain(file)
  })

  it('不是工作台开的对话、对话 ID 不像样的不给', async () => {
    expect(textOf(await callAssetFile(files, { asset_id: ID }, null))).toBe('只有工作台开的对话能取原件')
    expect(textOf(await callAssetFile(files, { asset_id: ID }, '../../etc'))).toBe('只有工作台开的对话能取原件')
  })

  it('素材不在、原件读不到分开说', async () => {
    expect(textOf(await callAssetFile(files, { asset_id: 'ast_x' }, THREAD))).toBe('素材库里没有 ast_x')
    rmSync(original)
    const gone = await callAssetFile(files, { asset_id: ID }, THREAD)
    expect(gone.isError).toBe(true)
    expect(textOf(gone)).toMatch(/^读不到「12月14日\(1\)\.mp3」的原件（ENOENT）/)
  })

  it('原件换了内容（大小不同）时重新放一份', async () => {
    await callAssetFile(files, { asset_id: ID }, THREAD)
    rmSync(original)
    writeFileSync(original, 'longer mp3 bytes')
    const result = await callAssetFile(files, { asset_id: ID }, THREAD)
    expect(readFileSync(textOf(result).split('：')[1]?.split('\n')[0] as string, 'utf8')).toBe('longer mp3 bytes')
  })

  it('文件名里不能用的字换掉，空了用素材 ID', () => {
    expect(safeFileName('a/b:c?.mp3', ID)).toBe('a_b_c_.mp3')
    expect(safeFileName('..', ID)).toBe(ID)
  })

  it('长中文名按字节截短、留着扩展名，Windows 的保留名加前缀', () => {
    const long = safeFileName(`${'录'.repeat(200)}.mp3`, ID)
    expect(Buffer.byteLength(long)).toBeLessThanOrEqual(200)
    expect(long.endsWith('录.mp3')).toBe(true)
    expect(safeFileName('CON.mp3', ID)).toBe('_CON.mp3')
    expect(safeFileName('nul', ID)).toBe('_nul')
  })

  it('素材库里的原件不跟着变成只读，也不和取出来的共用一个文件', async () => {
    const before = statSync(original)
    const file = textOf(await callAssetFile(files, { asset_id: ID }, THREAD))
      .split('：')[1]
      ?.split('\n')[0] as string
    const after = statSync(original)
    expect(after.mode).toBe(before.mode)
    expect(after.nlink).toBe(1)
    expect(statSync(file).ino).not.toBe(after.ino)
  })

  it('同一个素材同时取两次，两次都拿到', async () => {
    const [a, b] = await Promise.all([
      callAssetFile(files, { asset_id: ID }, THREAD),
      callAssetFile(files, { asset_id: ID }, THREAD),
    ])
    expect(a.isError).toBeUndefined()
    expect(b.isError).toBeUndefined()
  })
})
