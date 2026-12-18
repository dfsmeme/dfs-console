import { describe, expect, it } from 'vitest'
import {
  parseUploadBatchTarget,
  parseUploadTarget,
  UPLOAD_BATCH_LIMIT,
  UploadTarget,
  uploadBatchTarget,
} from './uploads.ts'

const thread = { kind: 'thread', threadKey: 'new:p', projectId: 'p', title: null } as const
const selectionIds = ['df5217011097ce36b9f2831434d8db45', 'df5217022c1c1bbc6d194e0d76cd3aa5']

describe('会话建批与历史目标分开解析', () => {
  it('选择标识原样对应每件，旧目标解析器不能悄悄降级', () => {
    const selected = { ...thread, selectionIds }
    const target = uploadBatchTarget(selected)
    expect(UploadTarget.safeParse(target).success).toBe(false)
    expect(parseUploadBatchTarget(target, 2)).toEqual({ ...selected, kind: 'thread-selection' })
    expect(parseUploadTarget(target)).toEqual(selected)
    expect(parseUploadTarget(selected)).toEqual(selected)
    expect(parseUploadTarget(thread)).toEqual(thread)
    expect(parseUploadBatchTarget(thread, 1)).toBe('old-page')
    expect(parseUploadBatchTarget(selected, 2)).toBe('old-page')
  })

  it('丢失、重复、格式不对、件数不等或超限都不能建批', () => {
    const target = uploadBatchTarget({ ...thread, selectionIds })
    for (const ids of [undefined, [], ['a'], [selectionIds[0], selectionIds[0]]]) {
      const bad = { ...target, selectionIds: ids }
      expect(parseUploadBatchTarget(bad, ids?.length ?? 2)).toBeNull()
      expect(parseUploadTarget(bad)).toBeNull()
    }
    expect(parseUploadBatchTarget(target, 1)).toBeNull()
    const ids = Array.from({ length: UPLOAD_BATCH_LIMIT + 1 }, (_, i) => i.toString(16).padStart(32, '0'))
    expect(parseUploadBatchTarget({ ...target, selectionIds: ids }, ids.length)).toBeNull()
    ids.pop()
    expect(parseUploadBatchTarget({ ...target, selectionIds: ids }, ids.length)).toBeTruthy()
  })

  it('委托草稿仍用原目标，不与普通选择混用', () => {
    const delegated = { ...thread, threadKey: 'thr_delegated_session:stamp:draft' }
    expect(parseUploadBatchTarget(uploadBatchTarget(delegated), 2)).toEqual(delegated)
    expect(parseUploadBatchTarget(uploadBatchTarget({ ...delegated, selectionIds }), 2)).toBeNull()
    expect(parseUploadBatchTarget({ ...delegated, selectionIds }, 2)).toBeNull()
  })
})
