import { describe, expect, it } from 'vitest'
import {
  VIEW_KEPT_CHECK_MS,
  VIEW_LOAD_TIMEOUT_MS,
  VIEW_READY_CHECK_MS,
  VIEW_SETTLED_MS,
  VIEW_STALLED_CHECK_MS,
  type ViewLoadReport,
  type ViewLook,
  watchViewLoad,
} from './view-ready'

function watch() {
  let now = 0
  let look: ViewLook = 'pending'
  let pending: { run: () => void; at: number } | null = null
  const changes: [ViewLoadReport['load'], boolean, number][] = []
  const stop = watchViewLoad(
    {
      look: () => look,
      now: () => now,
      schedule: (run, ms) => {
        pending = { run, at: now + ms }
        return () => {
          pending = null
        }
      },
    },
    ({ load, broken }) => changes.push([load, broken, now]),
  )
  const advance = (ms: number) => {
    const until = now + ms
    while (pending && pending.at <= until) {
      const { run, at } = pending
      pending = null
      now = at
      run()
    }
    now = until
  }
  const see = (next: ViewLook) => {
    look = next
  }
  return { advance, changes, stop, see }
}

describe('视图载入到画出内容', () => {
  it('画出内容马上收掉载入中', () => {
    const view = watch()
    view.advance(1010)
    expect(view.changes).toEqual([])
    view.see('content')
    view.advance(VIEW_READY_CHECK_MS)
    expect(view.changes).toEqual([['ready', false, 1050]])
  })

  it('一直没等到脚本：到时限报没载入出来，这份算坏的；之后出了内容照样恢复', () => {
    const view = watch()
    view.advance(VIEW_LOAD_TIMEOUT_MS * 2)
    expect(view.changes).toEqual([['stalled', true, VIEW_LOAD_TIMEOUT_MS]])
    view.see('content')
    view.advance(VIEW_STALLED_CHECK_MS)
    expect(view.changes.at(-1)?.slice(0, 2)).toEqual(['ready', false])
  })

  it('页面载完还是空的：提示照旧到时限才换成失败，但很快就算坏的', () => {
    const view = watch()
    view.see('blank')
    view.advance(VIEW_SETTLED_MS)
    expect(view.changes).toEqual([])
    view.advance(VIEW_READY_CHECK_MS)
    expect(view.changes).toEqual([['loading', true, VIEW_SETTLED_MS + VIEW_READY_CHECK_MS]])
    view.advance(VIEW_LOAD_TIMEOUT_MS)
    expect(view.changes.at(-1)).toEqual(['stalled', true, VIEW_LOAD_TIMEOUT_MS])
  })

  it('刚载完、还没来得及画的不算坏的', () => {
    const view = watch()
    view.see('blank')
    view.advance(VIEW_SETTLED_MS / 2)
    view.see('content')
    view.advance(VIEW_READY_CHECK_MS)
    expect(view.changes.map(([load, broken]) => [load, broken])).toEqual([['ready', false]])
  })

  it('画出过内容以后整页变空：重新显示载入中、重新计时', () => {
    const view = watch()
    view.see('content')
    view.advance(VIEW_LOAD_TIMEOUT_MS)
    view.see('blank')
    view.advance(VIEW_KEPT_CHECK_MS)
    expect(view.changes.at(-1)?.slice(0, 2)).toEqual(['loading', false])
    view.advance(VIEW_SETTLED_MS + VIEW_READY_CHECK_MS)
    expect(view.changes.at(-1)?.slice(0, 2)).toEqual(['loading', true])
    view.advance(VIEW_LOAD_TIMEOUT_MS)
    expect(view.changes.at(-1)?.[0]).toBe('stalled')
  })

  it('载到的是一段报错文字：照样显示，但算坏的', () => {
    const view = watch()
    view.see('refused')
    view.advance(VIEW_READY_CHECK_MS)
    expect(view.changes).toEqual([['ready', true, VIEW_READY_CHECK_MS]])
  })

  it('停了就不再查', () => {
    const view = watch()
    view.stop()
    view.see('content')
    view.advance(VIEW_LOAD_TIMEOUT_MS)
    expect(view.changes).toEqual([])
  })
})
