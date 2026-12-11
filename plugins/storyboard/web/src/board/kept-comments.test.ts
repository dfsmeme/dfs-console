import { describe, expect, it } from 'vitest'
import { nextCommentId, parseKept } from './kept-comments'

describe('暂存的分镜意见记在这一页', () => {
  it('读回能用的，丢掉坏的', () => {
    const kept = [
      { id: 2, targets: ['p1'], spot: null, text: '口播太长' },
      { id: 5, targets: ['s1'], text: '换图', effect: { id: 'e1', name: '弹入' } },
      { id: 'x', targets: [], text: '' },
      { id: 6, targets: [1], text: '坏的' },
    ]
    const parsed = parseKept(JSON.stringify(kept))
    expect(parsed.map((comment) => comment.id)).toEqual([2, 5])
    expect(parsed[1]?.spot).toBeNull()
    expect(parsed[1]?.effect?.name).toBe('弹入')
    expect(nextCommentId(parsed)).toBe(6)
    expect(nextCommentId([])).toBe(1)
    expect(parseKept('{')).toEqual([])
    expect(parseKept(null)).toEqual([])
  })
})
