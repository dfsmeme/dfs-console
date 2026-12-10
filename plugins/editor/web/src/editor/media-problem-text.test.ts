import { describe, expect, it } from 'vitest'
import { addProblem, mediaProblemText } from './media-problem-text'

describe('预览里放不出来的文件', () => {
  it('文件不在时写找不到哪个文件，别的错写浏览器的原因', () => {
    expect(mediaProblemText('clips/ex_a.mp4', true, 'Format error')).toBe(
      '未找到 clips/ex_a.mp4：工程的 public 中不存在此文件，可能已删除或重命名',
    )
    expect(mediaProblemText('a.mov', false, 'DEMUXER_ERROR')).toBe('无法播放 a.mov：DEMUXER_ERROR')
    expect(mediaProblemText('a.mov', false, '')).toBe('无法播放 a.mov：浏览器无法读取此文件')
  })

  it('同一个文件重挂、换版本再报错只写一条', () => {
    const first = addProblem([], { path: 'clips/ex_a.mp4', text: 'x' })
    expect(addProblem(first, { path: 'clips/ex_a.mp4', text: 'y' })).toEqual(first)
    expect(addProblem(first, { path: 'b.mp4', text: 'z' })).toHaveLength(2)
  })
})
