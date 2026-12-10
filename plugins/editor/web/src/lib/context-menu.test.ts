import { describe, expect, it } from 'vitest'
import { isMenuKey, pointInRects, pointOf } from './context-menu'

describe('pointOf', () => {
  it('treats a context menu at 0,0 as one from the keyboard', () => {
    expect(pointOf({ clientX: 0, clientY: 0 })).toBeNull()
    expect(pointOf({ clientX: 12, clientY: 0 })).toEqual({ x: 12, y: 0 })
  })
})

describe('pointInRects', () => {
  const rects = [
    { left: 10, top: 10, right: 50, bottom: 20 },
    { left: 0, top: 30, right: 20, bottom: 40 },
  ]
  it('finds a point on any line of the selection', () => {
    expect(pointInRects({ x: 30, y: 15 }, rects)).toBe(true)
    expect(pointInRects({ x: 5, y: 35 }, rects)).toBe(true)
  })
  it('misses points between the lines', () => {
    expect(pointInRects({ x: 30, y: 25 }, rects)).toBe(false)
    expect(pointInRects({ x: 30, y: 25 }, [])).toBe(false)
  })
})

describe('isMenuKey', () => {
  it('takes the menu key and Shift+F10', () => {
    expect(isMenuKey({ key: 'ContextMenu', shiftKey: false })).toBe(true)
    expect(isMenuKey({ key: 'F10', shiftKey: true })).toBe(true)
    expect(isMenuKey({ key: 'F10', shiftKey: false })).toBe(false)
  })
})
