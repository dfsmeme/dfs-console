import { describe, expect, it } from 'vitest'
import { showsOpening } from './page-opening'

describe('整页打开闲置停掉的插件', () => {
  it('停着时按正在启动显示，不闪一下已停止', () => {
    expect(showsOpening('stopped', 'asking')).toBe(true)
    expect(showsOpening('stopped', 'none')).toBe(true)
  })

  it('启动请求没成才显示已停止，能自己点启动', () => {
    expect(showsOpening('stopped', 'refused')).toBe(false)
  })

  it('上次出错的，重新打开时先当正在启动；又出错就照实显示', () => {
    expect(showsOpening('failed', 'asking')).toBe(true)
    expect(showsOpening('failed', 'none')).toBe(false)
  })

  it('在跑或正在启动时照原来的', () => {
    expect(showsOpening('running', 'asking')).toBe(false)
    expect(showsOpening('starting', 'asking')).toBe(false)
    expect(showsOpening(null, 'asking')).toBe(false)
  })
})
