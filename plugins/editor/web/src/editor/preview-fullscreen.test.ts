import { describe, expect, it } from 'vitest'
import { nextRate, previewBlurry } from './preview-fullscreen'

describe('nextRate', () => {
  it('点一下换下一档，最快之后回到最慢', () => {
    expect(nextRate(1)).toBe(1.5)
    expect(nextRate(2)).toBe(0.25)
  })
})

describe('previewBlurry', () => {
  const base = {
    active: true,
    original: false,
    compositionWidth: 1920,
    compressedWidth: 1280,
    pictureWidth: 1920,
    pixelRatio: 1,
  }

  it('横屏样片全屏放得比压缩版宽时算发虚', () => {
    expect(previewBlurry(base)).toBe(true)
  })

  it('竖屏 1080 宽的样片不比压缩版宽，不算', () => {
    expect(previewBlurry({ ...base, compositionWidth: 1080, pictureWidth: 506 })).toBe(false)
  })

  it('画面没放到压缩版那么宽、看着原片、不在全屏时不算', () => {
    expect(previewBlurry({ ...base, pictureWidth: 1000 })).toBe(false)
    expect(previewBlurry({ ...base, original: true })).toBe(false)
    expect(previewBlurry({ ...base, active: false })).toBe(false)
  })

  it('按设备像素算', () => {
    expect(previewBlurry({ ...base, pictureWidth: 1000, pixelRatio: 2 })).toBe(true)
  })
})
