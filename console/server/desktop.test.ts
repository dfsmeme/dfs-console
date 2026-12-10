import { EventEmitter } from 'node:events'
import { describe, expect, it } from 'vitest'
import { processPort } from './desktop.ts'

function fakeProcess(connected: boolean) {
  const proc = new EventEmitter() as EventEmitter & { connected: boolean; send?: (message: unknown) => boolean }
  proc.connected = connected
  proc.send = () => true
  return proc as unknown as NodeJS.Process
}

describe('和桌面程序的 IPC', () => {
  it('不是桌面程序拉起的（没有 IPC）时没有通道', () => {
    const proc = fakeProcess(false)
    proc.send = undefined
    expect(processPort(proc)).toBeNull()
  })

  it('桌面程序断开时通知一次', () => {
    const proc = fakeProcess(true)
    const port = processPort(proc)
    let calls = 0
    port?.onDisconnect(() => {
      calls += 1
    })
    expect(calls).toBe(0)
    ;(proc as unknown as EventEmitter).emit('disconnect')
    ;(proc as unknown as EventEmitter).emit('disconnect')
    expect(calls).toBe(1)
  })

  it('挂上时已经断了也通知', async () => {
    const port = processPort(fakeProcess(false))
    let calls = 0
    port?.onDisconnect(() => {
      calls += 1
    })
    await Promise.resolve()
    expect(calls).toBe(1)
  })
})
