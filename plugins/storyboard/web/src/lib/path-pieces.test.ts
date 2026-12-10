import { describe, expect, it } from 'vitest'
import { pathPieces, textPieces } from './path-pieces'

describe('路径只在 / 后面断行', () => {
  it('每一段带着它后面的 /，拼回去就是原路径', () => {
    const texts = (value: string) => pathPieces(value).map((piece) => piece.text)
    expect(texts('remotion/src/chapters/intro.tsx')).toEqual(['remotion/', 'src/', 'chapters/', 'intro.tsx'])
    expect(texts('/home/user/录屏 测试一.mp4')).toEqual(['/', 'home/', 'user/', '录屏 测试一.mp4'])
    expect(pathPieces('remotion/src/')).toEqual([
      { text: 'remotion/', end: 9 },
      { text: 'src/', end: 13 },
    ])
    expect(texts('storyboard.md')).toEqual(['storyboard.md'])
    expect(texts('')).toEqual([])
  })

  it('说明里夹着的路径单独拿出来，其余照原样', () => {
    expect(textPieces('工程里的导出（remotion/src/script/storyboard.json）读不出来')).toEqual([
      { text: '工程里的导出（', path: false, tail: '', end: 7 },
      { text: 'remotion/src/script/storyboard.json', path: true, tail: '）', end: 43 },
      { text: '读不出来', path: false, tail: '', end: 47 },
    ])
    expect(textPieces('需求写在（requirements.md）里')).toEqual([
      { text: '需求写在（requirements.md）里', path: false, tail: '', end: 22 },
    ])
    expect(textPieces('remotion/src/a.tsx 第 3 行').map((piece) => piece.path)).toEqual([true, false])
    expect(textPieces('写进了 remotion/src/storyboard.json。').map((piece) => [piece.text, piece.tail])).toEqual([
      ['写进了 ', ''],
      ['remotion/src/storyboard.json', '。'],
    ])
    expect(textPieces('')).toEqual([])
  })
})
