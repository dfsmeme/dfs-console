import { ambientLanguage, LANGUAGE_STORAGE_KEY, setAmbientLanguage } from '@dfs/contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SettingInfo } from '../../../shared/api'

const apiMock = vi.hoisted(() => vi.fn())
vi.mock('./api', () => ({ api: apiMock }))

const { applyLanguage, followLanguageSetting, readCachedLanguage } = await import('./language')

function memoryStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial))
  return {
    items,
    storage: () => ({
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
    }),
  }
}

function languageSetting(value: unknown, source: SettingInfo['source']) {
  return { key: 'console.language', value, source } as SettingInfo
}

afterEach(() => {
  setAmbientLanguage('zh')
  apiMock.mockReset()
})

describe('语言', () => {
  it('读缓存：没有、不认识或存储不可用时是 null', () => {
    expect(readCachedLanguage(memoryStorage().storage)).toBeNull()
    expect(readCachedLanguage(memoryStorage({ [LANGUAGE_STORAGE_KEY]: 'fr' }).storage)).toBeNull()
    expect(readCachedLanguage(memoryStorage({ [LANGUAGE_STORAGE_KEY]: 'en' }).storage)).toBe('en')
    expect(
      readCachedLanguage(() => {
        throw new Error('blocked')
      }),
    ).toBeNull()
  })

  it('应用语言时记进缓存并切换当前语言', () => {
    const { items, storage } = memoryStorage()
    applyLanguage('en', storage)
    expect(items.get(LANGUAGE_STORAGE_KEY)).toBe('en')
    expect(ambientLanguage()).toBe('en')
  })

  it('设置已定时直接跟着设置，不去认领', () => {
    followLanguageSetting(languageSetting('en', 'stored'))
    expect(ambientLanguage()).toBe('en')
    expect(apiMock).not.toHaveBeenCalled()
  })

  it('设置还是默认值时用本页的系统语言去认领，以认领结果为准', async () => {
    apiMock.mockResolvedValue({ ok: true, setting: languageSetting('en', 'stored') })
    followLanguageSetting(languageSetting('zh', 'default'))
    expect(apiMock).toHaveBeenCalledWith('/api/language/claim', expect.objectContaining({ method: 'POST' }))
    await vi.waitFor(() => expect(ambientLanguage()).toBe('en'))
  })
})
