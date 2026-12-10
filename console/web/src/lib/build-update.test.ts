import { describe, expect, it } from 'vitest'
import { isNewBuild, pageBuildOf } from './build-update'

function docWith(content: string | null) {
  return {
    querySelector: (selector: string) =>
      selector === 'meta[name="dfs-build"]' && content !== null
        ? ({ getAttribute: (name: string) => (name === 'content' ? content : null) } as unknown as Element)
        : null,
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
})
