import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { type AddressInfo, createServer } from 'node:net'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { tempDir } from '../testing.ts'
import {
  blocking,
  linuxProcessInfo,
  modeOf,
  parseBootTime,
  parsePortOwner,
  parseStartTicks,
  portAvailable,
  portFree,
  sameProcess,
} from './instance.ts'

const temps: ReturnType<typeof tempDir>[] = []

afterEach(() => {
  for (const temp of temps.splice(0)) temp.remove()
})

const BOOT = 1_765_000_000

function fakeProc(pid: number, options: { exe: string; args: string[]; ticks: number }) {
  const temp = tempDir()
  temps.push(temp)
  const dir = join(temp.dir, String(pid))
  mkdirSync(dir, { recursive: true })
  symlinkSync(options.exe, join(dir, 'exe'))
  writeFileSync(join(dir, 'cmdline'), `${options.args.join('\0')}\0`)
  const before = Array.from({ length: 18 }, (_, index) => String(index))
  writeFileSync(join(dir, 'stat'), `${pid} (node (x)) S ${before.join(' ')} ${options.ticks} 0 0\n`)
  writeFileSync(join(temp.dir, 'stat'), `cpu 1 2 3\nbtime ${BOOT}\nprocesses 9\n`)
  return temp.dir
}

describe('模式', () => {
  it('单元启用就是常驻，别的都是普通', () => {
    expect(modeOf('enabled\n')).toBe('resident')
    expect(modeOf('disabled')).toBe('on-demand')
    expect(modeOf('static')).toBe('on-demand')
    expect(modeOf('')).toBe('on-demand')
  })
})

describe('停之前看在跑的活', () => {
  it('和手动换版同一套：有人刚操作过、页面有没存的不拦，会话、上传、出片拦', () => {
    expect(blocking(['activity', 'unsaved', 'write'])).toEqual([])
    expect(blocking(['turn', 'upload', 'render', 'turn'])).toEqual(['turn', 'upload', 'render'])
    expect(blocking(['no-answer'])).toEqual(['no-answer'])
  })
})

describe('核对数据目录锁里的进程', () => {
  it('读 /proc：命令行用真实的程序路径加参数，启动时间按开机时间算', () => {
    const proc = fakeProc(42, {
      exe: '/v/1/node/bin/node',
      args: ['/cur/node/bin/node', '/cur/app/server.js'],
      ticks: 500,
    })
    expect(linuxProcessInfo(42, proc)).toEqual({
      command: '/v/1/node/bin/node /cur/app/server.js',
      startedAt: BOOT * 1000 + 5000,
    })
    expect(linuxProcessInfo(43, proc)).toBeNull()
  })

  it('进程名里有括号和空格也取对启动时间', () => {
    expect(parseStartTicks(`7 (a) b) S ${Array.from({ length: 18 }, () => '1').join(' ')} 1234 0`)).toBe(1234)
    expect(parseBootTime('cpu 1\nbtime 99\n')).toBe(99)
    expect(parseBootTime('cpu 1\n')).toBeNull()
  })

  it('命令行和启动时间都对得上才算同一个进程', () => {
    const started = BOOT * 1000 + 5000
    const holder = { command: '/v/node /cur/server.js', startedAt: started + 800 }
    expect(sameProcess(holder, { command: '/v/node /cur/server.js', startedAt: started })).toBe(true)
    expect(sameProcess(holder, { command: '/v/node /other.js', startedAt: started })).toBe(false)
    expect(sameProcess(holder, { command: '/v/node /cur/server.js', startedAt: started + 60_000 })).toBe(false)
    expect(sameProcess(holder, { command: '/v/node /cur/server.js', startedAt: started - 3_600_000 })).toBe(false)
    expect(sameProcess(holder, null)).toBe(false)
    expect(sameProcess({ command: '', startedAt: started }, { command: '', startedAt: started })).toBe(false)
  })
})

describe('端口', () => {
  it('被占着时查得出来', async () => {
    const server = createServer()
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    const { port } = server.address() as { port: number }
    expect(await portFree(port)).toBe(false)
    await new Promise<void>((done) => server.close(() => done()))
    expect(await portFree(port)).toBe(true)
  })

  it('只是一时被占就再等等；一直占着才算占用；工作台自己起来了不用等', async () => {
    const probe = createServer()
    await new Promise<void>((done) => probe.listen(0, '127.0.0.1', done))
    const { port } = probe.address() as AddressInfo
    expect(await portAvailable(port, () => false, 2, 1)).toBe(false)
    expect(await portAvailable(port, () => true, 1)).toBe(true)
    setTimeout(() => probe.close(), 20)
    expect(await portAvailable(port, () => false, 50, 10)).toBe(true)
  })

  it('从 ss 的输出里取占用的程序和进程号', () => {
    expect(parsePortOwner('LISTEN 0 511 127.0.0.1:9017 0.0.0.0:* users:(("python3",pid=1234,fd=3))')).toEqual({
      name: 'python3',
      pid: 1234,
    })
    expect(parsePortOwner('LISTEN 0 511 127.0.0.1:9017 0.0.0.0:*')).toBeNull()
  })
})
