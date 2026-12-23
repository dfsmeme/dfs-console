import {
  DRAG_REF_TYPE,
  type DragRef,
  PROJECT_FILE_DRAG_TYPE,
  REF_DROPPED,
  VIEW_DRAG_ENDED,
  VIEW_DRAG_STARTED,
} from '@dfs/contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { dropKindOf } from '@/components/chat/file-drop-zone'
import { activeRefDrag, dropRef, endRefDrag, forgetRefDrags, noteRefDrag, viewRefDrag } from './ref-drag'
import { joinWorkspace, leaveWorkspace, showInWorkspace, workspaceOwner } from './view-bridge'

const ref: DragRef = { v: 1, plugin: 'assets', kind: 'asset', id: 'ast1', label: '素材 · 录音', token: 'abcdefgh1' }
const transfer = (value: DragRef | string) => ({
  getData: (type: string) =>
    type === DRAG_REF_TYPE ? (typeof value === 'string' ? value : JSON.stringify(value)) : '',
})

describe('从视图拖进会话的引用', () => {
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
    noteRefDrag({ ref, owner: 't1', source: 'assets', post })
    expect(dropRef(transfer(ref), 't1')).toBe('dropped')
    expect(post).toHaveBeenCalledWith({ method: REF_DROPPED, params: { token: ref.token, kind: 'asset', id: 'ast1' } })
    expect(dropRef(transfer(ref), 't1')).toBe('lost')
  })

  it('token 对不上、来源页面不是这个会话的、拖动已经结束，都算没放进去', () => {
    const post = vi.fn()
    noteRefDrag({ ref, owner: 't1', source: 'assets', post })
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
    noteRefDrag({ ref, owner: 't1', source: 'assets', post })
    forgetRefDrags('t2', 'assets')
    expect(activeRefDrag()).not.toBeNull()
    forgetRefDrags('t1', 'assets')
    expect(dropRef(transfer(ref), 't1')).toBe('lost')
    expect(post).not.toHaveBeenCalled()
  })
})

describe('从项目的工作面板拖进会话', () => {
  const panel = workspaceOwner('prj_1')
  const other = workspaceOwner('prj_2')
  const leave: (() => void)[] = []
  afterEach(() => {
    for (const run of leave.splice(0)) run()
  })
  const join = (conversation: string, workspace: string) => leave.push(joinWorkspace(conversation, workspace))
  const show = (workspace: string, conversation: string) => {
    showInWorkspace(workspace, conversation)
    leave.push(() => leaveWorkspace(workspace))
  }
  const drag = () => {
    const post = vi.fn()
    noteRefDrag({ ref, owner: panel, source: 'shotlist', post })
    return post
  }

  it('放进这个项目正显示的会话，新会话和已有会话一样，切了会话跟着走', () => {
    join('new-a', panel)
    join('thr_b', panel)
    show(panel, 'new-a')
    const first = drag()
    expect(dropRef(transfer(ref), 'new-a')).toBe('dropped')
    expect(first).toHaveBeenCalledOnce()
    show(panel, 'thr_b')
    drag()
    expect(dropRef(transfer(ref), 'thr_b')).toBe('dropped')
  })

  it('别的项目的会话、没在显示的会话、工作面板里的子会话都放不进去', () => {
    join('new-a', panel)
    join('thr_b', panel)
    join('new-c', other)
    show(panel, 'new-a')
    show(other, 'new-c')
    const post = drag()
    for (const target of ['new-c', 'thr_b', `${panel}~thr_d`]) expect(dropRef(transfer(ref), target)).toBe('lost')
    expect(post).not.toHaveBeenCalled()
  })

  it('来源页面重新加载或关掉后作废，同一个工作面板里别的页面不影响', () => {
    join('new-a', panel)
    show(panel, 'new-a')
    drag()
    forgetRefDrags(panel, 'storyboard')
    expect(dropRef(transfer(ref), 'new-a')).toBe('dropped')
    const post = drag()
    forgetRefDrags(panel, 'shotlist')
    expect(dropRef(transfer(ref), 'new-a')).toBe('lost')
    expect(post).not.toHaveBeenCalled()
  })
})
