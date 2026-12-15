import { expect, it, vi } from 'vitest'
import { citationRegistry } from './citation'

it('各会话只从当前标签取引用操作，重挂后旧操作和撤销都失效', () => {
  const a = citationRegistry(),
    b = citationRegistry(),
    post = vi.fn()
  const old = a.register('board', 'first', post)
  const stale = a.get('board')
  expect(a.get('other')).toBeNull()
  expect(b.get('board')).toBeNull()
  const clear = a.register('board', 'second', post)
  old()
  stale?.()
  a.get('board')?.()
  clear()
  a.get('board')?.()
  expect(post.mock.calls).toEqual([
    [{ method: 'ui/notifications/cite', params: { registration: 'second', sequence: 1 } }],
  ])
})
