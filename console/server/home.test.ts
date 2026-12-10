import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadConfig } from './config.ts'
import { migrateLegacyHome } from './home.ts'
import { tempDir } from './testing.ts'

function write(file: string, text: string) {
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(file, text)
}

describe('数据、设置和缓存放在一个目录', () => {
  it('默认是 ~/.dfs-console，插件的缓存在 cache/ 下、数据在 data/ 下，旧目录按 XDG 的规矩算', () => {
    const config = loadConfig({ XDG_DATA_HOME: '/x/data', XDG_CACHE_HOME: '/x/cache' })
    expect(config.home).toBe(join(homedir(), '.dfs-console'))
    expect(config.dataDir).toBe(config.home)
    expect(config.cacheDir).toBe(join(config.home, 'cache'))
    expect(config.pluginDataDir).toBe(join(config.home, 'data'))
    expect(config.legacy).toEqual({ data: '/x/data/dfs-console', cache: '/x/cache/dfs-console' })
  })

  it('DFS_CONSOLE_HOME 换了目录时不碰旧目录', () => {
    const config = loadConfig({ DFS_CONSOLE_HOME: '/tmp/somewhere' })
    expect(config.home).toBe('/tmp/somewhere')
    expect(config.legacy).toBeNull()
  })
})

describe('第一次启动时把旧目录挪过来', () => {
  let dir: ReturnType<typeof tempDir>
  let home: string
  let cacheDir: string
  let legacy: { data: string; cache: string }

  beforeEach(() => {
    dir = tempDir()
    home = join(dir.dir, 'home')
    cacheDir = join(home, 'cache')
    legacy = { data: join(dir.dir, 'old-data'), cache: join(dir.dir, 'old-cache') }
  })

  afterEach(() => dir.remove())

  it('数据库、检查点、图片和插件的缓存都挪过来，旧目录空了就删掉', () => {
    write(join(legacy.data, 'console.db'), 'db')
    write(join(legacy.data, 'console.db-wal'), 'wal')
    write(join(legacy.data, 'checkpoints', 'prj.git', 'HEAD'), 'ref')
    write(join(legacy.data, 'media', 'a.jpg'), 'jpg')
    write(join(legacy.cache, 'editor', 'abc', 'probe.json'), '{}')
    write(join(legacy.cache, 'dev.log'), 'log')

    const moved = migrateLegacyHome({ home, cacheDir, legacy })

    expect(moved).toHaveLength(2)
    expect(readFileSync(join(home, 'console.db'), 'utf8')).toBe('db')
    expect(readFileSync(join(home, 'console.db-wal'), 'utf8')).toBe('wal')
    expect(readFileSync(join(home, 'checkpoints', 'prj.git', 'HEAD'), 'utf8')).toBe('ref')
    expect(readFileSync(join(home, 'media', 'a.jpg'), 'utf8')).toBe('jpg')
    expect(readFileSync(join(cacheDir, 'editor', 'abc', 'probe.json'), 'utf8')).toBe('{}')
    expect(existsSync(legacy.data)).toBe(false)
    expect(existsSync(join(legacy.cache, 'editor'))).toBe(false)
    expect(existsSync(join(legacy.cache, 'dev.log'))).toBe(true)
  })

  it('新目录已经有数据库时不动任何数据，挪过一次之后再启动什么也不做', () => {
    write(join(home, 'console.db'), 'new')
    write(join(legacy.data, 'console.db'), 'old')

    expect(migrateLegacyHome({ home, cacheDir, legacy })).toEqual([])
    expect(readFileSync(join(home, 'console.db'), 'utf8')).toBe('new')
    expect(readFileSync(join(legacy.data, 'console.db'), 'utf8')).toBe('old')
  })

  it('新目录里已有同名的缓存时留着旧的，不覆盖', () => {
    write(join(cacheDir, 'editor', 'keep'), 'new')
    write(join(legacy.cache, 'editor', 'keep'), 'old')

    expect(migrateLegacyHome({ home, cacheDir, legacy })).toEqual([])
    expect(readFileSync(join(cacheDir, 'editor', 'keep'), 'utf8')).toBe('new')
  })

  it('没有旧目录、或者换了目录（legacy 为空）时什么也不做', () => {
    expect(migrateLegacyHome({ home, cacheDir, legacy })).toEqual([])
    expect(migrateLegacyHome({ home, cacheDir, legacy: null })).toEqual([])
    expect(existsSync(home)).toBe(false)
  })
})
