import { describe, expect, it } from 'vitest'
import { AttachmentAccess } from './attachment-access'
import { PendingFiles, pendingFilesForDraft } from './pending-files'

const file = {
  key: 'pending-1',
  name: 'waiting.png',
  size: 3,
  sent: 0,
  status: 'waiting' as const,
  error: null,
  batchId: null,
  resumable: false,
}

it('本机草稿重挂后仍能逐件移除，回执到明细之间不漏附件、不重复、不复活', () => {
  const files = pendingFilesForDraft('draft')
  const other = { ...file, key: 'other' }
  files.add('', [file, other])
  const back = pendingFilesForDraft('draft')
  expect(pendingFilesForDraft('elsewhere').snapshot()).toEqual([])
  const choices = new Map([['batch:item', file.key]])
  back.confirm(choices)
  expect(back.remove('', null, other.key)).toBe(true)
  expect(files.submitted([file.key, other.key], { batchId: 'batch', itemIds: ['item', 'removed'] })).toEqual([
    'removed',
  ])
  files.finish(new Set([file.key, other.key]), false)
  const row = { ...file, batchId: 'batch', key: 'item' }
  expect(back.drafts('', [])).toMatchObject([{ ...row, selectionId: file.key }])
  expect(back.drafts('', [row])).toEqual([row])
  expect(back.drafts('', [], () => false)).toEqual([])
  back.confirm(choices)
  expect(back.snapshot()).toEqual([])
  expect(pendingFilesForDraft('draft')).not.toBe(back)
})

it('明细未到时先隐藏已移除的本机附件，桌面队列移除后再释放选择映射', () => {
  const files = pendingFilesForDraft('early')
  files.add('', [file])
  files.submitted([file.key], { batchId: 'batch', itemIds: ['item'] })
  files.finish(new Set([file.key]), false)
  expect(files.drafts('', [], () => false)).toEqual([])
  expect(pendingFilesForDraft('early').snapshot()).toMatchObject([{ selectionId: file.key }])
  expect(files.remove('', 'batch', 'item')).toBe(true)
  expect(pendingFilesForDraft('early')).not.toBe(files)
  files.confirm(new Map([['batch:item', file.key]]))
  expect(files.snapshot()).toEqual([])
})

describe('委托草稿的附件等待项', () => {
  it('同代核验不撤销等待，旧作用域结束后唤醒未返回的句柄且不再提交', async () => {
    const access = new AttachmentAccess('original', Date.now() + 60_000)
    const { files } = access
    access.update('verified')
    files.add(access.threadKey, [file])
    const handle = files.handle(file.key, new Promise(() => {}))
    access.update('checking')
    access.update('verified')
    expect(files.has(file.key)).toBe(true)
    access.update('closed')
    expect(await handle).toBeNull()
    expect(files.has(file.key)).toBe(false)
    expect(files.snapshot()).toMatchObject([{ target: 'original', attachment: 'failed' }])
    const renewed = new AttachmentAccess('renewed', Date.now() + 60_000, files)
    expect(files.snapshot().filter((item) => item.target === renewed.threadKey)).toEqual([])
  })

  it('移除一个未返回的句柄，不妨碍同批另一附件继续，迟到的结果也不能复活', async () => {
    const files = new PendingFiles()
    const other = { ...file, key: 'pending-2' }
    files.add('original', [file, other])
    let release = () => {}
    const first = files.handle(
      file.key,
      new Promise((resolve) => {
        release = () => resolve(null)
      }),
    )
    const second = files.handle(other.key, Promise.resolve(null))
    files.remove('original', null, file.key)
    expect(await Promise.all([first, second])).toEqual([null, null])
    release()
    expect(files.has(file.key)).toBe(false)
    expect(files.has(other.key)).toBe(true)
    expect(files.snapshot()).toHaveLength(1)
  })

  it('已移除的卡片不会交付，另一个草稿不继承移除记录', () => {
    const files = new PendingFiles()
    files.add('original', [file])
    const receipt = { batchId: 'batch', itemIds: ['asset'] }
    files.submitted([file.key], receipt)
    files.remove('original', 'batch', 'asset')
    expect(files.owns('original', 'batch', 'asset')).toBe(false)
    const next = new PendingFiles()
    next.add('next', [file])
    next.submitted([file.key], receipt)
    expect(next.owns('next', 'batch', 'asset')).toBe(true)
  })
})

