import { connectWindow, controlTarget } from '@dfs/contracts/local-control'
import { describe, expect, it } from 'vitest'
import { ControlSocket } from './control-socket.ts'
import { DesktopChannel, WindowPort } from './desktop.ts'
import { tempDir } from './testing.ts'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

describe('外壳接入运行中的工作台', () => {
  it('通过本机通道交换消息，退出窗口后仍然可以再接入', async () => {
    const temp = tempDir()
    const port = new WindowPort()
    const channel = new DesktopChannel(port)
    channel.answerIdleWith(async () => ['upload'])
    const control = new ControlSocket({
      dataDir: temp.dir,
      handlers: { pair: () => ({ text: 'test' }), window: (stream) => port.attach(stream) },
    })
    try {
      await control.start()
      for (let i = 0; i < 2; i++) {
        const message = deferred<unknown>()
        const ended = deferred<void>()
        const socket = await connectWindow(controlTarget(temp.dir), message.resolve, ended.resolve)
        socket.send({ type: 'idle-query', id: i })
        expect(await message.promise).toEqual({ type: 'idle', id: i, reasons: ['upload'] })
        socket.close()
        await ended.promise
      }
      expect(channel.update).toBeNull()
    } finally {
      port.close()
      control.close()
      temp.remove()
    }
  })
})
