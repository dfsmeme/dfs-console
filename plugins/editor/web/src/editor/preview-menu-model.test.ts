import { describe, expect, it } from 'vitest'
import { frameClock, frameTimeText, PICK_NEEDS_POINT, previewMenuModel } from './preview-menu-model'

describe('frameClock', () => {
  it('writes minutes, seconds and the frame inside the second', () => {
    expect(frameClock(0, 30)).toBe('0:00.00')
    expect(frameClock(1762, 30)).toBe('0:58.22')
    expect(frameClock(30 * 61 + 5, 30)).toBe('1:01.05')
  })

  it('adds hours past an hour', () => {
    expect(frameClock(30 * 3600 + 30 * 62 + 3, 30)).toBe('1:01:02.03')
  })

  it('pads frames to the width of the largest frame number', () => {
    expect(frameClock(124, 120)).toBe('0:01.004')
    expect(frameClock(7, 8)).toBe('0:00.7')
  })

  it('handles fractional rates', () => {
    expect(frameClock(30, 29.97)).toBe('0:01.00')
  })
})

describe('frameTimeText', () => {
  it('copies the clock and the frame number', () => {
    expect(frameTimeText(1762, 30)).toBe('0:58.22（第 1762 帧）')
  })
})

describe('previewMenuModel', () => {
  it('lists pick, a note on this moment, play or pause and copy time', () => {
    expect(
      previewMenuModel({ playing: false, pickBlocker: null, momentBlocker: null, openedBy: 'mouse' }).map(
        (entry) => entry.label,
      ),
    ).toEqual(['选中此处', '添加意见', '播放', '复制当前时间'])
    expect(
      previewMenuModel({ playing: true, pickBlocker: null, momentBlocker: null, openedBy: 'touch' })[2]?.label,
    ).toBe('暂停')
    expect(
      previewMenuModel({ playing: false, pickBlocker: null, momentBlocker: '不行', openedBy: 'keyboard' })[1]?.disabled,
    ).toBe('不行')
  })

  it('greys pick out when there is no point or it cannot pick', () => {
    expect(
      previewMenuModel({ playing: false, pickBlocker: null, momentBlocker: null, openedBy: 'keyboard' })[0]?.disabled,
    ).toBe(PICK_NEEDS_POINT())
    expect(
      previewMenuModel({ playing: false, pickBlocker: '不行', momentBlocker: null, openedBy: 'mouse' })[0]?.disabled,
    ).toBe('不行')
  })
})
