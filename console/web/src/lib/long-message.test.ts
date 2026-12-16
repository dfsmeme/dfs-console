import { describe, expect, it } from 'vitest'
import { cutHeight, isLongMessage, messageLength } from './long-message'

describe('长消息', () => {
  it('按字数算，汉字和表情都算一个字，首尾空白不算', () => {
    expect(messageLength('  九百字  ')).toBe(3)
    expect(messageLength('好👍')).toBe(2)
  })

  it('超过六百字或十四行才算长消息', () => {
    expect(isLongMessage('字'.repeat(600))).toBe(false)
    expect(isLongMessage('字'.repeat(601))).toBe(true)
    expect(isLongMessage(Array.from({ length: 14 }, () => '一行').join('\n'))).toBe(false)
    expect(isLongMessage(Array.from({ length: 15 }, () => '一行').join('\n'))).toBe(true)
  })
})

describe('收起时切在整行上', () => {
  const box = (top: number, bottom: number, text = true, lineHeight = 20) => ({ top, bottom, lineHeight, text })

  it('切在限高以内最后一个完整的块或整行后面', () => {
    expect(cutHeight([box(0, 60), box(70, 130)], 100)).toBe(90)
    expect(cutHeight([box(0, 60), box(70, 90), box(100, 200)], 100)).toBe(90)
    expect(cutHeight([box(0, 60), box(70, 200, false)], 100)).toBe(60)
  })

  it('第一块就超高时按行切；量不出时照限高', () => {
    expect(cutHeight([box(0, 400)], 230)).toBe(220)
    expect(cutHeight([], 240)).toBe(240)
  })
})
