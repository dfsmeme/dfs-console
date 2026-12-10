import { describe, expect, it } from 'vitest'
import { kindRowFits } from './kind-row'

describe('种类放得下一排才排成一排切换，放不下换成下拉', () => {
  it('整排的宽度不超过能用的宽度才算放得下', () => {
    expect(kindRowFits(450, 600)).toBe(true)
    expect(kindRowFits(450, 449.6)).toBe(true)
    expect(kindRowFits(450, 440)).toBe(false)
  })

  it('还没量出整排的宽度时不算放得下，先给下拉，不会先切半个字再换', () => {
    expect(kindRowFits(0, 600)).toBe(false)
  })
})
