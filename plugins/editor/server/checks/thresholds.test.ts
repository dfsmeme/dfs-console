import { describe, expect, it } from 'vitest'
import { defaultThresholds, parseThresholds, THRESHOLD_NAMES, THRESHOLDS_OF, thresholdText } from './thresholds.ts'
import { CHECK_KINDS } from './types.ts'

describe('阈值', () => {
  it('没传的都用默认，传了的记作传入', () => {
    const parsed = parseThresholds({ corner_min: 12, voice_over_background_min: '12' })
    if (typeof parsed === 'string') throw new Error(parsed)
    expect(parsed.corner_min).toEqual({ value: 12, source: 'given' })
    expect(parsed.voice_over_background_min).toEqual({ value: 12, source: 'given' })
    expect(parsed.true_peak_max).toEqual({ value: -1, source: 'default' })
    expect(parseThresholds(undefined)).toEqual(defaultThresholds())
  })

  it('名字不对、不是数字、超出范围、上下限反了都说明', () => {
    expect(parseThresholds({ corner: 12 })).toContain('没有阈值 corner')
    expect(parseThresholds({ corner_min: 'abc' })).toBe('corner_min（四角亮度下限）要是数字')
    expect(parseThresholds({ corner_min: 300 })).toBe('corner_min（四角亮度下限）要在 0 到 255 之间')
    expect(parseThresholds({ loudness_min: -10, loudness_max: -14 })).toBe('loudness_min 不能大于 loudness_max')
    expect(parseThresholds([1])).toBe('thresholds 要是一个对象，键是阈值的名字')
  })

  it('结果里写用的值和来源', () => {
    const parsed = parseThresholds({ corner_min: 12 })
    if (typeof parsed === 'string') throw new Error(parsed)
    expect(thresholdText('corner_min', parsed.corner_min)).toBe('四角亮度下限 12（传入）')
    expect(thresholdText('loudness_max', parsed.loudness_max)).toBe('响度上限 -12 LUFS（默认）')
    expect(thresholdText('voice_over_background_max', parsed.voice_over_background_max)).toBe(
      '人声比背景声至多高：不查（默认）',
    )
  })

  it('每个阈值都归到一项检查', () => {
    const covered = CHECK_KINDS.flatMap((kind) => THRESHOLDS_OF[kind])
    expect([...covered].sort()).toEqual([...THRESHOLD_NAMES].sort())
  })
})
