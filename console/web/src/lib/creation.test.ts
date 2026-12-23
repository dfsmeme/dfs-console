import { describe, expect, it } from 'vitest'
import { creationRows } from './creation'

describe('新建的步骤', () => {
  it.each([
    [false, 'running'],
    [true, 'failed'],
  ])('当前步之前的算做完（失败：%s）', (failed, state) => {
    expect(creationRows('git', failed).map((row) => [row.step, row.state])).toEqual([
      ['files', 'done'],
      ['git', state],
      ['commit', 'waiting'],
    ])
  })

  it('还没收到进度时都在等', () => {
    expect(creationRows(null, false).every(({ state }) => state === 'waiting')).toBe(true)
  })
})
