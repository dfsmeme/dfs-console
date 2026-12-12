import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toastManager } from '../components/ui/toast'
import { COMPOSED_TOAST_MS, showComposedToast } from './composed-toast'
import type { onComposeSent } from './host'

vi.mock('../components/ui/toast', () => ({ toastManager: { add: vi.fn(() => 'toast-1'), close: vi.fn() } }))

type SentListener = Parameters<typeof onComposeSent>[0]
const listeners = new Set<SentListener>()

vi.mock('./host', () => ({
  onComposeSent: vi.fn((listener: SentListener) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }),
}))

function sent(handoff: string) {
  for (const listener of [...listeners]) listener({ handoff, threadId: 'thr_1' })
}

describe('"已填入对话"的提示', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
    listeners.clear()
  })

  it('不用 toast 自己的计时：视图失去焦点时那个会停住', () => {
    showComposedToast('storyboard-1')
    expect(toastManager.add).toHaveBeenCalledWith(expect.objectContaining({ title: '已填入对话', timeout: 0 }))
  })

  it('过 5 秒自己收起，焦点在不在视图里都一样', () => {
    showComposedToast('storyboard-1')
    vi.advanceTimersByTime(COMPOSED_TOAST_MS - 1)
    expect(toastManager.close).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(toastManager.close).toHaveBeenCalledWith('toast-1')
    expect(listeners.size).toBe(0)
  })

  it('这张卡片发出去了马上收起，别的卡片发出去不管', () => {
    showComposedToast('storyboard-2')
    sent('storyboard-1')
    expect(toastManager.close).not.toHaveBeenCalled()
    sent('storyboard-2')
    expect(toastManager.close).toHaveBeenCalledTimes(1)
    expect(listeners.size).toBe(0)
    vi.advanceTimersByTime(COMPOSED_TOAST_MS)
    expect(toastManager.close).toHaveBeenCalledTimes(1)
  })

  it('连着填了两张，各收各的', () => {
    vi.mocked(toastManager.add).mockReturnValueOnce('toast-a').mockReturnValueOnce('toast-b')
    showComposedToast('storyboard-2')
    vi.advanceTimersByTime(1000)
    showComposedToast('storyboard-3')
    sent('storyboard-3')
    expect(toastManager.close).toHaveBeenCalledWith('toast-b')
    vi.advanceTimersByTime(COMPOSED_TOAST_MS - 1000)
    expect(toastManager.close).toHaveBeenLastCalledWith('toast-a')
  })
})
