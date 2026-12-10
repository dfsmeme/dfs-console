import { describe, expect, it } from 'vitest'
import { hexToHsv, hsvToHex, normalizeAccentColor } from './color'

describe('颜色', () => {
  it('十六进制和 HSV 来回换', () => {
    for (const hex of ['#2563eb', '#d97757', '#000000', '#ffffff', '#1c8a43']) {
      const { h, s, v } = hexToHsv(hex)
      expect(hsvToHex(h, s, v)).toBe(hex)
    }
  })

  it('强调色只认 # 加 6 位十六进制', () => {
    expect(normalizeAccentColor(' #2563EB ')).toBe('#2563eb')
    expect(normalizeAccentColor('blue')).toBeNull()
    expect(normalizeAccentColor('')).toBeNull()
  })
})
