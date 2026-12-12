import { describe, expect, it } from 'vitest'
import { blurryInFullscreen } from './fullscreen'

describe('blurryInFullscreen', () => {
  it('压缩版比原片窄、屏幕也比压缩版宽时算发虚', () => {
    expect(blurryInFullscreen(true, 1280, 3840, 1920)).toBe(true)
  })

  it('不在全屏、原片不比压缩版宽、屏幕不比压缩版宽时不算', () => {
    expect(blurryInFullscreen(false, 1280, 3840, 1920)).toBe(false)
    expect(blurryInFullscreen(true, 1280, 1280, 1920)).toBe(false)
    expect(blurryInFullscreen(true, 1280, 3840, 1280)).toBe(false)
  })

  it('宽度不知道时不算', () => {
    expect(blurryInFullscreen(true, null, 3840, 1920)).toBe(false)
    expect(blurryInFullscreen(true, 1280, null, 1920)).toBe(false)
  })
})
