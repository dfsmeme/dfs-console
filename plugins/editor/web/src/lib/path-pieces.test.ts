import { describe, expect, it } from 'vitest'
import { aroundPath, pathPieces } from './path-pieces'

describe('路径只在 / 后面折行', () => {
  it('每一段带着它后面的 /，拼回去就是原路径', () => {
    const texts = (value: string) => pathPieces(value).map((piece) => piece.text)
    expect(texts('remotion/out/meeting_notes_r1.mp4')).toEqual(['remotion/', 'out/', 'meeting_notes_r1.mp4'])
    expect(pathPieces('remotion/out/')).toEqual([
      { text: 'remotion/', end: 9 },
      { text: 'out/', end: 13 },
    ])
    expect(texts('a.mp4')).toEqual(['a.mp4'])
    expect(texts('')).toEqual([])
  })

  it('路径前后的字和路径连着，不在路径前后折开', () => {
    const path = 'remotion/out/demo_r3.mp4'
    expect(aroundPath(`放的是工程里的成片 ${path}`, path)).toEqual({ before: '放的是工程里的成片 ', after: '' })
    expect(aroundPath(`工程里已经没有 ${path} 了，放的是素材库里存的那份`, path)).toEqual({
      before: '工程里已经没有 ',
      after: ' 了，放的是素材库里存的那份',
    })
    expect(aroundPath(`成片留在工程里：${path}`, path)).toEqual({ before: '成片留在工程里：⁠', after: '' })
    expect(aroundPath(path, path)).toEqual({ before: '', after: '' })
  })

  it('说明里没有这个路径时不拆', () => {
    expect(aroundPath('放的是压缩版（拖得动、手机上也放得了）', 'remotion/out/a.mp4')).toBeNull()
    expect(aroundPath('随便一句', '')).toBeNull()
  })
})
