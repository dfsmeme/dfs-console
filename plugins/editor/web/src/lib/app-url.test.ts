import { describe, expect, it } from 'vitest'
import { ownerOfSearch } from './app-url'

describe('视图的归属', () => {
  it('从地址里读工作台给的归属，不合格的不认', () => {
    expect(ownerOfSearch('?file=a&owner=thr_1')).toBe('thr_1')
    expect(ownerOfSearch('?owner=a%2Fb')).toBeNull()
    expect(ownerOfSearch('')).toBeNull()
  })
})
