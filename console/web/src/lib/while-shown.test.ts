import { describe, expect, it } from 'vitest'
import { openWhileShown } from './while-shown'

function pageShow(persisted: boolean) {
  return Object.assign(new Event('pageshow'), { persisted })
}

function tracker() {
  const opened: { reopened: boolean; closed: boolean }[] = []
  const open = (reopened: boolean) => {
    const entry = { reopened, closed: false }
    opened.push(entry)
    return {
      close: () => {
        entry.closed = true
      },
    }
  }
  return { opened, open }
}

describe('openWhileShown', () => {
  it('页面进前进后退缓存时关掉，从缓存回来时重新打开', () => {
    const page = new EventTarget()
    const { opened, open } = tracker()
    openWhileShown(open, page)
    expect(opened).toEqual([{ reopened: false, closed: false }])

    page.dispatchEvent(new Event('pagehide'))
    expect(opened[0]?.closed).toBe(true)

    page.dispatchEvent(pageShow(true))
    expect(opened).toHaveLength(2)
    expect(opened[1]).toEqual({ reopened: true, closed: false })
  })

  it('普通的 pageshow 和重复的 pagehide 不多开也不多关', () => {
    const page = new EventTarget()
    const { opened, open } = tracker()
    openWhileShown(open, page)
    page.dispatchEvent(pageShow(false))
    page.dispatchEvent(pageShow(true))
    expect(opened).toHaveLength(1)
    page.dispatchEvent(new Event('pagehide'))
    page.dispatchEvent(new Event('pagehide'))
    expect(opened).toHaveLength(1)
  })

  it('停止后关掉，也不再跟着页面打开', () => {
    const page = new EventTarget()
    const { opened, open } = tracker()
    const stop = openWhileShown(open, page)
    stop()
    expect(opened[0]?.closed).toBe(true)
    page.dispatchEvent(new Event('pagehide'))
    page.dispatchEvent(pageShow(true))
    expect(opened).toHaveLength(1)
  })
})
