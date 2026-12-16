import { describe, expect, it } from 'vitest'
import { isCompatible, isNewBuild, mayReloadFor, pageBuildOf, pagePluginsOf, RELOADED_FOR_KEY } from './build-update'

function docWith(content: string | null, plugins: string | null = null) {
  const metas: Record<string, string | null> = {
    'meta[name="dfs-build"]': content,
    'meta[name="dfs-plugin-api"]': plugins,
  }
  return {
    querySelector: (selector: string) => {
      const value = metas[selector] ?? null
      return value === null
        ? null
        : ({ getAttribute: (name: string) => (name === 'content' ? value : null) } as unknown as Element)
    },
  }
}

function memoryStore() {
  const items = new Map<string, string>()
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => items.set(key, value),
  }
}

describe('build update', () => {
  it('reads the build the page was served with', () => {
    expect(pageBuildOf(docWith('abc'))).toBe('abc')
    expect(pageBuildOf(docWith(null))).toBeNull()
    expect(pageBuildOf(docWith(''))).toBeNull()
  })

  it('prompts only when a built page meets a different build', () => {
    expect(isNewBuild('abc', 'def')).toBe(true)
    expect(isNewBuild('abc', 'abc')).toBe(false)
    expect(isNewBuild(null, 'def')).toBe(false)
    expect(isNewBuild('abc', null)).toBe(false)
  })

  it('reads the plugin api versions the page was served with', () => {
    expect(pagePluginsOf(docWith('abc', 'assets=1;editor=2;bad=x'))).toEqual({ assets: 1, editor: 2 })
    expect(pagePluginsOf(docWith('abc'))).toBeNull()
  })

  it('treats a page as compatible only when the console and its plugins keep their api versions', () => {
    const page = { console: 1, plugins: { assets: 1, editor: 1 } }
    expect(isCompatible(page, { console: 1, plugins: { assets: 1, editor: 1, styles: 3 } })).toBe(true)
    expect(isCompatible(page, { console: 2, plugins: { assets: 1, editor: 1 } })).toBe(false)
    expect(isCompatible(page, { console: 1, plugins: { assets: 2, editor: 1 } })).toBe(false)
    expect(isCompatible(page, { console: 1, plugins: { assets: 1 } })).toBe(false)
  })

  it('reloads by itself only once for the same served version', () => {
    const store = memoryStore()
    expect(mayReloadFor(store, '0.5.1+b')).toBe(true)
    expect(store.getItem(RELOADED_FOR_KEY)).toBe('0.5.1+b')
    expect(mayReloadFor(store, '0.5.1+b')).toBe(false)
    expect(mayReloadFor(store, '0.5.2+c')).toBe(true)
    const broken = {
      getItem: () => null,
      setItem: () => {
        throw new Error('full')
      },
    }
    expect(mayReloadFor(broken, '0.5.3+d')).toBe(false)
  })
})
