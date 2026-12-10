import path from 'node:path'
import { PLUGIN_CACHE_DIR_ENV, PLUGIN_DATA_DIR_ENV } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import { cacheDirFor, dataDirFor, projectId, viteCacheDirFor } from './project.ts'

describe('缓存目录和数据目录', () => {
  const repo = '/work/901_demo'

  it('由工作台给时按工程目录的哈希分开', () => {
    const env = { [PLUGIN_CACHE_DIR_ENV]: '/home/x/cache/editor', [PLUGIN_DATA_DIR_ENV]: '/home/x/data/editor' }
    expect(cacheDirFor(repo, env)).toBe(path.join('/home/x/cache/editor', projectId(repo)))
    expect(dataDirFor(repo, env)).toBe(path.join('/home/x/data/editor', projectId(repo)))
  })

  it('单独运行时按 DFS_CONSOLE_HOME 找，数据不放缓存目录', () => {
    const env = { DFS_CONSOLE_HOME: '/tmp/home' }
    expect(cacheDirFor(repo, env)).toBe(path.join('/tmp/home/cache/editor', projectId(repo)))
    expect(dataDirFor(repo, env)).toBe(path.join('/tmp/home/data/editor', projectId(repo)))
  })

  it('Vite 的依赖预构建按工程放在各自的缓存目录里：几个工程的剪辑各跑一个 Vite，共用一份会互相覆盖，第一次打开就重新预构建、报 504', () => {
    const env = { [PLUGIN_CACHE_DIR_ENV]: '/home/x/cache/editor' }
    const other = '/work/901_test'
    expect(viteCacheDirFor(cacheDirFor(repo, env))).toBe(path.join('/home/x/cache/editor', projectId(repo), 'vite'))
    expect(viteCacheDirFor(cacheDirFor(other, env))).not.toBe(viteCacheDirFor(cacheDirFor(repo, env)))
  })
})
