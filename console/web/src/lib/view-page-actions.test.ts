import { PAGE_ACTION, VIEW_MODAL_CHANGED, VIEW_PAGE_ACTIONS } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import { pageActionMessage, viewPageActions } from './view-page-actions'

describe('整页插件的操作按钮', () => {
  it('认出视图报来的按钮，没写的取默认', () => {
    expect(
      viewPageActions({
        method: VIEW_PAGE_ACTIONS,
        params: { actions: [{ id: 'upload', label: '上传', icon: 'upload', primary: true }] },
      }),
    ).toEqual([{ id: 'upload', label: '上传', icon: 'upload', primary: true, busy: false, dot: null, note: null }])
    expect(viewPageActions({ method: VIEW_PAGE_ACTIONS, params: { actions: [] } })).toEqual([])
  })

  it('别的消息和不合规的不当按钮', () => {
    expect(viewPageActions({ method: VIEW_MODAL_CHANGED, params: { open: true } })).toBeNull()
    expect(viewPageActions({ method: VIEW_PAGE_ACTIONS, params: { actions: [{ id: 'x' }] } })).toBeNull()
  })

  it('点了哪个按钮告诉视图', () => {
    expect(pageActionMessage('new')).toEqual({ method: PAGE_ACTION, params: { id: 'new' } })
  })
})