describe('委托草稿登记批次', () => {
  const target = 'thread:grant'

  it('切回后移除失败项，先发布的完成项等原回执映射。同批同名的其余文件仍可交付', () => {
    const first = new AttachmentAccess(target, Date.now() + 60_000)
    const { files } = first
    const keys = [file.key, 'pending-2', 'pending-3']
    files.add(
      target,
      keys.map((key) => ({ ...file, key })),
    )
    first.update('closed')
    const back = new AttachmentAccess(target, Date.now() + 60_000, files)
    back.update('verified')
    expect(back.files.snapshot().every((item) => item.attachment === 'failed')).toBe(true)
    back.files.remove(target, null, 'pending-2')
    expect(files.owns(target, 'batch', 'kept')).toBe(false)
    const cancelled = files.submitted(keys, { batchId: 'batch', itemIds: [null, 'removed', 'kept'] })
    expect(cancelled).toEqual(['removed'])
    files.finish(new Set(keys), true)
    expect(files.owns(target, 'batch', 'removed')).toBe(false)
    expect(files.owns(target, 'batch', 'kept')).toBe(true)
    expect(files.owns('thread:renewed', 'batch', 'kept')).toBe(false)
    expect(files.owns(target, 'old', 'kept')).toBe(false)
    const [failed, kept] = files.drafts(target, [])
    expect(failed).toMatchObject({ key: file.key, attachment: 'failed' })
    expect(kept).toMatchObject({ key: 'kept', batchId: 'batch', status: 'waiting' })
    expect(kept.attachment).toBeUndefined()
    files.remove(target, null, file.key)
    files.remove(target, 'batch', 'kept')
    expect(files.snapshot()).toEqual([])
  })

  it('主动重加同名文件先收到回执，不必等旧批次，也不会被旧取消误伤', () => {
    const files = new PendingFiles()
    files.add(target, [file])
    files.interrupt(target)
    files.remove(target, null, file.key)
    files.add(target, [{ ...file, key: 'again' }])
    expect(files.submitted(['again'], { batchId: 'b2', itemIds: ['new'] })).toEqual([])
    files.finish(new Set(['again']), false)
    expect(files.submitted([file.key], { batchId: 'b1', itemIds: ['old'] })).toEqual(['old'])
    files.finish(new Set([file.key]), false)
    expect(files.owns(target, 'b2', 'new')).toBe(true)
    expect(files.owns(target, 'b1', 'old')).toBe(false)
  })

  it('仅切走不取消，登记被拒绝或放弃后释放记录', () => {
    const files = new PendingFiles()
    files.add(target, [file])
    files.interrupt(target)
    expect(files.submitted([file.key], { batchId: 'batch', itemIds: ['kept'] })).toEqual([])
    files.finish(new Set([file.key]), false)
    expect(files.owns(target, 'batch', 'kept')).toBe(true)
    files.remove(target, 'batch', 'kept')
    files.add(target, [file])
    files.remove(target, null, file.key)
    files.finish(new Set([file.key]), true)
    expect(files.snapshot()).toEqual([])
  })

  it('建批和取卡之间列表暂缺也不放行文字，恢复后只认当轮回执，明确移除后不回流', () => {
    const files = new PendingFiles()
    const current = { ...file, key: 'upload', batchId: 'batch', attachment: 'waiting' as const }
    const visible = [current, { ...file, key: 'stale' }]
    files.add(target, [file])
    expect(files.drafts(target, visible)).toMatchObject([{ key: file.key }])
    files.submitted([file.key], { batchId: 'batch', itemIds: ['upload'] })
    files.finish(new Set([file.key]), false)
    const [waiting] = files.drafts(target, [])
    expect(waiting).toMatchObject({ key: 'upload', batchId: 'batch', status: 'waiting', sent: 0 })
    expect(waiting.attachment).toBeUndefined()
    expect(files.snapshot().some((item) => item.target === target)).toBe(true)
    expect(files.drafts(target, visible)).toEqual([current])
    expect(files.drafts('other', visible)).toEqual([])
    files.remove(target, 'batch', 'upload')
    expect(files.drafts(target, visible)).toEqual([])
  })

  it('切回已登记的文件，旧批失败不能遮住新批等待项，按新批次只移除一次', () => {
    const files = new PendingFiles()
    files.add(target, [file])
    files.submitted([file.key], { batchId: 'new', itemIds: ['shared'] })
    files.interrupt(target)
    expect(files.has('shared')).toBe(false)
    const stale = { ...file, key: 'shared', batchId: 'old', attachment: 'failed' as const }
    const [upload] = files.drafts(target, [stale])
    expect(upload.attachment).toBeUndefined()
    expect(upload).toMatchObject({ key: 'shared', batchId: 'new', status: 'waiting' })
    expect(files.remove(target, upload.batchId, upload.key)).toBe(true)
    expect(files.remove(target, upload.batchId, upload.key)).toBe(false)
    expect(files.drafts(target, [{ ...stale, batchId: 'new' }])).toEqual([])
  })

  it('暂存交接时再移除一项，只清理它对应的正式编号，同名新草稿不接收旧项', () => {
    const files = new PendingFiles()
    files.add(target, [file, { ...file, key: 'second' }])
    const held = { batchId: 'held', itemIds: ['h1', 'h2'] }
    files.submitted([file.key, 'second'], held)
    files.remove(target, 'held', 'h2')
    files.add('next', [{ ...file, key: 'again' }])
    expect(files.submitted(held.itemIds, { batchId: 'real', itemIds: ['kept', 'gone'] })).toEqual(['gone'])
    expect(files.owns(target, 'real', 'kept')).toBe(true)
    expect(files.owns('next', 'real', 'gone')).toBe(false)
    expect(files.has('again')).toBe(true)
  })

  it('换批复用编号时只留本轮一行，旧明细和旧行操作不串到新批或另一个目标', () => {
    const files = new PendingFiles()
    const add = (thread: string, batchId: string, key: string) => {
      files.add(thread, [{ ...file, key }])
      files.submitted([key], { batchId, itemIds: ['shared'] })
    }
    add(target, 'old', 'first')
    add('other', 'elsewhere', 'other')
    add(target, 'new', 'again')
    const stale = { ...file, key: 'shared', batchId: 'old', attachment: 'waiting' as const }
    const current = { ...file, key: 'shared', batchId: 'new' }
    expect(files.drafts(target, [stale, current])).toEqual([current])
    expect(files.owns(target, 'old', 'shared')).toBe(false)
    expect(files.remove(target, 'old', 'shared')).toBe(false)
    expect(files.owns(target, 'new', 'shared')).toBe(true)
    expect(files.remove(target, 'new', 'shared')).toBe(true)
    expect(files.drafts(target, [stale, current])).toEqual([])
    expect(files.owns('other', 'elsewhere', 'shared')).toBe(true)
  })

  it('取卡期间移除后切回，迟到的明细不能认领新选择，同批其余件仍在等', async () => {
    const access = new AttachmentAccess(target, Date.now() + 60_000)
    const { files } = access
    files.add(target, [file, { ...file, key: 'second' }])
    files.submitted([file.key, 'second'], { batchId: 'b1', itemIds: ['shared', 'kept'] })
    access.update('checking')
    const check = access.waitForCheck()
    expect(files.remove(target, 'b1', 'shared')).toBe(true)
    expect(files.drafts(target, [])).toMatchObject([{ key: 'kept' }])
    access.update('closed')
    const back = new AttachmentAccess(target, Date.now() + 60_000, files)
    back.update('verified')
    files.add(target, [{ ...file, key: 'again' }])
    files.submitted(['again'], { batchId: 'b2', itemIds: ['shared'] })
    await check
    expect(access.allowed()).toBe(false)
    expect(back.files.owns(target, 'b1', 'shared')).toBe(false)
    expect(back.files.owns(target, 'b1', 'kept')).toBe(true)
    expect(back.files.owns(target, 'b2', 'shared')).toBe(true)
  })

  it('同批两个位置复用一个编号时只有一行', () => {
    const files = new PendingFiles()
    files.add(target, [file, { ...file, key: 'second' }])
    files.submitted([file.key, 'second'], { batchId: 'real', itemIds: ['shared', 'shared'] })
    expect(files.drafts(target, [])).toMatchObject([{ key: 'shared', batchId: 'real' }])
  })

  it('同一批复用同一上传编号时，移除其中一项不能取消保留项', () => {
    const files = new PendingFiles()
    files.add(target, [file])
    expect(files.submitted(['removed', file.key], { batchId: 'real', itemIds: ['id', 'id'] })).toEqual([])
    expect(files.owns(target, 'real', 'id')).toBe(true)
  })

  it('断网暂存换成正式批次只映射未移除项，远程普通输入框沿用上传中心', () => {
    const files = new PendingFiles()
    files.add(target, [file, { ...file, key: 'second' }])
    files.submitted([file.key, 'second'], { batchId: 'held', itemIds: ['h1', 'h2'] })
    files.remove(target, 'held', 'h1')
    expect(files.submitted(['h1', 'h2'], { batchId: 'real', itemIds: [null, 'second-id'] })).toEqual([])
    expect(files.owns(target, 'real', 'second-id')).toBe(true)
    expect(files.drafts(target, [])).toHaveLength(1)
    files.add('', [file])
    files.submitted([file.key], { batchId: 'local', itemIds: ['local-id'] })
    files.finish(new Set([file.key]), false)
    expect(files.drafts('', [file])).toEqual([file])
  })
})
