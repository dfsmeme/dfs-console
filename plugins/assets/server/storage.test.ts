import { describe, expect, it } from 'vitest'
import { isMovingError, StorageGate } from './storage.ts'

const config = { kind: 'local' as const, dir: '/data/storage', prefix: 'assets/' as never }

function gate(moving = false) {
  return new StorageGate({ config, moving })
}

describe('存储的闸门', () => {
  it('按配置拼出前缀下的路径，换配置后跟着换', async () => {
    const storage = gate()
    expect(storage.root).toBe('/data/storage/assets/')
    expect(storage.path('files/ab/x.mov')).toBe('/data/storage/assets/files/ab/x.mov')
    await storage.apply({ config: { ...config, dir: '/big/storage' }, moving: false })
    expect(storage.root).toBe('/big/storage/assets/')
  })

  it('换目录时不写新文件', async () => {
    const storage = gate(true)
    await expect(storage.write(async () => 'x')).rejects.toSatisfy(isMovingError)
  })

  it('停下写入时打断能打断的、等不能打断的写完才回', async () => {
    const storage = gate()
    const events: string[] = []
    let release = () => {}
    const steady = storage.write(
      () =>
        new Promise<string>((resolve) => {
          release = () => {
            events.push('steady done')
            resolve('ok')
          }
        }),
    )
    const abortable = storage.write(
      (_root, signal) =>
        new Promise<string>((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            events.push('aborted')
            reject(new Error('stop'))
          })
        }),
      { abortable: true },
    )
    const moved: boolean[] = []
    storage.onChange((moving) => moved.push(moving))
    const paused = storage.apply({ config, moving: true }).then(() => events.push('paused'))
    await expect(abortable).rejects.toSatisfy(isMovingError)
    expect(events).toEqual(['aborted'])
    release()
    await paused
    expect(await steady).toBe('ok')
    expect(events).toEqual(['aborted', 'steady done', 'paused'])
    expect(moved).toEqual([true])
  })

  it('等着能写的在换完以后接着做', async () => {
    const storage = gate(true)
    let resumed = false
    const waiting = storage.whenWritable().then(() => {
      resumed = true
    })
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(resumed).toBe(false)
    await storage.apply({ config, moving: false })
    await waiting
    expect(resumed).toBe(true)
  })

  it('报出在跑的写入：名字、能不能打断', async () => {
    const storage = gate()
    let release = () => {}
    const steady = storage.write(
      () =>
        new Promise<void>((resolve) => {
          release = resolve
        }),
    )
    const upload = storage.write(
      (_root, signal) => new Promise<void>((_r, reject) => signal.addEventListener('abort', reject)),
      {
        abortable: true,
        label: '上传',
      },
    )
    expect(storage.tasks).toEqual([
      { label: '写入素材', interruptible: false },
      { label: '上传', interruptible: true },
    ])
    const paused = storage.apply({ config, moving: true })
    await expect(upload).rejects.toSatisfy(isMovingError)
    release()
    await steady
    await paused
    expect(storage.tasks).toEqual([])
  })

  it('换目录时停读：开着的读收到中止，搬完换一个新的', async () => {
    const storage = gate()
    const before = storage.readSignal()
    await storage.apply({ config, moving: true })
    expect(before.aborted).toBe(true)
    await storage.apply({ config: { ...config, dir: '/big' }, moving: false })
    expect(storage.readSignal().aborted).toBe(false)
  })
})
