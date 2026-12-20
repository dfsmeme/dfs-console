import { describe, expect, it, vi } from 'vitest'
import { clippedHeight, cutHeight, longMessageLength } from './long-message'

describe('长消息', () => {
  it('按字数算，汉字和表情都算一个字，首尾空白不算', () => {
    expect(longMessageLength(`  ${'好👍'.repeat(300)}  `)).toBeNull()
    expect(longMessageLength(`  ${'好👍'.repeat(301)}  `)).toBe(602)
  })

  it('超过六百字或十四行才算长消息', () => {
    expect(longMessageLength('字'.repeat(600))).toBeNull()
    expect(longMessageLength('字'.repeat(601))).toBe(601)
    expect(longMessageLength(Array.from({ length: 14 }, () => '一行').join('\n'))).toBeNull()
    expect(longMessageLength(Array.from({ length: 15 }, () => '一行').join('\n'))).toBe(44)
  })
})

describe('收起时切在整行上', () => {
  const box = (top: number, bottom: number, text = true, lineHeight = 20) => ({ top, bottom, lineHeight, text })

  it('切在限高以内最后一个完整的块或整行后面', () => {
    expect(cutHeight([box(0, 60), box(70, 130)], 100)).toBe(90)
    expect(cutHeight([box(0, 60), box(70, 90), box(100, 200)], 100)).toBe(90)
    expect(cutHeight([box(0, 60), box(70, 200, false)], 100)).toBe(60)
  })

  it('量到第一块完全在收起范围以外的内容就停，不再逐段读布局', () => {
    const read = vi.fn()
    const blocks = Array.from({ length: 500 }, (_, i) => ({
      tagName: 'P',
      querySelector: () => null,
      getBoundingClientRect: () => {
        read()
        return { top: i * 30, bottom: i * 30 + 20 }
      },
    }))
    const body = { getBoundingClientRect: () => ({ top: -4 }), querySelectorAll: () => blocks }
    vi.stubGlobal('getComputedStyle', (node: unknown) => ({
      lineHeight: '20px',
      paddingTop: node === body ? '4px' : '0px',
    }))
    try {
      expect(clippedHeight(body as unknown as HTMLElement, 3)).toBe(54)
      expect(read).toHaveBeenCalledTimes(3)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('第一块就超高时按行切；量不出时照限高', () => {
    expect(cutHeight([box(0, 400)], 230)).toBe(220)
    expect(cutHeight([], 240)).toBe(240)
  })
})
