import { expect, it } from 'vitest'
import { delegateTarget } from './view-delegate'

it('指明了别的项目时在那个项目新开会话，没指明或就是本项目时照原来的', () => {
  const own = { parentId: 'thr_1', projectId: 'prj_a' }
  expect(delegateTarget(own, undefined)).toBe(own)
  expect(delegateTarget(own, 'prj_a')).toBe(own)
  expect(delegateTarget(own, 'prj_b')).toEqual({ parentId: null, projectId: 'prj_b' })
  expect(delegateTarget({ parentId: null, projectId: null }, 'prj_b')).toEqual({ parentId: null, projectId: 'prj_b' })
})
