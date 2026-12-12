import { describe, expect, it } from 'vitest'
import { phrases } from './phrases'

describe('phrases', () => {
  it('breaks only after punctuation and keeps the punctuation with its phrase', () => {
    expect(phrases('加第一场，写口播和画面方案；也能交给助手按需求写。')).toEqual([
      '加第一场，',
      '写口播和画面方案；',
      '也能交给助手按需求写。',
    ])
  })

  it('also breaks before an opening bracket, keeping the bracket with what it encloses', () => {
    expect(phrases('G 还没挂占位（成片里没有画面）：交给助手')).toEqual([
      'G 还没挂占位',
      '（成片里没有画面）：',
      '交给助手',
    ])
  })

  it('keeps text without punctuation whole', () => {
    expect(phrases('没有标点')).toEqual(['没有标点'])
    expect(phrases('')).toEqual([])
  })
})
