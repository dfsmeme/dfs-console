import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CONTROL_SOCKET_DIR, CONTROL_SOCKET_FILE } from '@dfs/contracts/desktop'
import { connectWindow } from '@dfs/contracts/local-control'
import { afterEach, describe, expect, it } from 'vitest'
import {
  CONTROL_TOKEN_FILE,
  ControlSocket,
  callControl,
  controlSocketPath,
  controlTarget,
  controlTokenFile,
} from './control-socket.ts'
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

  it('Windows：命名管道按数据目录定名（不分大小写），令牌放在 run/ 下', () => {
    const target = controlTarget('C:\\Users\\张三\\.dfs-console', {}, 'win32')
    expect(target.path).toMatch(/^\\\\\.\\pipe\\dfs-console-[0-9a-f]{16}$/)
    expect(controlTarget('c:\\users\\张三\\.DFS-CONSOLE', {}, 'win32').path).toBe(target.path)
    expect(target.tokenFile).toBe(join('C:\\Users\\张三\\.dfs-console', CONTROL_SOCKET_DIR, CONTROL_TOKEN_FILE))
    expect(controlTarget('/home/a/.dfs-console', {}, 'linux').tokenFile).toBeNull()
  })

  it('Windows：令牌不对、没带的不答，带对了才答；关了令牌文件也拿掉', async () => {
    const dir = scratchDir()
    let paired = 0
    let connected = 0
    const socket = new ControlSocket({
      dataDir: dir,
      env: {},
      platform: 'win32',
      path: join(dir, 'pipe.sock'),
      handlers: {
        pair: () => ({ text: `code-${++paired}` }),
        window: (stream) => {
          connected++
          stream.end()
        },
      },
    })
    sockets.push(socket)
    expect(await socket.start()).toBe(true)
    const tokenFile = controlTokenFile(dir)
    const token = readFileSync(tokenFile, 'utf8')
    expect(token).toMatch(/^[0-9a-f]{64}$/)
    expect(statSync(tokenFile).mode & 0o777).toBe(0o600)
    const target = { path: socket.path, tokenFile }
    expect(await callControl(socket.path, '/pair')).toMatchObject({ ok: false, reason: 'failed', message: 'forbidden' })
    const wrong = join(dir, 'wrong-token')
    writeFileSync(wrong, 'f'.repeat(64))
    expect(await callControl({ path: socket.path, tokenFile: wrong }, '/pair')).toMatchObject({ ok: false })
    await expect(
      connectWindow(
        { ...target, tokenFile: wrong },
        () => {},
        () => {},
      ),
    ).rejects.toThrow()
    await expect(
      connectWindow(
        { ...target, tokenFile: null },
        () => {},
        () => {},
      ),
    ).rejects.toThrow()
    expect(connected).toBe(0)
    const windowPort = await connectWindow(
      target,
      () => {},
      () => {},
    )
    expect(connected).toBe(1)
    windowPort.close()
    expect(await callControl({ path: socket.path, tokenFile: join(dir, 'none') }, '/pair')).toMatchObject({
      ok: false,
      reason: 'absent',
    })
    expect(paired).toBe(0)
    expect(await callControl(target, '/pair')).toEqual({ ok: true, value: { text: 'code-1' } })
    socket.close()
    expect(existsSync(tokenFile)).toBe(false)
    expect(await callControl(target, '/pair')).toMatchObject({ ok: false, reason: 'absent' })
  })
})
