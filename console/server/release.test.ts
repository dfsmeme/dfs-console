import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { releaseOf } from './release.ts'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function file(text: string) {
  const dir = mkdtempSync(join(tmpdir(), 'release-'))
  dirs.push(dir)
  const path = join(dir, 'version.json')
  writeFileSync(path, text)
  return path
}

describe('整包版本号', () => {
  it('服务包里读 version.json 的版本和构建号', () => {
    expect(releaseOf(file('{"version":"0.5.0","build":"20261216T010203Z.abcdef123456"}'))).toBe(
      '0.5.0+20261216T010203Z.abcdef123456',
    )
  })

  it('没有、读不了、字段不对的都当没有', () => {
    expect(releaseOf(join(tmpdir(), 'no-such-dir-0193', 'version.json'))).toBeNull()
    expect(releaseOf(file('nope'))).toBeNull()
    expect(releaseOf(file('{"version":"0.5.0","build":"a b"}'))).toBeNull()
  })
})
