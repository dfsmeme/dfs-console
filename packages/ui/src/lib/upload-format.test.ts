import { describe, expect, it } from 'vitest'
import { formatUploadBytes, remainingText } from './upload-format'

describe('上传的数字', () => {
  it('字节一位小数，剩余时间取整到分', () => {
    expect(formatUploadBytes(512)).toBe('512 B')
    expect(formatUploadBytes(1.5 * 1024 * 1024)).toBe('1.5 MB')
    expect(remainingText(30)).toBe('还剩不到 1 分')
    expect(remainingText(25 * 60)).toBe('还剩约 25 分')
    expect(remainingText(85 * 60)).toBe('还剩约 1 小时 25 分')
  })
})
