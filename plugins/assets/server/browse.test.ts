import { symlinkSync } from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { browseDirectory } from './browse.ts'
import { tempDir, writeFile } from './testing.ts'

let scratch: ReturnType<typeof tempDir>

beforeAll(() => {
  scratch = tempDir('dfs-assets-browse-')
  writeFile(path.join(scratch.dir, 'resources', 'rec', 'r01.mov'), 'x')
  writeFile(path.join(scratch.dir, 'resources', 'voice.m4a'), 'x')
  writeFile(path.join(scratch.dir, 'resources', 'notes.txt'), 'x')
  writeFile(path.join(scratch.dir, 'resources', '.cache', 'hidden.mp4'), 'x')
  symlinkSync(path.join(scratch.dir, 'resources'), path.join(scratch.dir, 'alias'))
})
afterAll(() => scratch.remove())
describe('预扫目录', () => {
  it('拒绝目录链接和不存在的路径', async () => {
    expect(await browseDirectory('~/alias', scratch.dir)).toEqual({ ok: false, error: '软链接，已跳过' })
    expect(await browseDirectory('~/nope', scratch.dir)).toEqual({
      ok: false,
      error: `目录不存在：${path.join(scratch.dir, 'nope')}`,
    })
  })
})
