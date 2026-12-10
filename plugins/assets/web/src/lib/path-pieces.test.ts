import { describe, expect, it } from 'vitest'
import { pathPieces } from './path-pieces'

describe('路径只在 / 后面断行', () => {
  it('每一段带着它后面的 /，拼回去就是原路径', () => {
    const path = '/home/user/.cache/r5/media/录屏 测试一.mp4'
    const texts = (value: string) => pathPieces(value).map((piece) => piece.text)
    expect(texts(path)).toEqual(['/', 'home/', 'user/', '.cache/', 'r5/', 'media/', '录屏 测试一.mp4'])
    expect(texts(path).join('')).toBe(path)
    expect(pathPieces('resources/rec/')).toEqual([
      { text: 'resources/', end: 10 },
      { text: 'rec/', end: 14 },
    ])
    expect(texts('a.mp4')).toEqual(['a.mp4'])
    expect(texts('')).toEqual([])
  })
})
