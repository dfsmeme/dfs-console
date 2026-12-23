import { describe, expect, it, vi } from 'vitest'
import { type RowKey, rowStep, tabRow } from './row-keys'

const press = (key: string, held: Partial<RowKey> = {}): RowKey => ({
  key,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  preventDefault: vi.fn(),
  ...held,
})
const order = ['a', 'b', 'c', 'd', 'e']

describe('行上的方向键', () => {
  it('表格里上下换一行，左右不管', () => {
    expect(rowStep(press('ArrowDown'), order, 'b')).toBe('c')
    expect(rowStep(press('ArrowUp'), order, 'b')).toBe('a')
    expect(rowStep(press('ArrowRight'), order, 'b')).toBeNull()
  })

  it('看图里左右换一个，上下换一排', () => {
    expect(rowStep(press('ArrowRight'), order, 'b', 3)).toBe('c')
    expect(rowStep(press('ArrowDown'), order, 'b', 3)).toBe('e')
    expect(rowStep(press('ArrowUp'), order, 'd', 3)).toBe('a')
  })

  it('到头不动也不滚页面，带组合键时不接管', () => {
    const last = press('ArrowDown')
    expect(rowStep(last, order, 'e')).toBeNull()
    expect(last.preventDefault).toHaveBeenCalled()
    const held = press('ArrowDown', { shiftKey: true })
    expect(rowStep(held, order, 'b')).toBeNull()
    expect(held.preventDefault).not.toHaveBeenCalled()
  })

  it('Tab 只进当前行；当前行不在表上时进第一行，免得整张表进不去', () => {
    expect(tabRow(order, 'c')).toBe('c')
    expect(tabRow(order, 'gone')).toBe('a')
    expect(tabRow(order, null)).toBe('a')
    expect(tabRow([], 'c')).toBeNull()
  })
})
