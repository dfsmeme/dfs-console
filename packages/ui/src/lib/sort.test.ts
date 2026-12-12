import { describe, expect, it } from 'vitest'
import { dropIndex, moved } from './sort'

describe('排先后', () => {
  it('挪一条，越界的停在两头', () => {
    expect(moved(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a'])
    expect(moved(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b'])
    expect(moved(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c'])
    expect(moved(['a', 'b', 'c'], 1, 9)).toEqual(['a', 'c', 'b'])
    expect(moved(['a'], 3, 0)).toEqual(['a'])
  })

  it('拖到哪一条的中线下面就排在它后面', () => {
    const spans = [0, 40, 80].map((top) => ({ top, height: 40 }))
    expect([5, 30, 61, 105].map((y) => dropIndex(spans, 0, y))).toEqual([0, 0, 1, 2])
    expect([5, 25, 90].map((y) => dropIndex(spans, 2, y))).toEqual([0, 1, 2])
  })
})
