import {
  DRAG_REF_TYPE,
  type DragRef,
  PROJECT_FILE_DRAG_TYPE,
  REF_DROPPED,
  VIEW_DRAG_ENDED,
  VIEW_DRAG_STARTED,
} from '@dfs/contracts'
import { describe, expect, it, vi } from 'vitest'
import { dropKindOf } from '@/components/chat/file-drop-zone'
import { activeRefDrag, dropRef, endRefDrag, forgetRefDrags, noteRefDrag, viewRefDrag } from './ref-drag'

const ref: DragRef = { v: 1, plugin: 'assets', kind: 'asset', id: 'ast1', label: '素材 · 录音', token: 'abcdefgh1' }
const transfer = (value: DragRef | string) => ({
  getData: (type: string) =>
    type === DRAG_REF_TYPE ? (typeof value === 'string' ? value : JSON.stringify(value)) : '',
})

describe('从视图拖进对话的引用', () => {
  it('先认引用，再认文件，文字不管', () => {
    expect(dropKindOf(['Files', DRAG_REF_TYPE])).toBe('ref')
    expect(dropKindOf(['Files'])).toBe('files')
    expect(dropKindOf([PROJECT_FILE_DRAG_TYPE, 'text/plain'])).toBe('project-file')
    expect(dropKindOf(['text/plain'])).toBeNull()
  })

  it('认出视图报的开始和结束', () => {
    expect(viewRefDrag({ method: VIEW_DRAG_STARTED, params: ref })).toEqual({ kind: 'started', ref })
    expect(viewRefDrag({ method: VIEW_DRAG_ENDED, params: { token: ref.token } })).toEqual({
      kind: 'ended',
      token: ref.token,
    })
    expect(viewRefDrag({ method: 'ui/compose', id: 1, params: {} })).toBeNull()
  })

  it('松手时请来源视图生成卡片，只请一次', () => {
    const post = vi.fn()
    noteRefDrag({ ref, owner: 't1', post })
    expect(dropRef(transfer(ref), 't1')).toBe('dropped')
    expect(post).toHaveBeenCalledWith({ method: REF_DROPPED, params: { token: ref.token, kind: 'asset', id: 'ast1' } })
    expect(dropRef(transfer(ref), 't1')).toBe('lost')
  })

  it('token 对不上、来源页面不是这个对话的、拖动已经结束，都算没放进去', () => {
    const post = vi.fn()
    noteRefDrag({ ref, owner: 't1', post })
    expect(dropRef(transfer({ ...ref, token: 'zzzzzzzz9' }), 't1')).toBe('lost')
    expect(dropRef(transfer(ref), 't2')).toBe('lost')
    expect(dropRef(transfer('bad'), 't1')).toBe('lost')
    endRefDrag(ref.token)
    expect(activeRefDrag()).toBeNull()
    expect(dropRef(transfer(ref), 't1')).toBe('lost')
    expect(post).not.toHaveBeenCalled()
  })

  it('来源页面重新加载后，之前的拖动作废', () => {
    const post = vi.fn()
    noteRefDrag({ ref, owner: 't1', post })
    forgetRefDrags('t2')
    expect(activeRefDrag()).not.toBeNull()
    forgetRefDrags('t1')
    expect(dropRef(transfer(ref), 't1')).toBe('lost')
    expect(post).not.toHaveBeenCalled()
  })
})
