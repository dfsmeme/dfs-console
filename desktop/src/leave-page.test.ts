import { EventEmitter } from 'node:events'
import { setAmbientLanguage } from '@dfs/contracts'
import type { BaseWindow, WebContents } from 'electron'
import { beforeEach, expect, it, vi } from 'vitest'
import { askBeforeLeaving, type LeaveOptions } from './leave-page.ts'

const ask = vi.hoisted(() => vi.fn((_window: unknown, _options: { defaultId: number; cancelId: number }) => 1))
vi.mock('electron', () => ({ dialog: { showMessageBoxSync: ask } }))

beforeEach(() => {
  setAmbientLanguage('zh')
  ask.mockReset().mockReturnValue(1)
})

function page(options: Partial<LeaveOptions> = {}) {
  const shown = { visible: true, minimized: false }
  const window = { isDestroyed: () => false, isVisible: () => shown.visible, isMinimized: () => shown.minimized }
  const contents = new EventEmitter()
  askBeforeLeaving(contents as unknown as WebContents, () => window as BaseWindow, { title: 'Test', ...options })
  const leaves = (from = contents) => {
    const event = { preventDefault: vi.fn() }
    from.emit('will-prevent-unload', event)
    return event.preventDefault.mock.calls.length > 0
  }
  return { contents, window, shown, leaves }
}

it('默认留在此页，点了离开才放行，每次只问一次', () => {
  const stayed = vi.fn()
  const { leaves, window } = page({ stayed })
  expect(leaves()).toBe(false)
  expect(stayed).toHaveBeenCalledTimes(1)
  expect(ask).toHaveBeenCalledWith(window, expect.objectContaining({ defaultId: 1, cancelId: 1 }))
  ask.mockReturnValue(0)
  expect(leaves()).toBe(true)
  expect(ask).toHaveBeenCalledTimes(2)
  expect(stayed).toHaveBeenCalledTimes(1)
})

it('窗口没显示、程序自己换页时不弹框', () => {
  const { leaves, shown } = page()
  for (const hidden of [{ visible: false }, { visible: true, minimized: true }]) {
    Object.assign(shown, hidden)
    expect(leaves()).toBe(false)
  }
  expect(page({ decide: () => 'stay' }).leaves()).toBe(false)
  expect(page({ decide: () => 'leave' }).leaves()).toBe(true)
  expect(ask).not.toHaveBeenCalled()
})

it('页面开出的窗口也问，问的是它自己', () => {
  const { contents } = page({ decide: () => 'stay' })
  const child = page()
  const webContents = new EventEmitter()
  const opened = { ...child.window, webContents }
  contents.emit('did-create-window', opened)
  ask.mockReturnValue(0)
  expect(child.leaves(webContents)).toBe(true)
  expect(ask).toHaveBeenCalledExactlyOnceWith(opened, expect.anything())
})
