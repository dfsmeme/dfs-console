import { chmodSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { BrowseResponse } from '../shared/api.ts'
import { BROWSE_LIMIT, browseDirectory } from './browse.ts'
import { issuePairingCode } from './pairing-codes.ts'
import { makeVideoRepo, startTestConsole, tempDir } from './testing.ts'

let scratch: ReturnType<typeof tempDir>
let home: string
const cleanups: (() => unknown)[] = []

beforeEach(() => {
  scratch = tempDir()
  home = scratch.dir
})

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
  scratch.remove()
})

function entries(result: BrowseResponse) {
  if (!result.ok) throw new Error(result.error)
  return result.entries.map((entry) => [entry.name, entry.video])
}

describe('浏览目录', () => {
  it('只列子目录（含指向目录的链接和隐藏目录），按名字排，标出视频工程', () => {
    makeVideoRepo(home, 'dfs/002_b')
    makeVideoRepo(home, 'dfs/001_a')
    mkdirSync(join(home, 'dfs', '.cache'))
    mkdirSync(join(home, 'dfs', 'notes'))
    writeFileSync(join(home, 'dfs', 'README.md'), 'x')
    symlinkSync(join(home, 'dfs', '001_a'), join(home, 'dfs', 'linked'))
    symlinkSync(join(home, 'dfs', 'README.md'), join(home, 'dfs', 'file-link'))
    const result = browseDirectory('~/dfs/', home)
    expect(result).toMatchObject({ ok: true, dir: join(home, 'dfs'), video: false, truncated: false })
    expect(entries(result)).toEqual([
      ['.cache', false],
      ['001_a', true],
      ['002_b', true],
      ['linked', true],
      ['notes', false],
    ])
    if (result.ok) expect(result.entries[1].path).toBe(join(home, 'dfs', '001_a'))
  })

  it('列视频工程自己时标出它是视频工程', () => {
    makeVideoRepo(home, 'dfs/003_c')
    expect(browseDirectory('~/dfs/003_c/', home)).toMatchObject({ ok: true, video: true })
  })

  it('~ 是家目录，. 和 .. 规整掉', () => {
    mkdirSync(join(home, 'a', 'b'), { recursive: true })
    expect(browseDirectory('~', home)).toMatchObject({ ok: true, dir: home })
    expect(browseDirectory(`${home}/a/b/..`, home)).toMatchObject({ ok: true, dir: join(home, 'a') })
  })

  it('相对路径、不存在、不是目录写明原因', () => {
    writeFileSync(join(home, 'file.txt'), 'x')
    expect(browseDirectory('dfs/', home)).toEqual({ ok: false, error: '需填写绝对路径（以 / 或 ~ 开头）' })
    expect(browseDirectory('~/missing/', home)).toEqual({ ok: false, error: '目录不存在：~/missing' })
    expect(browseDirectory('~/file.txt', home)).toEqual({ ok: false, error: '不是目录：~/file.txt' })
  })

  it('家目录和它的上级标出来，里面的目录不标', () => {
    mkdirSync(join(home, 'inner', 'deep'), { recursive: true })
    const user = join(home, 'inner')
    const homes = (dir: string) => {
      const result = browseDirectory(dir, user)
      if (!result.ok) throw new Error(result.error)
      return [result.home, result.entries.map((entry) => [entry.name, entry.home])]
    }
    expect(homes(home)).toEqual([true, [['inner', true]]])
    expect(homes(user)).toEqual([true, [['deep', false]]])
    expect(homes(join(user, 'deep'))).toEqual([false, []])
  })

  it.skipIf(process.getuid?.() === 0)('没权限读的当空目录', () => {
    const locked = join(home, 'locked')
    mkdirSync(join(locked, 'inside'), { recursive: true })
    chmodSync(locked, 0o300)
    cleanups.push(() => chmodSync(locked, 0o700))
    expect(browseDirectory(locked, home)).toEqual({
      ok: true,
      dir: locked,
      video: false,
      home: false,
      entries: [],
      truncated: false,
    })
  })

  it(`最多列 ${BROWSE_LIMIT} 个`, () => {
    for (let i = 0; i < BROWSE_LIMIT + 2; i++) mkdirSync(join(home, String(i).padStart(4, '0')))
    const result = browseDirectory(home, home)
    expect(result.ok && result.entries.length).toBe(BROWSE_LIMIT)
    expect(result.ok && result.truncated).toBe(true)
  })

  it('接口要会话，用工作台的家目录展开 ~', async () => {
    const c = await startTestConsole({ home })
    cleanups.push(c.close)
    mkdirSync(join(home, 'videos'))
    expect((await fetch(`${c.origin}/api/browse?path=~/`)).status).toBe(401)
    const { code } = issuePairingCode(c.db)
    const paired = await fetch(`${c.origin}/api/pair`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: code }),
    })
    const cookie = (paired.headers.get('set-cookie') ?? '').split(';')[0]
    const res = await fetch(`${c.origin}/api/browse?path=${encodeURIComponent('~/')}`, { headers: { cookie } })
    const result = (await res.json()) as BrowseResponse
    expect(result.ok && result.dir).toBe(home)
    expect(result.ok && result.entries.map((entry) => entry.name)).toContain('videos')
  })
})
