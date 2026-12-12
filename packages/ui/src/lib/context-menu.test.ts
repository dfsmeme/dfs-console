import { describe, expect, it } from 'vitest'
import { insideBoxes, isEditableField, isMenuKey, onSelectedText, type SelectionLike } from './context-menu'

function element(tag: string, attrs: Record<string, string> = {}, editable = false) {
  const field = {
    tagName: tag.toUpperCase(),
    isContentEditable: editable,
    getAttribute: (name: string) => attrs[name] ?? null,
  }
  return { closest: () => field }
}

function selection(collapsed: boolean, boxes: { left: number; top: number; right: number; bottom: number }[]) {
  return {
    isCollapsed: collapsed,
    rangeCount: 1,
    getRangeAt: () => ({ getClientRects: () => boxes }),
    containsNode: () => true,
  } satisfies SelectionLike
}

describe('浏览器自己的菜单', () => {
  it('输入框、多行框、能改的字里照旧出', () => {
    expect(isEditableField(element('input'))).toBe(true)
    expect(isEditableField(element('input', { type: 'search' }))).toBe(true)
    expect(isEditableField(element('textarea'))).toBe(true)
    expect(isEditableField(element('div', {}, true))).toBe(true)
  })

  it('勾选框、按钮这类不算能改的字', () => {
    expect(isEditableField(element('input', { type: 'checkbox' }))).toBe(false)
    expect(isEditableField(element('input', { type: 'file' }))).toBe(false)
    expect(isEditableField(element('div', {}, false))).toBe(false)
    expect(isEditableField({ closest: () => null })).toBe(false)
    expect(isEditableField(null)).toBe(false)
  })

  it('右键点在选中的字上才出', () => {
    const box = { left: 10, top: 10, right: 50, bottom: 30 }
    expect(onSelectedText(selection(false, [box]), { x: 20, y: 20 }, null)).toBe(true)
    expect(onSelectedText(selection(false, [box]), { x: 80, y: 20 }, null)).toBe(false)
    expect(onSelectedText(selection(true, [box]), { x: 20, y: 20 }, null)).toBe(false)
    expect(onSelectedText(null, { x: 20, y: 20 }, null)).toBe(false)
  })

  it('按菜单键时看焦点在不在选中的字里', () => {
    expect(onSelectedText(selection(false, []), null, {})).toBe(true)
    expect(onSelectedText(selection(false, []), null, null)).toBe(false)
  })

  it('点在框的边上也算在里面', () => {
    expect(insideBoxes([{ left: 0, top: 0, right: 10, bottom: 10 }], { x: 10, y: 10 })).toBe(true)
    expect(insideBoxes([], { x: 0, y: 0 })).toBe(false)
  })
})

describe('菜单键', () => {
  it('菜单键和 Shift+F10 打开', () => {
    expect(isMenuKey({ key: 'ContextMenu', shiftKey: false })).toBe(true)
    expect(isMenuKey({ key: 'F10', shiftKey: true })).toBe(true)
    expect(isMenuKey({ key: 'F10', shiftKey: false })).toBe(false)
  })
})
