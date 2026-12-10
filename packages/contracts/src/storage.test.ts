import { describe, expect, it } from 'vitest'
import {
  localStorageRoot,
  PLUGIN_STORAGE_ENV,
  parsePluginStorage,
  readPluginStorage,
  StorageConfig,
  storagePrefix,
} from './storage.ts'

const config = { kind: 'local', dir: '/data/storage', prefix: 'assets/' }

describe('存储配置', () => {
  it('本机目录：种类、目录和插件专用的前缀', () => {
    const parsed = StorageConfig.parse(config)
    expect(parsed.kind === 'local' ? localStorageRoot(parsed) : null).toBe('/data/storage/assets/')
    expect(localStorageRoot({ ...parsed, dir: '/data/storage/' } as typeof parsed)).toBe('/data/storage/assets/')
  })

  it('前缀是插件 ID 加 /', () => {
    expect(storagePrefix('assets')).toBe('assets/')
    expect(() => storagePrefix('../x')).toThrow()
  })

  it.each([
    ['不认识的种类', { ...config, kind: 's3' }],
    ['相对路径', { ...config, dir: 'storage' }],
    ['路径含 ..', { ...config, dir: '/data/../etc' }],
    ['前缀不以 / 结尾', { ...config, prefix: 'assets' }],
    ['前缀带子目录', { ...config, prefix: 'assets/files/' }],
  ])('拒绝%s', (_, raw) => {
    expect(StorageConfig.safeParse(raw).success).toBe(false)
  })

  it('从环境变量读，格式不对时当作没给', () => {
    const value = { config, moving: false }
    expect(readPluginStorage({ [PLUGIN_STORAGE_ENV]: JSON.stringify(value) })).toEqual(value)
    expect(readPluginStorage({ [PLUGIN_STORAGE_ENV]: '{' })).toBeNull()
    expect(readPluginStorage({})).toBeNull()
    expect(parsePluginStorage({ config })).toBeNull()
  })
})
