import { describe, expect, it } from 'vitest'
import styles from '../index.css?raw'
import {
  applyBottomInset,
  BOARD_INSET_BOTTOM,
  boardInsetStyle,
  HOST_INSET_BOTTOM,
  hostBottomInset,
  isMobileLayout,
  LAYOUT_ATTRIBUTE,
} from './view-layout'

function root(layout: string | null) {
  return { getAttribute: (name: string) => (name === LAYOUT_ATTRIBUTE ? layout : null) }
}

describe('isMobileLayout', () => {
  it('follows the layout the host gave', () => {
    expect(isMobileLayout(root('mobile'), () => false)).toBe(true)
    expect(isMobileLayout(root('desktop'), () => true)).toBe(false)
  })

  it('falls back to the window width outside the console', () => {
    expect(isMobileLayout(root(null), (query) => query === '(width < 48rem)')).toBe(true)
    expect(isMobileLayout(root(null), () => false)).toBe(false)
  })
})

describe('standalone breakpoint', () => {
  it('switches the sm and max-sm sizes at 768 like the console, not at the 640 of coss', () => {
    const queries = [...styles.matchAll(/@media \(width (?:>=|<) (\d+rem)\)/g)].map((match) => match[1])
    expect(queries.length).toBeGreaterThanOrEqual(2)
    expect(new Set(queries)).toEqual(new Set(['48rem']))
    expect(isMobileLayout(root(null), (query) => query === '(width < 48rem)')).toBe(true)
  })
})

describe('安全区', () => {
  it('取工作台说的底边被盖住多高，没说是 0', () => {
    expect(hostBottomInset({ theme: 'light' })).toBe(0)
    expect(hostBottomInset({ theme: 'light', safeAreaInsets: { top: 0, right: 0, bottom: 96, left: 0 } })).toBe(96)
  })

  it('记在根元素的样式变量上，0 时去掉', () => {
    const values = new Map<string, string>()
    const root = {
      style: {
        setProperty: (name: string, value: string) => void values.set(name, value),
        removeProperty: (name: string) => {
          values.delete(name)
          return ''
        },
      },
    }
    applyBottomInset(root, 96)
    expect(values.get(HOST_INSET_BOTTOM)).toBe('96px')
    applyBottomInset(root, 0)
    expect(values.size).toBe(0)
  })

  it('底下有意见托盘时托盘让出这一截，表格和"已选"不再让', () => {
    expect(boardInsetStyle(false)).toEqual({ [BOARD_INSET_BOTTOM]: `var(${HOST_INSET_BOTTOM}, 0px)` })
    expect(boardInsetStyle(true)).toEqual({ [BOARD_INSET_BOTTOM]: '0px' })
  })
})
