import { describe, expect, it, vi } from 'vitest'
import { createModalStack } from './host-modal'

describe('弹框告诉工作台', () => {
  it('第一个弹框开时说开着，最后一个关了才说关了', () => {
    const report = vi.fn()
    const modals = createModalStack(report)
    const closeImport = modals.open(() => {})
    const closeDelete = modals.open(() => {})
    expect(report.mock.calls).toEqual([[true]])
    closeDelete()
    expect(report.mock.calls).toEqual([[true]])
    closeImport()
    expect(report.mock.calls).toEqual([[true], [false]])
    closeImport()
    expect(report.mock.calls).toEqual([[true], [false]])
  })

  it('工作台请关弹框时交给最上面那个', () => {
    const modals = createModalStack(() => {})
    const first = vi.fn()
    const second = vi.fn()
    modals.open(first)
    const closeSecond = modals.open(second)
    modals.dismiss('outside')
    expect(second).toHaveBeenCalledWith('outside')
    expect(first).not.toHaveBeenCalled()
    closeSecond()
    modals.dismiss('escape')
    expect(first).toHaveBeenCalledWith('escape')
  })

  it('没有弹框时不做事', () => {
    const report = vi.fn()
    createModalStack(report).dismiss('outside')
    expect(report).not.toHaveBeenCalled()
  })
})
