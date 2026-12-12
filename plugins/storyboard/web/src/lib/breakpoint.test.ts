import { isMobileLayout, LAYOUT_ATTRIBUTE } from '@dfs/ui/lib/view-layout'
import { describe, expect, it } from 'vitest'
import styles from '../index.css?raw'

function root(layout: string | null) {
  return { getAttribute: (name: string) => (name === LAYOUT_ATTRIBUTE ? layout : null) }
}

describe('standalone breakpoint', () => {
  it('switches the sm and max-sm sizes at 768 like the console, not at the 640 of coss', () => {
    const queries = [...styles.matchAll(/@media \(width (?:>=|<) (\d+rem)\)/g)].map((match) => match[1])
    expect(queries.length).toBeGreaterThanOrEqual(2)
    expect(new Set(queries)).toEqual(new Set(['48rem']))
    expect(isMobileLayout(root(null), (query) => query === '(width < 48rem)')).toBe(true)
  })
})
