import { describe, expect, it, vi } from 'vitest'
import {
  createdRequest,
  deliverCreated,
  noteCreated,
  noteOwnerTabAction,
  ownerTabAction,
  registerCreatedHandler,
} from './created-open'

const storyboard = { window: 'storyboard', params: { panel: 'p1' } }
const styles = { window: 'styles', params: { style: 'sty_1' } }

describe('助手建了东西时自动开的窗口', () => {
  it('窗口、窗口键和定位参数换成工作面板的请求', () => {
    expect(createdRequest(storyboard)).toEqual({ tab: 'storyboard', params: 'panel=p1', label: null })
    expect(createdRequest({ window: 'editor.viewer', key: 'a/b.mp4' })).toEqual({
      tab: 'editor.viewer|a/b.mp4',
      params: null,
      label: null,
    })
  })

  it('一轮里同一种窗口只开第一次，几种按先后开', () => {
    const first = noteCreated(undefined, { turnId: 't1', targets: [storyboard] })
    expect(first.requests.map((request) => request.tab)).toEqual(['storyboard'])
    const again = noteCreated(first.turn, {
      turnId: 't1',
      targets: [{ window: 'storyboard', params: { panel: 'p9' } }, styles],
    })
    expect(again.requests.map((request) => request.tab)).toEqual(['styles'])
    const twice = noteCreated(undefined, {
      turnId: 't1',
      targets: [storyboard, { ...storyboard, params: { panel: 'p2' } }],
    })
    expect(twice.requests).toHaveLength(1)
  })

  it('新的一轮重新算', () => {
    const first = noteCreated(undefined, { turnId: 't1', targets: [storyboard] })
    const next = noteCreated(first.turn, { turnId: 't2', targets: [storyboard] })
    expect(next.requests).toHaveLength(1)
  })

  it('自动开过以后负责人关掉它、切到别的标签、开新标签页：这一轮不再开', () => {
    const opened = noteCreated(undefined, { turnId: 't1', targets: [storyboard] }).turn
    for (const action of [
      { kind: 'close', tab: 'storyboard', active: 'storyboard' },
      { kind: 'select', tab: 'editor', active: 'storyboard' },
      { kind: 'new-tab' },
      { kind: 'open', tab: 'assets', active: 'storyboard' },
    ] as const) {
      const taken = noteOwnerTabAction(opened, action)
      expect(taken?.takenOver).toBe(true)
      expect(noteCreated(taken, { turnId: 't1', targets: [styles] }).requests).toEqual([])
      expect(noteCreated(taken, { turnId: 't2', targets: [styles] }).requests).toHaveLength(1)
    }
  })

  it('点的就是当前标签、关的是别的没在看的标签、还没自动开过时都不算', () => {
    const opened = noteCreated(undefined, { turnId: 't1', targets: [storyboard] }).turn
    expect(noteOwnerTabAction(opened, { kind: 'select', tab: 'storyboard', active: 'storyboard' })).toBe(opened)
    expect(noteOwnerTabAction(opened, { kind: 'close', tab: 'editor', active: 'storyboard' })).toBe(opened)
    const empty = { turnId: 't1', windows: [], tabs: [], takenOver: false }
    expect(noteOwnerTabAction(empty, { kind: 'new-tab' })).toBe(empty)
    expect(noteOwnerTabAction(undefined, { kind: 'new-tab' })).toBeUndefined()
  })

  it('交给建东西的那个对话；它没挂着时先存着，挂上时一起交', () => {
    const shown = vi.fn()
    const stop = registerCreatedHandler('thr_shown', shown)
    deliverCreated({ projectId: 'prj_1', threadId: 'thr_shown', turnId: 't1', targets: [storyboard] })
    expect(shown).toHaveBeenCalledTimes(1)
    deliverCreated({ projectId: 'prj_1', threadId: 'thr_later', turnId: 't1', targets: [storyboard] })
    deliverCreated({ projectId: 'prj_1', threadId: 'thr_later', turnId: 't1', targets: [styles] })
    const later = vi.fn()
    registerCreatedHandler('thr_later', later)
    expect(later).toHaveBeenCalledWith([
      { tab: 'storyboard', params: 'panel=p1', label: null },
      { tab: 'styles', params: 'style=sty_1', label: null },
    ])
    stop()
  })

  it('负责人在这一轮动过标签后，同一个对话后面建的不再交', () => {
    const handler = vi.fn()
    const stop = registerCreatedHandler('thr_owner', handler)
    deliverCreated({ projectId: 'prj_1', threadId: 'thr_owner', turnId: 't1', targets: [storyboard] })
    ownerTabAction('thr_owner', { kind: 'select', tab: 'editor', active: 'storyboard' })
    deliverCreated({ projectId: 'prj_1', threadId: 'thr_owner', turnId: 't1', targets: [styles] })
    expect(handler).toHaveBeenCalledTimes(1)
    deliverCreated({ projectId: 'prj_1', threadId: 'thr_owner', turnId: 't2', targets: [styles] })
    expect(handler).toHaveBeenCalledTimes(2)
    stop()
  })
})
