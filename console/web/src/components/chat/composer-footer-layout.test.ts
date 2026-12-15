import { describe, expect, it } from 'vitest'
import {
  COMPOSER_FOOTER_COMPACT_BREAKPOINT_PX,
  FOOTER_FITS,
  footerOverflows,
  nextFooterFit,
  shouldUseCompactComposerFooter,
} from './composer-footer-layout'

describe('shouldUseCompactComposerFooter', () => {
  it('收紧在 T3 的 620px 断点以下', () => {
    expect(COMPOSER_FOOTER_COMPACT_BREAKPOINT_PX).toBe(620)
    expect(shouldUseCompactComposerFooter(480)).toBe(true)
    expect(shouldUseCompactComposerFooter(619)).toBe(true)
    expect(shouldUseCompactComposerFooter(620)).toBe(false)
    expect(shouldUseCompactComposerFooter(900)).toBe(false)
  })

  it('还没量到宽度时不收', () => {
    expect(shouldUseCompactComposerFooter(null)).toBe(false)
  })
})

describe('输入框下面一行放不下时怎么收', () => {
  it('短模型名都放不下时先保留 provider 图标和推理强度，再只留图标，最后权限模式也只留图标', () => {
    expect(FOOTER_FITS).toEqual([
      { model: 'full', permission: 'full' },
      { model: 'effort', permission: 'full' },
      { model: 'icon', permission: 'full' },
      { model: 'icon', permission: 'icon' },
    ])
  })

  it('模型名能读时保留省略后的文字，只有几个像素时再收起', () => {
    expect(footerOverflows(185, [106, 77], 2, { clientWidth: 76, scrollWidth: 92 })).toBe(false)
    expect(footerOverflows(106, [27, 77], 2, { clientWidth: 0, scrollWidth: 92 })).toBe(true)
    expect(footerOverflows(120, [41, 77], 2, { clientWidth: 11, scrollWidth: 92 })).toBe(true)
    expect(footerOverflows(130, [51, 77], 2, { clientWidth: 21, scrollWidth: 21 })).toBe(false)
  })

  it('按控件的实际宽度和间距算放不放得下，差半个像素以内算放得下', () => {
    expect(footerOverflows(200, [120, 76], 2)).toBe(false)
    expect(footerOverflows(200, [120, 79], 2)).toBe(true)
    expect(footerOverflows(200, [120, 78.4], 2)).toBe(false)
    expect(footerOverflows(100, [], 2)).toBe(false)
  })

  it('放不下就往下收一档，收到最后一档为止；放得下就停在这一档', () => {
    expect(nextFooterFit(0, true)).toBe(1)
    expect(nextFooterFit(1, false)).toBe(1)
    expect(nextFooterFit(FOOTER_FITS.length - 1, true)).toBe(FOOTER_FITS.length - 1)
  })
})
