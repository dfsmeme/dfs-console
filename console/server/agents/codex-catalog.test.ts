import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { tempDir } from '../testing.ts'
import {
  cachedCodexModels,
  codexCatalogArgs,
  codexCatalogPath,
  codexWholeVersion,
  syncCodexCatalog,
} from './codex-catalog.ts'

let temp: ReturnType<typeof tempDir>
beforeEach(() => {
  temp = tempDir()
})
afterEach(() => temp.remove())

const ASTRA = { slug: 'gpt-6.3-astra', display_name: 'GPT-6.3-Astra', visibility: 'list' }
const LUNA = { slug: 'gpt-6-luna', display_name: 'GPT-6-Luna', visibility: 'list' }

function shared(cache: unknown) {
  const dir = join(temp.dir, 'dot-codex')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'models_cache.json'), typeof cache === 'string' ? cache : JSON.stringify(cache))
  return dir
}

const cache = (models: unknown[], client_version = '0.177.1') => ({
  fetched_at: '2026-12-12T00:00:00Z',
  etag: 'W/"x"',
  client_version,
  identity: 'someone-else',
  models,
})

describe('Codex 的模型目录跟官方 CLI 的缓存走', () => {
  it('版本号取到 x.y.z，预发布的后缀不算', () => {
    expect(codexWholeVersion('0.177.1')).toBe('0.177.1')
    expect(codexWholeVersion('0.169.0-alpha.11.1')).toBe('0.169.0')
    expect(codexWholeVersion(null)).toBeNull()
    expect(codexWholeVersion('codex')).toBeNull()
  })

  it('缓存和工作台的 codex 同一版本（比内置新）时用缓存，写成 model_catalog_json 要的样子', () => {
    const dir = shared(cache([ASTRA, LUNA]))
    const target = codexCatalogPath(join(temp.dir, 'models'), '0.177.1')
    const catalog = syncCodexCatalog(dir, join(temp.dir, 'models'), 'codex-cli 0.177.1')
    expect(catalog?.path).toBe(target)
    expect(JSON.parse(readFileSync(target, 'utf8'))).toEqual({ models: [ASTRA, LUNA] })
    expect(statSync(target).mode & 0o777).toBe(0o600)
    expect(codexCatalogArgs(catalog)).toEqual(['-c', `model_catalog_json=${JSON.stringify(target)}`])
    expect(codexCatalogArgs(null)).toEqual([])
  })

  it('缓存缺了、坏了、没有模型、模型重名、版本对不上时退回内置的', () => {
    const missing = join(temp.dir, 'nothing')
    expect(cachedCodexModels(missing, '0.177.1')).toBeNull()
    expect(cachedCodexModels(shared('{bad'), '0.177.1')).toBeNull()
    expect(cachedCodexModels(shared(cache([])), '0.177.1')).toBeNull()
    expect(cachedCodexModels(shared(cache([ASTRA, ASTRA])), '0.177.1')).toBeNull()
    expect(cachedCodexModels(shared(cache([{ slug: '' }])), '0.177.1')).toBeNull()
    expect(cachedCodexModels(shared(cache([ASTRA], '0.169.0')), '0.177.1')).toBeNull()
    expect(cachedCodexModels(shared(cache([ASTRA], '0.178.0')), '0.177.1')).toBeNull()
    expect(cachedCodexModels(shared(cache([ASTRA])), null)).toBeNull()
    expect(syncCodexCatalog(shared('[]'), join(temp.dir, 'models'), '0.177.1')).toBeNull()
    expect(existsSync(join(temp.dir, 'models'))).toBe(false)
  })

  it('拷过同版本的目录后，缓存被别的版本（如桌面应用里的 Codex）改写、坏了，照用拷下的；换了 codex 版本就不用', () => {
    const dir = shared(cache([ASTRA, LUNA]))
    const models = join(temp.dir, 'models')
    const first = syncCodexCatalog(dir, models, '0.177.1')
    shared(cache([LUNA], '0.169.0'))
    expect(syncCodexCatalog(dir, models, '0.177.1')).toEqual(first)
    shared('{bad')
    expect(syncCodexCatalog(dir, models, '0.177.1')).toEqual(first)
    expect(syncCodexCatalog(dir, models, '0.178.0')).toBeNull()
    writeFileSync(codexCatalogPath(models, '0.177.1'), '{"models":[]}')
    expect(syncCodexCatalog(dir, models, '0.177.1')).toBeNull()
  })

  it('新版本拷下目录时删掉旧版本的副本', () => {
    const models = join(temp.dir, 'models')
    syncCodexCatalog(shared(cache([LUNA], '0.176.0')), models, '0.176.0')
    syncCodexCatalog(shared(cache([ASTRA])), models, '0.177.1')
    expect(existsSync(codexCatalogPath(models, '0.176.0'))).toBe(false)
    expect(existsSync(codexCatalogPath(models, '0.177.1'))).toBe(true)
  })

  it('缓存更新了，下一次同步换成新的目录和指纹；没变就不重写', () => {
    const dir = shared(cache([LUNA]))
    const models = join(temp.dir, 'models')
    const target = codexCatalogPath(models, '0.177.1')
    const first = syncCodexCatalog(dir, models, '0.177.1')
    const written = statSync(target).mtimeMs
    expect(syncCodexCatalog(dir, models, '0.177.1')?.hash).toBe(first?.hash)
    expect(statSync(target).mtimeMs).toBe(written)
    shared(cache([ASTRA, LUNA]))
    const second = syncCodexCatalog(dir, models, '0.177.1')
    expect(second?.hash).not.toBe(first?.hash)
    expect(JSON.parse(readFileSync(target, 'utf8')).models).toEqual([ASTRA, LUNA])
  })
})
