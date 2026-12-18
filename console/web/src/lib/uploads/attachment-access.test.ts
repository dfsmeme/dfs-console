import { describe, expect, it, vi } from 'vitest'
import { AttachmentAccess } from './attachment-access'

describe('委托附件等待当前核验', () => {
  it('取卡和文件句柄在刷新前后返回，都等当前查看通过才继续', async () => {
    const access = new AttachmentAccess('session:stamp', Date.now() + 60_000)
    access.update('verified')
    const deliver = vi.fn()
    async function finish(id: string) {
      await access.waitForCheck()
      if (access.allowed()) deliver(id)
    }
    access.update('checking')
    const card = finish('card')
    await Promise.resolve()
    expect(deliver).not.toHaveBeenCalled()
    access.update('verified')
    await card
    await finish('file')
    expect(deliver.mock.calls).toEqual([['card'], ['file']])
  })
  it('关闭等待中的旧目标后，同名项目和新授权都不能唤醒旧回调', async () => {
    const old = new AttachmentAccess('session:old', Date.now() + 60_000)
    old.update('checking')
    const waiting = old.waitForCheck()
    old.update('closed')
    const next = new AttachmentAccess('session:new', Date.now() + 60_000)
    next.update('verified')
    await waiting
    expect(old.allowed()).toBe(false)
    expect(next.allowed()).toBe(true)
  })
  it('短时间连点刷新只看最后一次核验，交付时仍检查到期和绑定', async () => {
    const access = new AttachmentAccess('session:stamp', Date.now())
    access.update('checking')
    const waiting = access.waitForCheck()
    access.update('verified')
    access.update('checking')
    expect(access.allowed()).toBe(false)
    access.update('verified')
    await waiting
    expect(access.allowed()).toBe(false)
    const missing = new AttachmentAccess('', Date.now() + 60_000)
    missing.update('verified')
    expect(missing.allowed()).toBe(false)
  })
})
