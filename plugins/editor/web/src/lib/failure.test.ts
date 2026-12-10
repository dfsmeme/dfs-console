import { describe, expect, it } from 'vitest'
import { errorText, failureOf, OFFLINE_TEXT, playFailureText } from './failure'

describe('failureOf', () => {
  it('says in Chinese that the service is unreachable and keeps the browser error for the details', () => {
    expect(failureOf(new TypeError('Failed to fetch'))).toEqual({ text: OFFLINE_TEXT(), detail: 'Failed to fetch' })
    expect(failureOf(new TypeError('NetworkError when attempting to fetch resource.')).text).toBe(OFFLINE_TEXT())
  })

  it('turns a bare HTTP status into a sentence with the code', () => {
    expect(failureOf(new Error('502 Bad Gateway'))).toEqual({
      text: '剪辑服务出错（状态 502），请稍后重试',
      detail: '502 Bad Gateway',
    })
  })

  it('passes the service’s own Chinese message through and hides other raw text behind the details', () => {
    expect(failureOf(new Error('合成 Intro 不在工程里'))).toEqual({ text: '合成 Intro 不在工程里', detail: null })
    expect(failureOf(new Error('500 工程里没有出片脚本'))).toEqual({ text: '500 工程里没有出片脚本', detail: null })
    const odd = failureOf(new Error('Unexpected token < in JSON at position 0'))
    expect(odd.text).toMatch(/^发生意外错误/)
    expect(odd.detail).toBe('Unexpected token < in JSON at position 0')
  })

  it('gives a one-line Chinese text where there is no room for details', () => {
    expect(errorText(new TypeError('Failed to fetch'))).toBe(OFFLINE_TEXT())
    expect(errorText(new Error('404 Not Found'))).toBe('剪辑服务出错（状态 404），请稍后重试')
    expect(errorText(new Error('没存上：磁盘满了'))).toBe('没存上：磁盘满了')
  })

  it('says why the browser would not play a file', () => {
    expect(playFailureText(new DOMException('play() failed because the user didn’t interact', 'NotAllowedError'))).toBe(
      '播放失败：浏览器阻止了播放，点击播放键重试',
    )
    expect(playFailureText(new DOMException('The element has no supported sources.', 'NotSupportedError'))).toMatch(
      /^无法播放：文件不存在或格式不受支持/,
    )
  })
})
