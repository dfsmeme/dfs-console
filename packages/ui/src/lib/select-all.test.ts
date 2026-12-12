import { describe, expect, it } from 'vitest'
import { afterPickAll, clearsOnEscape, pickAllOf } from './select-all'

const ids = ['p1', 'p2', 'p3']

describe('表头全选', () => {
  it('一条没选时点了选中全部粗分镜，展开着的镜头不另选', () => {
    const state = pickAllOf(3, 0, 0)
    expect(state).toBe('none')
    expect([...afterPickAll(state, ids)]).toEqual(ids)
  })

  it('选了一部分（含只选了镜头）是半选，点了全清', () => {
    expect(pickAllOf(3, 1, 0)).toBe('some')
    expect(pickAllOf(3, 0, 2)).toBe('some')
    expect(pickAllOf(3, 2, 1)).toBe('some')
    expect(afterPickAll('some', ids).size).toBe(0)
  })

  it('全选时（带不带镜头）点了全清', () => {
    expect(pickAllOf(3, 3, 0)).toBe('all')
    expect(pickAllOf(3, 3, 4)).toBe('all')
    expect(afterPickAll('all', ids).size).toBe(0)
  })
})

describe('Esc 清掉选择', () => {
  const plain = { closest: () => null }
  const field = (tagName: string, type?: string) => ({
    closest: () => ({ tagName, getAttribute: () => type ?? null }),
  })
  const key = (patch: Partial<Parameters<typeof clearsOnEscape>[0]> = {}) => ({
    key: 'Escape',
    isComposing: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    target: plain,
    ...patch,
  })

  it('焦点不在输入框、没开弹窗和菜单时清掉', () => {
    expect(clearsOnEscape(key(), false)).toBe(true)
    expect(clearsOnEscape(key({ target: null }), false)).toBe(true)
    expect(clearsOnEscape(key({ target: field('input', 'checkbox') }), false)).toBe(true)
  })

  it('在输入框里、开着弹窗或菜单、输入法还在拼时不清', () => {
    expect(clearsOnEscape(key({ target: field('textarea') }), false)).toBe(false)
    expect(clearsOnEscape(key({ target: field('input') }), false)).toBe(false)
    expect(clearsOnEscape(key(), true)).toBe(false)
    expect(clearsOnEscape(key({ isComposing: true }), false)).toBe(false)
  })

  it('别的键、带修饰键的 Esc 不清', () => {
    expect(clearsOnEscape(key({ key: 'a' }), false)).toBe(false)
    expect(clearsOnEscape(key({ shiftKey: true }), false)).toBe(false)
    expect(clearsOnEscape(key({ metaKey: true }), false)).toBe(false)
  })
})
