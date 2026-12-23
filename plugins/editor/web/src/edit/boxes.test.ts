import { describe, expect, it } from 'vitest'
import { movedBox, resizedBox } from './boxes'

const box = { x: 100, y: 200, width: 400, height: 200 }
const canvas = { width: 1080, height: 1920 }

describe('在画面上改位置和大小', () => {
  it('靠近边和正中时吸上去', () => {
    expect(movedBox(box, -95, 0, canvas, 10)).toMatchObject({ x: 0, y: 200 })
    expect(movedBox(box, 235, 0, canvas, 10)).toMatchObject({ x: 340 })
    expect(movedBox(box, 235, 0, canvas, 0)).toMatchObject({ x: 335 })
  })

  it('拖左上角时右下角不动，保持比例', () => {
    expect(resizedBox(box, 'nw', -40, 0, true)).toEqual({ x: 60, y: 180, width: 440, height: 220 })
    expect(resizedBox(box, 'se', 50, -30, false)).toEqual({ ...box, width: 450, height: 170 })
  })
})
