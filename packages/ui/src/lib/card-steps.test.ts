import { describe, expect, it } from 'vitest'
import { steppedCard } from './card-steps'

describe('卡片之间走动', () => {
  it('方向键按行列走，跨段时留在同一列，短的一行停在最后一个', () => {
    const sections = [['a', 'b', 'c', 'd', 'e'], [], ['f', 'g']]
    const step = (from: string | null, key: Parameters<typeof steppedCard>[3]) => steppedCard(sections, 3, from, key)
    expect(step(null, 'ArrowDown')).toBe('a')
    expect(step('a', 'ArrowDown')).toBe('d')
    expect(step('c', 'ArrowDown')).toBe('e')
    expect(step('e', 'ArrowDown')).toBe('g')
    expect(step('f', 'ArrowUp')).toBe('d')
    expect(step('e', 'ArrowRight')).toBe('f')
    expect(step('a', 'ArrowLeft')).toBe('a')
    expect(step('g', 'ArrowDown')).toBe('g')
    expect(step('b', 'ArrowUp')).toBe('b')
  })
})
