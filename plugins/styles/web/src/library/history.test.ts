import { describe, expect, it } from 'vitest'
import type { VersionEntry } from '../../../shared/api'
import { defaultAgainst } from './history'

const entry = (version: number): VersionEntry => ({
  version,
  at: version,
  by: 'owner',
  action: 'edit',
  source: null,
  proposal: null,
  changes: {},
  name: '深色粒子风',
})

describe('历史里默认对比的版本', () => {
  it('默认对比前一版；最早一版对比最新一版；只有一版时没有可对比的', () => {
    const versions = [entry(4), entry(3), entry(1)]
    expect(defaultAgainst(4, versions)).toBe(3)
    expect(defaultAgainst(3, versions)).toBe(1)
    expect(defaultAgainst(1, versions)).toBe(4)
    expect(defaultAgainst(1, [entry(1)])).toBeNull()
  })
})
