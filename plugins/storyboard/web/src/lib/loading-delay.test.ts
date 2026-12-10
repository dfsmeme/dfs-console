import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LoadingArea } from '@/components/empty-area'
import { LOADING_DELAY_MS, revealAfter } from './loading-delay'

describe('整块的载入中过 300ms 才出现', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('等的是 300ms', () => {
    expect(LOADING_DELAY_MS).toBe(300)
  })

  it('300ms 内不出现，到了才出现', () => {
    const reveal = vi.fn()
    revealAfter(reveal)
    vi.advanceTimersByTime(LOADING_DELAY_MS - 1)
    expect(reveal).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(reveal).toHaveBeenCalledTimes(1)
  })

  it('300ms 内读好了就一直不出现', () => {
    const reveal = vi.fn()
    const cancel = revealAfter(reveal)
    vi.advanceTimersByTime(LOADING_DELAY_MS - 50)
    cancel()
    vi.advanceTimersByTime(LOADING_DELAY_MS * 10)
    expect(reveal).not.toHaveBeenCalled()
  })

  it('刚挂上时只占着位置，不画图标和字', () => {
    const html = renderToStaticMarkup(createElement(LoadingArea, { title: '正在读取…', testId: 'storyboard-loading' }))
    expect(html).toContain('data-loading="waiting"')
    expect(html).toContain('data-testid="storyboard-loading"')
    expect(html).not.toContain('正在读取…')
    expect(html).not.toContain('data-slot="empty"')
  })
})
