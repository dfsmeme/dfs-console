import { describe, expect, it } from 'vitest'
import { pathPieces, textPieces } from './path-pieces'

describe('路径只在 / 后面断行', () => {
  it('每一段带着它后面的 /，拼回去就是原路径', () => {
    const texts = (value: string) => pathPieces(value).map((piece) => piece.text)
    expect(texts('remotion/src/v15/lines.json')).toEqual(['remotion/', 'src/', 'v15/', 'lines.json'])
    expect(texts('/home/user/录屏 测试一.mp4')).toEqual(['/', 'home/', 'user/', '录屏 测试一.mp4'])
    expect(pathPieces('remotion/src/')).toEqual([
      { text: 'remotion/', end: 9 },
      { text: 'src/', end: 13 },
    ])
    expect(texts('storyboard.md')).toEqual(['storyboard.md'])
    expect(texts('')).toEqual([])
  })

  it('说明里夹着的路径单独拿出来，其余照原样', () => {
    expect(textPieces('从口播时间轴（remotion/src/v15/lines.json）导入了')).toEqual([
      { text: '从口播时间轴（', path: false, tail: '', end: 7 },
      { text: 'remotion/src/v15/lines.json', path: true, tail: '）', end: 35 },
      { text: '导入了', path: false, tail: '', end: 38 },
    ])
    expect(textPieces('从口播稿（requirements.md）导入了')).toEqual([
      { text: '从口播稿（requirements.md）导入了', path: false, tail: '', end: 24 },
    ])
    expect(textPieces('remotion/src/a.tsx 第 3 行').map((piece) => piece.path)).toEqual([true, false])
    expect(textPieces('写进了 remotion/src/storyboard.json。').map((piece) => [piece.text, piece.tail])).toEqual([
      ['写进了 ', ''],
      ['remotion/src/storyboard.json', '。'],
    ])
    expect(textPieces('')).toEqual([])
  })
})
