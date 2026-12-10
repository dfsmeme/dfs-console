import { describe, expect, it } from 'vitest'
import type { AssetDetail } from '../../../shared/api'
import { defaultSource, NO_PREVIEW, ORIGINAL_UNPLAYABLE, originalToggle } from './play-source'

function playable(preview: AssetDetail['derived']['preview'], originalPlayable: boolean) {
  return {
    originalPlayable,
    derived: { thumbnail: 'ready', waveform: 'none', preview, previewProgress: null, previewError: null },
  } satisfies Pick<AssetDetail, 'derived' | 'originalPlayable'>
}

describe('查看原片：和剪辑的查看文件一样是一个开关按钮', () => {
  it('压缩版做好了、原片也放得了：默认放压缩版，按下去看原片，能用时不带提示', () => {
    const asset = playable('ready', true)
    expect(defaultSource(asset)).toBe('preview')
    expect(originalToggle(asset, 'preview')).toEqual({
      pressed: false,
      enabled: true,
      label: '查看原片',
      disabledReason: null,
    })
    expect(originalToggle(asset, 'file')).toMatchObject({ pressed: true, enabled: true, label: '正在查看原片' })
  })

  it('浏览器放不了原片的格式：按钮灰掉，提示写原因', () => {
    const asset = playable('ready', false)
    expect(originalToggle(asset, 'preview')).toMatchObject({
      pressed: false,
      enabled: false,
      disabledReason: ORIGINAL_UNPLAYABLE(),
    })
  })

  it('不做压缩版（录音、图片）：放的就是原片，按钮按下去灰着，提示写没有压缩版', () => {
    const asset = playable('none', true)
    expect(defaultSource(asset)).toBe('file')
    expect(originalToggle(asset, 'file')).toMatchObject({
      pressed: true,
      enabled: false,
      label: '正在查看原片',
      disabledReason: NO_PREVIEW(),
    })
  })

  it('没有能放的：不出按钮', () => {
    const asset = playable('pending', false)
    expect(defaultSource(asset)).toBeNull()
    expect(originalToggle(asset, null)).toBeNull()
  })
})
