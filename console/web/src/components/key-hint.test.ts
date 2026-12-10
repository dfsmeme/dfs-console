import { describe, expect, it } from 'vitest'
import { KEY_HINTS_HIDDEN } from './key-hint'

const sources = import.meta.glob<string>(['../**/*.tsx', '!./ui/**', '!./key-hint.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
})

describe('键盘提示', () => {
  it('只在主指针是精细指针（鼠标、触控板）时显示，触屏和没有指针的设备上藏起来', () => {
    expect(KEY_HINTS_HIDDEN).toBe('not-pointer-fine:hidden')
  })

  it('工作台里画按键的地方都经 key-hint，不直接用 ui/kbd', () => {
    const files = Object.keys(sources)
    expect(files.length).toBeGreaterThan(20)
    expect(files.filter((file) => sources[file]?.includes('@/components/ui/kbd'))).toEqual([])
  })

  it('弹框底下一整行的键盘提示同样藏起来', () => {
    expect(sources['./projects/palette.tsx']).toContain('<CommandFooter className={KEY_HINTS_HIDDEN}')
  })
})
