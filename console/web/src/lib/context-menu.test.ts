import { describe, expect, it } from 'vitest'
import { COPIED_PREVIEW, copiedToast, isMenuKey, isTextInputType, movedBeyond, pointInBoxes } from './context-menu'

describe('右键菜单的公共部分', () => {
  it('菜单键和 Shift+F10 打开菜单；长按挪过一定距离就不算', () => {
    expect(isMenuKey({ key: 'ContextMenu', shiftKey: false })).toBe(true)
    expect(isMenuKey({ key: 'F10', shiftKey: true })).toBe(true)
    expect(isMenuKey({ key: 'F10', shiftKey: false })).toBe(false)
    expect(movedBeyond({ x: 0, y: 0 }, { x: 10, y: -10 }, 10)).toBe(false)
    expect(movedBeyond({ x: 0, y: 0 }, { x: 0, y: 11 }, 10)).toBe(true)
  })

  it('能打字的输入框照旧出浏览器的菜单，勾选框、按钮这类不算', () => {
    for (const type of ['', 'text', 'search', 'URL', 'number', 'password']) expect(isTextInputType(type)).toBe(true)
    for (const type of ['checkbox', 'radio', 'button', 'range', 'file', 'color'])
      expect(isTextInputType(type)).toBe(false)
  })

  it('右键点在选中的字上：点落在选中的某一块里才算', () => {
    const rects = [
      { left: 10, right: 50, top: 10, bottom: 20 },
      { left: 0, right: 30, top: 20, bottom: 30 },
    ]
    expect(pointInBoxes({ x: 20, y: 15 }, rects)).toBe(true)
    expect(pointInBoxes({ x: 5, y: 25 }, rects)).toBe(true)
    expect(pointInBoxes({ x: 40, y: 25 }, rects)).toBe(false)
    expect(pointInBoxes({ x: 20, y: 15 }, [])).toBe(false)
  })

  it('复制完提示复制了什么；剪贴板不让写时写没复制成', () => {
    expect(copiedToast(true, '项目路径', '/a/b')).toEqual({
      title: '已复制项目路径',
      description: '/a/b',
      type: 'success',
    })
    expect(copiedToast(false, '链接', 'x').type).toBe('error')
    const long = `第一行\n${'字'.repeat(200)}`
    expect(copiedToast(true, '回复', long).description).toBe(
      `${`第一行 ${'字'.repeat(200)}`.slice(0, COPIED_PREVIEW)}…`,
    )
    expect(copiedToast(false, '回复', long).description).toBe(long)
  })
})
