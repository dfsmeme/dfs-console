import { MODAL_DISMISS, parseHostMessage, VIEW_MODAL_CHANGED } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import { modalDismissMessage, sameHole, shadeRects, viewModalChange } from './view-modal'

describe('视图开着弹框时压暗视图以外的地方', () => {
  it('认出视图说开着弹框、关了，别的消息不算', () => {
    expect(viewModalChange({ method: VIEW_MODAL_CHANGED, params: { open: true } })).toBe(true)
    expect(viewModalChange({ method: VIEW_MODAL_CHANGED, params: { open: false } })).toBe(false)
    expect(viewModalChange({ method: VIEW_MODAL_CHANGED, id: 3, params: { open: true } })).toBeNull()
    expect(viewModalChange({ method: 'ui/open-view', id: 1, params: { plugin: 'editor' } })).toBeNull()
    expect(viewModalChange('hello')).toBeNull()
  })

  it('暗处分成视图四周的几块，视图的位置空着，点得到视图里的弹框；各块不压在视图上，模糊时不带进视图里压暗的颜色', () => {
    expect(shadeRects({ left: 720.4, top: 48, width: 719.6, height: 852 })).toEqual([
      { side: 'left', left: 0, top: 0, bottom: 0, width: 720 },
      { side: 'right', left: 1440, top: 0, right: 0, bottom: 0 },
      { side: 'top', left: 720, top: 0, width: 720, height: 48 },
      { side: 'bottom', left: 720, top: 900, bottom: 0, width: 720 },
    ])
  })

  it('视图贴着左边和顶上时不出空的那几块', () => {
    expect(shadeRects({ left: 0, top: 0, width: 390, height: 700 }).map((rect) => rect.side)).toEqual([
      'right',
      'bottom',
    ])
  })

  it('视图看不见时不压暗', () => {
    expect(shadeRects(null)).toEqual([])
    expect(shadeRects({ left: 0, top: 0, width: 0, height: 0 })).toEqual([])
  })

  it('位置没变就不重画', () => {
    expect(sameHole({ left: 1, top: 2, width: 3, height: 4 }, { left: 1.2, top: 2, width: 3, height: 4 })).toBe(true)
    expect(sameHole({ left: 1, top: 2, width: 3, height: 4 }, { left: 9, top: 2, width: 3, height: 4 })).toBe(false)
    expect(sameHole(null, null)).toBe(true)
    expect(sameHole(null, { left: 1, top: 2, width: 3, height: 4 })).toBe(false)
  })

  it('点暗处、按 Esc 转告视图关掉弹框', () => {
    const message = modalDismissMessage('outside')
    expect(message).toEqual({ method: MODAL_DISMISS, params: { reason: 'outside' } })
    expect(parseHostMessage(message)).toEqual(message)
    expect(modalDismissMessage('escape').params).toEqual({ reason: 'escape' })
  })
})
