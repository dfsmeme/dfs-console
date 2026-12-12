import { describe, expect, it } from 'vitest'
import { linesSeconds, spokenChars, voiceSeconds } from '../shared/animatic.ts'

describe('口播的时长', () => {
  it('中文一字一个，英文和数字一个词算两个，按每秒 4.5 个字估', () => {
    expect(spokenChars('难怪都说人类对手机的开发不足1%')).toBe(16)
    expect(spokenChars('能精准生成中文小字的photogen5.5，还有Videogen2.5')).toBe(16)
    expect(voiceSeconds('你看我这个文件夹里')).toBe(2)
    expect(voiceSeconds('现在有100多个产品图')).toBe(2.2)
    expect(voiceSeconds('好')).toBe(0.5)
    expect(voiceSeconds('，。')).toBeNull()
  })

  it('有录音段的句子按录音段的实际长度，没有的按字数估', () => {
    const take = { start: 1.25, end: 3.5 }
    expect(linesSeconds([{ text: '你看我这个文件夹里', take }])).toBe(2.3)
    expect(linesSeconds([{ text: '你看我这个文件夹里', take }, { text: '现在有100多个产品图' }])).toBe(4.5)
    expect(linesSeconds([{ text: '你看我这个文件夹里' }])).toBe(2)
    expect(linesSeconds([{ text: '，', take }])).toBe(2.3)
  })
})
