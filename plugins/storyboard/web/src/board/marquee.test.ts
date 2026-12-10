import { describe, expect, it } from 'vitest'
import { edgeSpeed, rangeOf, touched } from './marquee'

const order = [
  { id: 'p1', panel: null },
  { id: 'p1_s1', panel: 'p1' },
  { id: 'p1_s2', panel: 'p1' },
  { id: 'p2', panel: null },
  { id: 'p3', panel: null },
  { id: 'p3_s1', panel: 'p3' },
  { id: 'p4', panel: null },
]

describe('Shift 点连续选中', () => {
  it('两条粗分镜之间的都选中，展开着的镜头一起选', () => {
    expect(rangeOf(order, 'p1', 'p3')).toEqual(['p1', 'p1_s1', 'p1_s2', 'p2', 'p3', 'p3_s1'])
  })

  it('往上点也一样', () => {
    expect(rangeOf(order, 'p4', 'p2')).toEqual(['p2', 'p3', 'p3_s1', 'p4'])
  })

  it('从一个镜头到另一条，中间的镜头和粗分镜都选上', () => {
    expect(rangeOf(order, 'p1_s2', 'p2')).toEqual(['p1_s2', 'p2'])
  })

  it('上次点的那一行不在表上时不算连续选中', () => {
    expect(rangeOf(order, 'gone', 'p2')).toBeNull()
  })
})

describe('框选', () => {
  const rows = [
    { id: 'p1', left: 0, right: 800, top: 0, bottom: 100 },
    { id: 'p1_s1', left: 40, right: 800, top: 100, bottom: 160 },
    { id: 'p2', left: 0, right: 800, top: 170, bottom: 270 },
  ]

  it('碰到的行都选中', () => {
    expect(touched({ left: 100, right: 120, top: 90, bottom: 120 }, rows)).toEqual(['p1', 'p1_s1'])
    expect(touched({ left: 100, right: 120, top: 162, bottom: 168 }, rows)).toEqual([])
  })

  it('只碰到镜头行左边的空白不算碰到镜头', () => {
    expect(touched({ left: 0, right: 30, top: 110, bottom: 200 }, rows)).toEqual(['p2'])
  })

  it('靠近列表上下边缘时滚动，越靠边越快', () => {
    expect(edgeSpeed(300, 0, 600)).toBe(0)
    expect(edgeSpeed(590, 0, 600)).toBeGreaterThan(0)
    expect(edgeSpeed(5, 0, 600)).toBeLessThan(0)
    expect(edgeSpeed(599, 0, 600)).toBeGreaterThan(edgeSpeed(560, 0, 600))
  })
})
