import { describe, expect, it } from 'vitest'
import { stemLength } from './name-stem'

describe('卡片上改名', () => {
  it('先选中扩展名前面的部分', () => {
    expect(stemLength('截图-桌面.png')).toBe(5)
    expect(stemLength('a.tar.gz')).toBe(5)
  })

  it('没有扩展名或点在开头时全选', () => {
    expect(stemLength('口播')).toBe(2)
    expect(stemLength('.env')).toBe(4)
  })
})
