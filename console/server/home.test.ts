import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadConfig, testCodexHomeFrom } from './config.ts'
import { OWNER_GUARD, takeDataLock } from './data-dir-lock.ts'
import { inspectLockedHome, migrateLegacyHome as migrate } from './home.ts'
import { tempDir } from './testing.ts'

describe('Codex 测试登录', () => {
  const env = { DFS_CONSOLE_DEV: '1', DFS_CONSOLE_TEST_CODEX_HOME: join(homedir(), 'test-login') }

  it('直接运行源码用指定目录，无须开界面热更新', () => {
    const output = execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        "import {testCodexHomeFrom} from './config.ts'; process.stdout.write(testCodexHomeFrom(process.env))",
      ],
      {
        cwd: new URL('.', import.meta.url),
        env: { DFS_CONSOLE_TEST_CODEX_HOME: env.DFS_CONSOLE_TEST_CODEX_HOME },
        encoding: 'utf8',
      },
    )
    expect(output).toBe(env.DFS_CONSOLE_TEST_CODEX_HOME)
  })

  it('自用版、发布版打包变量已定义时都忽略开关，开热更新也只警告一次，不带路径', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      expect(testCodexHomeFrom({})).toBeUndefined()
      expect(warn).not.toHaveBeenCalled()
      expect(testCodexHomeFrom(env)).toBeUndefined()
      expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('DFS_CONSOLE_TEST_CODEX_HOME'))
      expect(warn.mock.calls[0][0]).not.toContain(env.DFS_CONSOLE_TEST_CODEX_HOME)
    } finally {
      warn.mockRestore()
    }
  })
})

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

  function migrateLegacyHome(
    options: Omit<Parameters<typeof migrate>[0], 'port'>,
    target?: Parameters<typeof migrate>[1],
  ) {
    const lock = target ?? takeDataLock(home, 43211, 'service')
    try {
      return migrate({ ...options, port: 43211 }, lock)
    } finally {
      if (!target) lock.release()
    }
  }

  it('数据库、检查点、图片和插件的缓存都挪过来，来源只留互斥文件', () => {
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
    expect(readdirSync(legacy.data)).toEqual([OWNER_GUARD])
    expect(existsSync(join(legacy.cache, 'editor'))).toBe(false)
    expect(existsSync(join(legacy.cache, 'dev.log'))).toBe(true)
  })

  it('互斥文件和边文件留在原处，数据与缓存使用同一个根目录也不移走锁', () => {
    write(join(legacy.data, 'console.db'), 'old')
    const orphan = join(legacy.data, `${OWNER_GUARD}-wal`)
    write(orphan, 'fixture')
    expect(() => migrateLegacyHome({ home, cacheDir, legacy })).toThrow()
    expect(readFileSync(orphan, 'utf8')).toBe('fixture')
    expect(readFileSync(join(legacy.data, 'console.db'), 'utf8')).toBe('old')
    renameSync(orphan, `${orphan}-saved`)
    const moved = migrateLegacyHome({ home, cacheDir, legacy: { data: legacy.data, cache: legacy.data } })
    expect(moved).toHaveLength(1)
    expect(readFileSync(`${orphan}-saved`, 'utf8')).toBe('fixture')
    expect(existsSync(join(cacheDir, 'console.lock'))).toBe(false)
  })

  it('源库有写入者时不移走库、锁、缓存和互斥文件', () => {
    write(join(legacy.data, 'console.db'), 'live')
    write(join(legacy.cache, 'editor', 'video'), 'video')
    const holder = takeDataLock(legacy.data, 43213, 'service')
    try {
      expect(() => migrateLegacyHome({ home, cacheDir, legacy })).toThrow()
      expect(holder.owns(legacy.data)).toBe(true)
      expect(readFileSync(join(legacy.data, 'console.db'), 'utf8')).toBe('live')
      expect(readFileSync(join(legacy.cache, 'editor', 'video'), 'utf8')).toBe('video')
      expect(existsSync(join(home, 'console.db'))).toBe(false)
    } finally {
      holder.release()
    }
  })

  it('没有实际拿着目标锁不能搬，已有重名用户数据时也不合并', () => {
    write(join(legacy.data, 'console.db'), 'old')
    const target = takeDataLock(home, 43212, 'service')
    target.release()
    expect(() => migrateLegacyHome({ home, cacheDir, legacy }, target)).toThrow()
    write(join(legacy.data, 'settings'), 'old settings')
    write(join(home, 'settings'), 'new settings')
    expect(() => migrateLegacyHome({ home, cacheDir, legacy })).toThrow()
    expect(readFileSync(join(legacy.data, 'settings'), 'utf8')).toBe('old settings')
    expect(readFileSync(join(home, 'settings'), 'utf8')).toBe('new settings')
    expect(existsSync(join(home, 'console.db'))).toBe(false)
  })

  it('没有主库时不让开库覆盖遗留的日志或共享内存文件', () => {
    const target = takeDataLock(home, 43211, 'service')
    const journal = join(home, 'console.db-wal')
    write(journal, 'old')
    try {
      expect(() => inspectLockedHome({ home, cacheDir, legacy: null, port: 43211 }, target, () => {})).toThrow()
      expect(readFileSync(journal, 'utf8')).toBe('old')
      expect(existsSync(join(home, 'console.db'))).toBe(false)
    } finally {
      target.release()
    }
  })

  it('缓存包含源目录时不能把源锁当作缓存移走', () => {
    write(join(legacy.data, 'console.db'), 'db')
    migrateLegacyHome({ home, cacheDir, legacy: { data: legacy.data, cache: dir.dir } })
    expect(readdirSync(legacy.data)).toEqual([OWNER_GUARD])
    expect(existsSync(cacheDir)).toBe(false)
    expect(readFileSync(join(home, 'console.db'), 'utf8')).toBe('db')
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
    expect(existsSync(join(home, 'console.db'))).toBe(false)
    expect(existsSync(legacy.data)).toBe(false)
  })
})
