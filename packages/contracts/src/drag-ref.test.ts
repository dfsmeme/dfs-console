import { describe, expect, it } from 'vitest'
import {
  DRAG_REF_TYPE,
  hasDragRef,
  parseDragRef,
  REF_DROPPED,
  refHandoffId,
  startRefDrag,
  VIEW_DRAG_ENDED,
  VIEW_DRAG_STARTED,
} from './drag-ref.ts'
import { parseHostMessage, parseViewNotification } from './view.ts'

function transfer() {
  const data = new Map<string, string>()
  return {
    data,
    dataTransfer: {
      effectAllowed: 'uninitialized',
      setData: (type: string, value: string) => void data.set(type, value),
    },
  }
}

describe('拖进对话的引用', () => {
  it('拖动只带引用这一种数据，不带文字和链接；通知里是同一个引用', () => {
    const event = transfer()
    const started = startRefDrag(event, { plugin: 'assets', kind: 'asset', id: 'ast1', label: '素材 · 录音' })
    expect([...event.data.keys()]).toEqual([DRAG_REF_TYPE])
    expect(event.dataTransfer.effectAllowed).toBe('copy')
    const ref = parseDragRef(event.data.get(DRAG_REF_TYPE) ?? '')
    expect(ref).toEqual(started?.params)
    expect(ref?.token).toMatch(/^[0-9a-f]{24}$/)
    expect(parseViewNotification(started)?.method).toBe(VIEW_DRAG_STARTED)
  })

  it('认得出拖动的种类，坏的数据不算', () => {
    expect(hasDragRef(['Files'])).toBe(false)
    expect(hasDragRef(['text/plain', DRAG_REF_TYPE])).toBe(true)
    expect(hasDragRef(null)).toBe(false)
    expect(parseDragRef('not json')).toBeNull()
    expect(
      parseDragRef(JSON.stringify({ v: 1, plugin: 'assets', kind: 'clip', id: 'a', label: 'x', token: 'abcdefgh' })),
    ).toBeNull()
  })

  it('三种来源共用交接 ID；工作台和视图之间的两条通知', () => {
    expect(refHandoffId('asset', 'ast1')).toBe('asset-ast1')
    expect(refHandoffId('shot', 'hub_1_s1')).toBe('shot-hub_1_s1')
    expect(parseViewNotification({ method: VIEW_DRAG_ENDED, params: { token: 'abcdefgh' } })?.method).toBe(
      VIEW_DRAG_ENDED,
    )
    const dropped = { method: REF_DROPPED, params: { token: 'abcdefgh', kind: 'panel', id: 'hub_1' } }
    expect(parseHostMessage(dropped)).toEqual(dropped)
  })
})
