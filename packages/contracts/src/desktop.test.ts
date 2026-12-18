import { describe, expect, it } from 'vitest'
import {
  CLIENT_USER_AGENT_MARK,
  describeDataDirLock,
  directAddressKind,
  isClientUserAgent,
  isConsoleMessage,
  isDesktopMessage,
  parseDataDirLock,
} from './desktop.ts'

describe('数据目录的锁', () => {
  it('读出锁文件，缺的字段给默认值', () => {
    expect(parseDataDirLock(JSON.stringify({ pid: 42, port: 9010, kind: 'desktop' }))).toEqual({
      pid: 42,
      port: 9010,
      startedAt: 0,
      kind: 'desktop',
      command: '',
      cwd: '',
    })
  })

  it('pid 不对、不是 JSON 时当作没有锁', () => {
    expect(parseDataDirLock('{"pid": 0}')).toBeNull()
    expect(parseDataDirLock('{"pid": "1"}')).toBeNull()
    expect(parseDataDirLock('oops')).toBeNull()
  })

  it('写明谁占着、怎么办', () => {
    const text = describeDataDirLock(
      { pid: 7, port: 9010, startedAt: 0, kind: 'service', command: 'node server/main.ts', cwd: '/repo/console' },
      '/home/u/.dfs-console',
    )
    expect(text).toContain('正被另一个工作台服务使用（进程 7，端口 9010）')
    expect(text).toContain('启动命令：node server/main.ts')
    expect(text).toContain('启动目录：/repo/console')
    expect(text).toContain('DFS_CONSOLE_HOME')
  })
})

describe('桌面程序和工作台之间的消息', () => {
  it('只认定义过的消息', () => {
    expect(isDesktopMessage({ type: 'idle-query', id: 1 })).toBe(true)
    expect(isDesktopMessage({ type: 'pair' })).toBe(false)
    expect(isDesktopMessage({ type: 'quit' })).toBe(false)
    expect(isConsoleMessage({ type: 'busy', running: 1, waiting: 0 })).toBe(true)
    expect(isConsoleMessage(null)).toBe(false)
    expect(isDesktopMessage({ type: 'update', state: {} })).toBe(true)
    expect(isConsoleMessage({ type: 'update-install' })).toBe(true)
    expect(isConsoleMessage({ type: 'database', message: '库比程序新' })).toBe(false)
    expect(isConsoleMessage({ type: 'update' })).toBe(false)
  })
})

describe('内网直连认的地址', () => {
  it('本机、内网（RFC1918、链路本地）、tailnet', () => {
    expect(directAddressKind('127.0.0.1')).toBe('loopback')
    expect(directAddressKind('::1')).toBe('loopback')
    expect(directAddressKind('::ffff:127.0.0.1')).toBe('loopback')
    for (const ip of ['10.0.0.8', '172.16.0.1', '172.31.255.254', '192.168.1.5', '169.254.3.4', '::ffff:192.168.1.5']) {
      expect(directAddressKind(ip)).toBe('lan')
    }
    expect(directAddressKind('fe80::1%eth0')).toBe('lan')
    expect(directAddressKind('[fe80::abcd]')).toBe('lan')
    expect(directAddressKind('100.64.0.1')).toBe('tailnet')
    expect(directAddressKind('100.127.255.255')).toBe('tailnet')
    expect(directAddressKind('fd7a:115c:a1e0::1')).toBe('tailnet')
    expect(directAddressKind('fd7a:115c:a1e0:ab12:4843:cd96:6258:b240')).toBe('tailnet')
  })

  it('别的地址一律不认', () => {
    for (const ip of [
      '8.8.8.8',
      '172.32.0.1',
      '172.15.0.1',
      '100.63.255.255',
      '100.128.0.1',
      '192.169.0.1',
      '::ffff:8.8.8.8',
      '2001:db8::1',
      'fd7a:115c:a1e1::1',
      'fc00::1',
      '1.2.3',
      '999.1.1.1',
      'example.com',
      '',
      undefined,
    ]) {
      expect(directAddressKind(ip)).toBeNull()
    }
  })
})

describe('桌面客户端的 UA', () => {
  it('带标记的才算客户端', () => {
    expect(isClientUserAgent(`Mozilla/5.0 Electron/45.4.1 ${CLIENT_USER_AGENT_MARK}/0.1.0`)).toBe(true)
    expect(isClientUserAgent('Mozilla/5.0 Electron/45.4.1')).toBe(false)
    expect(isClientUserAgent(undefined)).toBe(false)
  })
})
