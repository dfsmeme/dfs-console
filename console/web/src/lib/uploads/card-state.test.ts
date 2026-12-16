import type { UploadBatchSummary, UploadSession } from '@dfs/contracts'
import type { LocalItem, UploadSnapshot } from '@dfs/ui/lib/upload-center'
import { describe, expect, it } from 'vitest'
import { statusOf, uploadDrafts } from './card-state'

const ME = 'dev#tab1'

function item(patch: Partial<UploadSession> = {}): UploadSession {
  return {
    id: 'u1',
    batchId: 'b1',
    ordinal: 0,
    name: 'big.mp4',
    size: 100,
    lastModified: null,
    offset: 12,
    state: 'uploading',
    projectId: null,
    folderPath: null,
    assetId: null,
    duplicate: false,
    expired: false,
    error: null,
    sender: null,
    createdAt: 1,
    updatedAt: 1,
    ...patch,
  }
}

function local(patch: Partial<LocalItem> = {}): LocalItem {
  return {
    id: 'u1',
    batchId: 'b1',
    name: 'big.mp4',
    size: 100,
    sent: 30,
    speed: null,
    phase: 'sending',
    error: null,
    fixes: [],
    pageOnly: false,
    ...patch,
  }
}

function snapshot(patch: Partial<UploadSnapshot>): UploadSnapshot {
  const batch = {
    id: 'b1',
    deviceId: 'dev',
    target: { kind: 'thread', projectId: 'p1', threadKey: 't1', title: null },
  } as UploadBatchSummary
  return {
    loaded: true,
    device: 'dev',
    batches: [batch],
    items: {},
    local: {},
    moving: false,
    error: null,
    resumable: [],
    unmatched: {},
    sender: ME,
    ...patch,
  }
}

describe('输入框上方文件卡片的状态', () => {
  it('这个页面在送：正在上传，用页面上的字节数', () => {
    expect(statusOf(item({ sender: ME }), local(), ME)).toEqual({ status: 'sending', sent: 30, error: null })
  })

  it('刷新、关掉浏览器以后这台设备没人在送：没传完，停在服务端收到的位置', () => {
    expect(statusOf(item(), undefined, ME)).toMatchObject({ status: 'stopped', sent: 12 })
    expect(statusOf(item({ sender: ME }), undefined, ME)).toMatchObject({ status: 'stopped' })
  })

  it('同一台设备的别的页面在送：正在上传，不算没传完；这边排着的也一样', () => {
    expect(statusOf(item({ sender: 'dev#tab2' }), undefined, ME)).toMatchObject({ status: 'sending', sent: 12 })
    expect(statusOf(item({ sender: 'dev#tab2' }), local({ phase: 'pending' }), ME)).toMatchObject({
      status: 'sending',
    })
  })

  it('暂停、断网、排队、校验各写各的', () => {
    expect(statusOf(item({ state: 'paused' }), undefined, ME).status).toBe('paused')
    expect(statusOf(item({ state: 'paused' }), local({ phase: 'pending' }), ME).status).toBe('paused')
    expect(statusOf(item(), local({ phase: 'retrying', error: '网络中断，稍后自动继续上传' }), ME)).toEqual({
      status: 'problem',
      sent: 30,
      error: '网络中断，稍后自动继续上传',
    })
    expect(statusOf(item(), local({ phase: 'pending' }), ME).status).toBe('waiting')
    expect(statusOf(item(), local({ sent: 100 }), ME).status).toBe('verifying')
  })

  it('只列这个会话的、没传完的；记着浏览器能不能直接拿回原来的文件', () => {
    const drafts = uploadDrafts(
      snapshot({
        items: { b1: [item(), item({ id: 'u2', state: 'done' }), item({ id: 'u3', state: 'failed' })] },
        resumable: ['b1'],
      }),
      ['t1'],
    )
    expect(drafts).toEqual([
      {
        key: 'u1',
        name: 'big.mp4',
        size: 100,
        sent: 12,
        status: 'stopped',
        error: null,
        batchId: 'b1',
        resumable: true,
      },
    ])
    expect(uploadDrafts(snapshot({ items: { b1: [item()] } }), ['t2'])).toEqual([])
  })

  it('过了 7 天被清掉的：留一张已过期的卡片，不算传了一半', () => {
    const expired = item({ state: 'failed', expired: true, offset: 0 })
    expect(statusOf(expired, undefined, ME)).toEqual({ status: 'expired', sent: 0, error: null })
    expect(uploadDrafts(snapshot({ items: { b1: [expired] } }), ['t1'])).toMatchObject([{ status: 'expired' }])
  })
})
