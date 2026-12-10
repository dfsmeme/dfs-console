import { describe, expect, it } from 'vitest'
import { PickSessions, pickable } from './pick-session'

describe('挑素材的一次次打开', () => {
  it('这次打开时开始的上传，传完且弹框还开着才交回', () => {
    const sessions = new PickSessions()
    sessions.track(['u1'])
    expect(sessions.claims('u1')).toBe(true)
    expect(sessions.claims('u1')).toBe(false)
  })

  it('关了弹框，传完不交回；再打开也不认上一次的上传', () => {
    const sessions = new PickSessions()
    sessions.track(['u1', 'u2'])
    sessions.setOpen(false)
    expect(sessions.claims('u1')).toBe(false)
    sessions.setOpen(true)
    expect(sessions.claims('u2')).toBe(false)
    sessions.track(['u3'])
    expect(sessions.claims('u3')).toBe(true)
  })

  it('开关变了才通知', () => {
    const sessions = new PickSessions()
    let calls = 0
    sessions.subscribe(() => {
      calls += 1
    })
    sessions.setOpen(true)
    sessions.setOpen(false)
    sessions.setOpen(false)
    expect(calls).toBe(1)
  })

  it('只交回要的画面种类，没限定时都行', () => {
    expect(pickable({ media: 'audio' }, ['video', 'image'])).toBe(false)
    expect(pickable({ media: 'image' }, ['video', 'image'])).toBe(true)
    expect(pickable({ media: 'audio' }, [])).toBe(true)
  })
})
