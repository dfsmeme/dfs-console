import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { BROWSE_LIMIT, browseDirectory } from './browse.ts'
import { tempDir, writeFile } from './testing.ts'

let scratch: ReturnType<typeof tempDir>

beforeAll(() => {
  scratch = tempDir('dfs-assets-browse-')
  writeFile(path.join(scratch.dir, 'resources', 'rec', 'r01.mov'), 'x')
  writeFile(path.join(scratch.dir, 'resources', 'voice.m4a'), 'x')
  writeFile(path.join(scratch.dir, 'resources', 'notes.txt'), 'x')
  writeFile(path.join(scratch.dir, 'resources', '.cache', 'hidden.mp4'), 'x')
  for (let i = 0; i <= BROWSE_LIMIT; i++)
    mkdirSync(path.join(scratch.dir, 'many', `d${String(i).padStart(4, '0')}`), { recursive: true })
})

afterAll(() => scratch.remove())

describe('浏览本机目录', () => {
  it('列子目录（含隐藏的，由页面按输入筛），数媒体文件时跳过隐藏的', () => {
    const result = browseDirectory(path.join(scratch.dir, 'resources'), scratch.dir)
    expect(result).toMatchObject({
      ok: true,
      dir: path.join(scratch.dir, 'resources'),
      parent: scratch.dir,
      truncated: false,
      media: 2,
      more: false,
    })
    expect(result.ok && result.entries.map((entry) => entry.name)).toEqual(['.cache', 'rec'])
  })

  it('最多列 1000 个子目录，多了写明', () => {
    const result = browseDirectory(path.join(scratch.dir, 'many'))
    expect(result).toMatchObject({ ok: true, truncated: true, media: 0 })
    expect(result.ok && result.entries).toHaveLength(BROWSE_LIMIT)
  })

  it('~ 按家目录展开，不存在的目录写明', () => {
    expect(browseDirectory('~/resources', scratch.dir)).toMatchObject({
      ok: true,
      dir: path.join(scratch.dir, 'resources'),
    })
    expect(browseDirectory('~/nope', scratch.dir)).toEqual({
      ok: false,
      error: `目录不存在：${path.join(scratch.dir, 'nope')}`,
    })
    expect(browseDirectory('relative')).toEqual({ ok: false, error: '需填写绝对路径（以 / 或 ~ 开头）' })
  })
})
