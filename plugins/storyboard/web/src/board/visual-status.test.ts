import { describe, expect, it } from 'vitest'
import type { VisualView } from '../../../shared/visuals'
import { visualsCopy } from '../copy/board/visuals'
import { visualTitle, visualTone } from './visual-status'

const JOB: VisualView = {
  id: 'vis_1',
  state: 'running',
  kind: 'broll',
  panelId: 'p1',
  materialId: 'm1',
  what: '夜景',
  purpose: '开场',
  prompt: '城市夜景',
  seconds: 5,
  aspect: '9:16',
  platform: 'fal',
  model: 'some/model',
  files: [],
  progress: 'queued',
  ahead: null,
  cancel: null,
  assetId: null,
  linked: false,
  at: 1,
  problem: null,
  canCancel: true,
  test: false,
  leftover: false,
}

const copy = visualsCopy.zh
const titled = (change: Partial<VisualView>) => visualTitle({ ...JOB, ...change }, copy)

describe('生成请求的标题', () => {
  it('请求取消、平台收到和已经取消分得开', () => {
    const titles = [titled({ cancel: 'asked' }), titled({ cancel: 'accepted' }), titled({ state: 'cancelled' })]
    expect(titles).toEqual([copy.cancelAsked, copy.cancelAccepted, copy.cancelled])
    expect(new Set(titles).size).toBe(3)
  })

  it('没有关联上的不说已关联', () => {
    expect(titled({ state: 'done', linked: true })).toBe(copy.done)
    expect(titled({ state: 'done', linked: false })).toBe(copy.doneKept)
  })

  it('有问题或在取消时不显示成正常', () => {
    expect(visualTone(JOB)).toBe('success')
    expect(visualTone({ ...JOB, problem: '查不到进度' })).toBe('warning')
    expect(visualTone({ ...JOB, cancel: 'accepted' })).toBe('warning')
    expect(visualTone({ ...JOB, state: 'failed' })).toBe('error')
  })
})
