import { describe, expect, it } from 'vitest'
import { KeyringCheck } from './keyring.ts'

function later(ms: number, value: boolean) {
  return new Promise<boolean>((done) => setTimeout(() => done(value), ms))
}

describe('能不能加密保存会话', () => {
  it('钥匙串还在等解锁时先算不能，再等一会儿就能用，只问一次', async () => {
    let asked = 0
    const check = new KeyringCheck({
      available: () => {
        asked += 1
        return later(60, true)
      },
      backend: () => 'gnome_libsecret',
      platform: 'linux',
    })
    expect(await check.state(5)).toBe('none')
    expect(await check.state(500)).toBe('system')
    expect(asked).toBe(1)
  })

  it('Linux 上只有简单加密时算弱', async () => {
    const check = new KeyringCheck({ available: async () => true, backend: () => 'basic_text', platform: 'linux' })
    expect(await check.state(100)).toBe('weak')
  })

  it('macOS 不看 Linux 的后端', async () => {
    const check = new KeyringCheck({ available: async () => true, backend: () => 'unknown', platform: 'darwin' })
    expect(await check.state(100)).toBe('system')
  })

  it('查的时候出错算不能', async () => {
    const check = new KeyringCheck({
      available: () => Promise.reject(new Error('no bus')),
      backend: () => 'unknown',
      platform: 'linux',
    })
    expect(await check.state(100)).toBe('none')
  })
})
