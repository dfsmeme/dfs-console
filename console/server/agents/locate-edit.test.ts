import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { lineOf, locateEditIn } from './locate-edit.ts'

describe('找要改的那段在第几行', () => {
  let dir = ''
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'locate-edit-'))
    await writeFile(join(dir, 'a.tsx'), 'one\ntwo\nthree\nfour\n')
  })
  afterAll(() => rm(dir, { recursive: true, force: true }))

  it('按换行数算行号，从 1 开始', () => {
    expect(lineOf('one\ntwo\nthree', 0)).toBe(1)
    expect(lineOf('one\ntwo\nthree', 8)).toBe(3)
  })

  it('相对路径按工程目录找；找不到这段或没有这个文件时不写行号', () => {
    const locate = locateEditIn(dir)
    expect(locate('a.tsx', 'three\nfour')).toBe(3)
    expect(locate(join(dir, 'a.tsx'), 'two')).toBe(2)
    expect(locate('a.tsx', 'five')).toBeNull()
    expect(locate('missing.tsx', 'one')).toBeNull()
  })
})
