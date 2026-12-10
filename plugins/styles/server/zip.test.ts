import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { crc32 } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import { Blobs } from './blobs.ts'
import { makeZip, tempDir, type ZipEntryInput } from './testing.ts'
import { cleanEntryPath, decodeEntryName, readPackage, SKIP, stripSingleTop } from './zip.ts'

let temp: ReturnType<typeof tempDir> | null = null

afterEach(() => {
  temp?.cleanup()
  temp = null
})

function gbkBytes(text: string) {
  const table: Record<string, number[]> = {
    风: [0xb7, 0xe7],
    格: [0xb8, 0xf1],
    中: [0xd6, 0xd0],
    文: [0xce, 0xc4],
    索: [0xcb, 0xf7],
    引: [0xd2, 0xfd],
  }
  return Buffer.from([...text].flatMap((char) => table[char] ?? [char.charCodeAt(0)]))
}

async function read(entries: readonly ZipEntryInput[], limits?: { entries: number; unpacked: number }) {
  temp = tempDir()
  const file = path.join(temp.dir, 'pack.zip')
  writeFileSync(file, makeZip(entries))
  const blobs = new Blobs(temp.dir)
  const result = await readPackage(file, blobs, limits)
  return { result, blobs }
}

describe('认文件名', () => {
  it('有 UTF-8 标记的按 UTF-8；没有标记的先试 UTF-8，不是就按 GBK；ASCII 原样', () => {
    expect(decodeEntryName(Buffer.from('案例/参考图.jpg'), 0x800, [])).toBe('案例/参考图.jpg')
    expect(decodeEntryName(Buffer.from('案例/参考图.jpg'), 0, [])).toBe('案例/参考图.jpg')
    expect(decodeEntryName(gbkBytes('00_索引.md'), 0, [])).toBe('00_索引.md')
    expect(decodeEntryName(gbkBytes('中文/a.txt'), 0, [])).toBe('中文/a.txt')
    expect(decodeEntryName(Buffer.from('app/index.html'), 0, [])).toBe('app/index.html')
  })

  it('Info-ZIP 的 Unicode 路径对得上原名时用它', () => {
    const raw = gbkBytes('中文.md')
    const name = Buffer.from('中文.md')
    const data = Buffer.concat([Buffer.from([1]), Buffer.alloc(4), name])
    data.writeUInt32LE(crc32(raw), 1)
    expect(decodeEntryName(raw, 0, [{ id: 0x7075, data }])).toBe('中文.md')
    data.writeUInt32LE(0, 1)
    expect(decodeEntryName(Buffer.from('a.md'), 0, [{ id: 0x7075, data }])).toBe('a.md')
  })
})

describe('路径', () => {
  it.each([
    ['/etc/passwd', SKIP.absolute()],
    ['C:/x.txt', SKIP.absolute()],
    ['C:\\x.txt', SKIP.absolute()],
    ['a/../../b', SKIP.parent()],
    ['..\\b', SKIP.parent()],
    ['a\u0001b', SKIP.control()],
    ['__MACOSX/._a', SKIP.mac()],
    ['a/.DS_Store', SKIP.mac()],
  ])('%s 不收：%s', (name, reason) => {
    expect(cleanEntryPath(name)).toEqual({ ok: false, reason })
  })

  it('反斜杠当目录分隔，去掉 . 和空段，认出目录', () => {
    expect(cleanEntryPath('a\\b\\c.md')).toEqual({ ok: true, path: 'a/b/c.md', directory: false })
    expect(cleanEntryPath('./a//b/')).toEqual({ ok: true, path: 'a/b', directory: true })
  })

  it('只有一个顶层目录时去掉这一层', () => {
    expect(stripSingleTop(['pkg/a.md', 'pkg/b/c.md'])).toEqual(['a.md', 'b/c.md'])
    expect(stripSingleTop(['pkg/a.md', 'b.md'])).toEqual(['pkg/a.md', 'b.md'])
    expect(stripSingleTop(['pkg/a.md', 'other/b.md'])).toEqual(['pkg/a.md', 'other/b.md'])
  })
})

describe('读压缩包', () => {
  it('收下普通文件、去掉唯一的顶层目录，跳过的写明原因；内容存进去', async () => {
    const { result, blobs } = await read([
      { name: '风格/', data: '' },
      { name: '风格/00_索引.md', data: '# 索引', utf8: true },
      { name: gbkBytes('风格/中文.txt'), data: '正文' },
      { name: gbkBytes('风格/索引.txt'), data: gbkBytes('中文') },
      { name: '风格/../逃出去.txt', data: 'x' },
      { name: '/abs.txt', data: 'x' },
      { name: '风格/link', data: '00_索引.md', mode: 0o120777, utf8: true },
      { name: '风格/fifo', data: '', mode: 0o010644, utf8: true },
      { name: '风格/a.bin', data: Buffer.from([0, 1, 2]), method: 0 },
      { name: '风格/坏的.txt', data: 'abc', crc: 1, utf8: true },
      { name: '风格/00_索引.MD', data: 'dup', utf8: true },
    ])
    if (!result.ok) throw new Error(result.error)
    expect(result.files.map((file) => [file.path, file.kind, file.size])).toEqual([
      ['00_索引.md', 'markdown', 8],
      ['a.bin', 'other', 3],
      ['中文.txt', 'text', 6],
      ['索引.txt', 'text', 4],
    ])
    expect(result.skipped).toEqual([
      { path: '风格/../逃出去.txt', reason: SKIP.parent() },
      { path: '/abs.txt', reason: SKIP.absolute() },
      { path: '风格/link', reason: SKIP.link() },
      { path: '风格/fifo', reason: SKIP.special() },
      { path: '风格/00_索引.MD', reason: SKIP.duplicate() },
      { path: '坏的.txt', reason: SKIP.corrupt() },
    ])
    expect(blobs.read(result.files[0]?.hash ?? '')?.toString()).toBe('# 索引')
  })

  it('条目太多、解开太大的整个不收', async () => {
    const entries = [
      { name: 'a.txt', data: 'aaaa' },
      { name: 'b.txt', data: 'bbbb' },
    ]
    expect((await read(entries, { entries: 1, unpacked: 100 })).result).toEqual({ ok: false, error: '条目超过 1 个' })
    temp?.cleanup()
    expect((await read(entries, { entries: 10, unpacked: 6 })).result).toMatchObject({ ok: false })
  })

  it('不是 zip 的写明', async () => {
    temp = tempDir()
    const file = path.join(temp.dir, 'x.zip')
    writeFileSync(file, 'not a zip')
    expect(await readPackage(file, new Blobs(temp.dir))).toMatchObject({ ok: false })
  })
})
