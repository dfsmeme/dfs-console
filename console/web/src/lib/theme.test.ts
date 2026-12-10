import { describe, expect, it } from 'vitest'
import { CONSOLE_SETTINGS } from '../../../shared/api'
import indexHtml from '../../index.html?raw'
import { readTheme, resolveTheme, saveTheme, THEME_KEY, THEME_PREVIEW_KEY } from './theme'

function memoryStorage() {
  const items = new Map<string, string>()
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  }
}

describe('主题存在这台设备上', () => {
  it('改了写进 localStorage 的 dfs-theme，恢复默认就删掉', () => {
    const storage = memoryStorage()
    expect(readTheme(() => storage)).toBeNull()
    expect(saveTheme(() => storage, 'dark')).toBe(true)
    expect(storage.items.get(THEME_KEY)).toBe('dark')
    expect(readTheme(() => storage)).toBe('dark')
    expect(saveTheme(() => storage, null)).toBe(true)
    expect(storage.items.has(THEME_KEY)).toBe(false)
  })

  it('存的值不认识就当没存；浏览器不让存时不报错', () => {
    const storage = memoryStorage()
    storage.setItem(THEME_KEY, 'blue')
    expect(readTheme(() => storage)).toBeNull()
    const blocked = () => {
      throw new Error('SecurityError')
    }
    expect(readTheme(blocked)).toBeNull()
    expect(saveTheme(blocked, 'dark')).toBe(false)
  })

  it('跟随系统按系统的亮暗', () => {
    expect(resolveTheme('system', true)).toBe('dark')
    expect(resolveTheme('system', false)).toBe('light')
    expect(resolveTheme('dark', false)).toBe('dark')
  })

  it('主题不是工作台的设置；防闪烁脚本读同样的两个 key', () => {
    expect(Object.values(CONSOLE_SETTINGS)).not.toContain('console.theme')
    expect(indexHtml).toContain(`localStorage.getItem('${THEME_KEY}')`)
    expect(indexHtml).toContain(`sessionStorage.getItem('${THEME_PREVIEW_KEY}')`)
  })
})
