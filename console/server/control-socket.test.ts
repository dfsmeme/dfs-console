import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { CONTROL_SOCKET_DIR, CONTROL_SOCKET_FILE } from '@dfs/contracts/desktop'
import { afterEach, describe, expect, it } from 'vitest'
import { ControlSocket, callControl, controlSocketPath } from './control-socket.ts'
import { tempDir } from './testing.ts'

const temps: ReturnType<typeof tempDir>[] = []
const sockets: ControlSocket[] = []

afterEach(() => {
  for (const socket of sockets.splice(0)) socket.close()
  for (const temp of temps.splice(0)) temp.remove()
})

function scratchDir() {
  const temp = tempDir()
  temps.push(temp)
  return temp.dir
}

describe('本机管理通道', () => {
  it('放在数据目录的 run/ 下，路径太长时换到 XDG_RUNTIME_DIR', () => {
    expect(controlSocketPath('/home/a/.dfs-console', {})).toBe(
      join('/home/a/.dfs-console', CONTROL_SOCKET_DIR, CONTROL_SOCKET_FILE),
    )
    const long = `/home/a/${'x'.repeat(120)}`
    const moved = controlSocketPath(long, { XDG_RUNTIME_DIR: '/run/user/1000' })
    expect(moved).toMatch(/^\/run\/user\/1000\/dfs-console-[0-9a-f]{16}\.sock$/)
    expect(controlSocketPath(long, { XDG_RUNTIME_DIR: '/run/user/1000' })).toBe(moved)
  })

  it('配对：每次问都发一个新码，通道只有本用户能读写', async () => {
    const dir = scratchDir()
    let issued = 0
    const socket = new ControlSocket({
      dataDir: dir,
      env: {},
      handlers: { pair: () => ({ text: `code-${++issued}` }) },
    })
    sockets.push(socket)
    await socket.start()
    expect(statSync(socket.path).mode & 0o777).toBe(0o600)
    expect(statSync(join(socket.path, '..')).mode & 0o777).toBe(0o700)
    expect(await callControl(socket.path, '/pair')).toEqual({ ok: true, value: { text: 'code-1' } })
    expect(await callControl(socket.path, '/pair')).toEqual({ ok: true, value: { text: 'code-2' } })
    expect(await callControl(socket.path, '/ping')).toEqual({ ok: true, value: { ok: true } })
    expect(await callControl(socket.path, '/nope')).toMatchObject({ ok: false, reason: 'failed' })
  })

  it('POST 带 JSON 调换版用的动作，动作出错回 failed', async () => {
    const dir = scratchDir()
    const socket = new ControlSocket({
      dataDir: dir,
      env: {},
      handlers: {
        pair: () => ({ text: 'x' }),
        actions: () => ({
          echo: async (body) => ({ got: body }),
          boom: () => {
            throw new Error('坏了')
          },
        }),
      },
    })
    sockets.push(socket)
    await socket.start()
    expect(await callControl(socket.path, '/echo', { body: { to: 'v2' } })).toEqual({
      ok: true,
      value: { got: { to: 'v2' } },
    })
    expect(await callControl(socket.path, '/boom', { body: {} })).toMatchObject({ ok: false, reason: 'failed' })
  })

  it('没人在听时回 absent，不报错', async () => {
    const dir = scratchDir()
    expect(await callControl(controlSocketPath(dir, {}), '/pair')).toMatchObject({ ok: false, reason: 'absent' })
  })

  it('上次没关干净留下的通道文件在启动时换掉，关闭时删掉', async () => {
    const dir = scratchDir()
    const first = new ControlSocket({ dataDir: dir, env: {}, handlers: { pair: () => ({ text: 'a' }) } })
    await first.start()
    const second = new ControlSocket({ dataDir: dir, env: {}, handlers: { pair: () => ({ text: 'b' }) } })
    sockets.push(second)
    await second.start()
    expect(await callControl(second.path, '/pair')).toEqual({ ok: true, value: { text: 'b' } })
    second.close()
    expect(await callControl(second.path, '/pair')).toMatchObject({ ok: false, reason: 'absent' })
  })

  it('Windows 上不开通道、不报错，也不建目录', async () => {
    const dir = scratchDir()
    const socket = new ControlSocket({
      dataDir: dir,
      env: {},
      platform: 'win32',
      handlers: { pair: () => ({ text: 'x' }) },
    })
    expect(await socket.start()).toBe(false)
    expect(existsSync(join(dir, CONTROL_SOCKET_DIR))).toBe(false)
    socket.close()
  })
})
