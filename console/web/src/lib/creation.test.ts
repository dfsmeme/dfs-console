import { describe, expect, it } from 'vitest'
import { REMOTION_ENGINE } from '../../../shared/edition'
import { creationRows } from './creation'

describe('新建的步骤', () => {
  it('HyperFrames 多一步装 GSAP；当前步之前的算做完', () => {
    expect(creationRows('hyperframes', 'gsap', false).map(({ step, state }) => [step, state])).toEqual([
      ['files', 'done'],
      ['git', 'done'],
      ['engine', 'done'],
      ['gsap', 'running'],
      ['commit', 'waiting'],
    ])
  })

  it.runIf(REMOTION_ENGINE)('Remotion 装依赖在官方命令里；失败的那步标出来', () => {
    const rows = creationRows('remotion', 'engine', true)
    expect(rows.map(({ step, state }) => [step, state])).toEqual([
      ['files', 'done'],
      ['git', 'done'],
      ['engine', 'failed'],
      ['commit', 'waiting'],
    ])
    expect(rows[2]?.label).toBe('用 create-video 创建 Remotion 项目并安装依赖')
  })

  it('还没收到进度时都在等', () => {
    expect(creationRows('remotion', null, false).every(({ state }) => state === 'waiting')).toBe(true)
  })
})
