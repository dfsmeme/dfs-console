import { describe, expect, it } from 'vitest'
import { edgeSpeed, rangeOf, touched } from './marquee'

const order = ['p1', 'p2', 'p3', 'p4']

describe('Shift 点连续选中', () => {
  it('两行之间的都选中', () => {
    expect(rangeOf(order, 'p1', 'p3')).toEqual(['p1', 'p2', 'p3'])
  })

  it('往上点也一样', () => {
    expect(rangeOf(order, 'p4', 'p2')).toEqual(['p2', 'p3', 'p4'])
  })

  it('上次点的那一行不在表上时不算连续选中', () => {
    expect(rangeOf(order, 'gone', 'p2')).toBeNull()
  })
})

describe('框选', () => {
  const rows = [
    { id: 'p1', left: 0, right: 800, top: 0, bottom: 100 },
    { id: 'p2', left: 0, right: 800, top: 170, bottom: 270 },
  ]

  it('碰到的行都选中，行间的空隙不算', () => {
    expect(touched({ left: 100, right: 120, top: 90, bottom: 180 }, rows)).toEqual(['p1', 'p2'])
    expect(touched({ left: 100, right: 120, top: 120, bottom: 160 }, rows)).toEqual([])
  })

  it('靠近列表上下边缘时滚动，越靠边越快', () => {
    expect(edgeSpeed(300, 0, 600)).toBe(0)
    expect(edgeSpeed(590, 0, 600)).toBeGreaterThan(0)
    expect(edgeSpeed(5, 0, 600)).toBeLessThan(0)
    expect(edgeSpeed(599, 0, 600)).toBeGreaterThan(edgeSpeed(560, 0, 600))
  })
})
