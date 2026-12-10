import { describe, expect, it } from 'vitest'
import {
  backwardTarget,
  drillsIntoSubmenu,
  forwardTarget,
  menuForGroup,
  moveAfterOps,
  moveTargets,
} from './panel-menu-model'

const panels = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id }))

describe('分镜的右键菜单', () => {
  it('选了两条以上、点在选中的一条上才是一组的菜单', () => {
    expect(menuForGroup(new Set(['a', 'b']), 'a')).toBe(true)
    expect(menuForGroup(new Set(['a', 'b']), 'c')).toBe(false)
    expect(menuForGroup(new Set(['a']), 'a')).toBe(false)
  })

  it('往前挪、往后挪各挪一条，到头了没有', () => {
    expect(forwardTarget(panels, 'a')).toBeNull()
    expect(forwardTarget(panels, 'b')).toEqual({ after: null })
    expect(forwardTarget(panels, 'd')).toEqual({ after: 'b' })
    expect(backwardTarget(panels, 'b')).toEqual({ after: 'c' })
    expect(backwardTarget(panels, 'e')).toBeNull()
  })

  it('一起挪到某一条后面时按原来的先后排在它后面', () => {
    const picked = new Set(['d', 'a'])
    expect(moveTargets(panels, picked).map((panel) => panel.id)).toEqual(['b', 'c', 'e'])
    expect(moveAfterOps(panels, picked, 'e')).toEqual([
      { op: 'move_panel', id: 'a', after: 'e' },
      { op: 'move_panel', id: 'd', after: 'a' },
    ])
  })

  it('窄的时候子菜单在原地展开', () => {
    expect(drillsIntoSubmenu(400)).toBe(true)
    expect(drillsIntoSubmenu(1200)).toBe(false)
  })
})
