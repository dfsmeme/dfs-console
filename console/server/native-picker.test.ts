import { chmodSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { isLoopbackHost, NativePicker, pickedPath, pickerCommand, pickerTool } from './native-picker.ts'
import { tempDir } from './testing.ts'

let scratch: ReturnType<typeof tempDir>

beforeEach(() => {
  scratch = tempDir()
})

afterEach(() => scratch.remove())

describe('系统的选目录框', () => {
  it('按系统挑工具：Windows 用 PowerShell，macOS 用 osascript，Linux 要有桌面会话和 zenity 或 kdialog', () => {
    expect(pickerTool('win32', { SystemRoot: 'C:\\Windows' })).toEqual({
      tool: 'powershell',
      path: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    })
    expect(pickerTool('darwin', {})).toEqual({ tool: 'osascript', path: '/usr/bin/osascript' })
    const find = (name: string) => (name === 'kdialog' ? '/usr/bin/kdialog' : null)
    expect(pickerTool('linux', {}, find)).toBeNull()
    expect(pickerTool('linux', { WAYLAND_DISPLAY: 'wayland-0' }, find)).toEqual({
      tool: 'kdialog',
      path: '/usr/bin/kdialog',
    })
    expect(pickerTool('linux', { DISPLAY: ':0' }, () => null)).toBeNull()
  })

  it('命令：起始目录和标题传进去，Windows 的经环境变量、脚本编码成 UTF-16', () => {
    const win = pickerCommand({ tool: 'powershell', path: 'powershell.exe' }, 'D:\\素材', '选择文件夹', {})
    expect(win.args.slice(0, 6)).toEqual([
      '-NoProfile',
      '-NonInteractive',
      '-STA',
      '-ExecutionPolicy',
      'Bypass',
      '-EncodedCommand',
    ])
    const script = Buffer.from(win.args[6] as string, 'base64').toString('utf16le')
    expect(script).toContain('0x20 | 0x40 | 0x800')
    expect(script).toContain('$env:DFS_PICK_START')
    expect(win.env).toMatchObject({ DFS_PICK_START: 'D:\\素材', DFS_PICK_TITLE: '选择文件夹' })
    const mac = pickerCommand({ tool: 'osascript', path: '/usr/bin/osascript' }, '/Users/a "b"', 'T', {})
    expect(mac.args[1]).toBe(
      'POSIX path of (choose folder with prompt "T" default location (POSIX file "/Users/a \\"b\\""))',
    )
    const zenity = pickerCommand({ tool: 'zenity', path: 'zenity' }, '/home/u', 'T', {})
    expect(zenity.args).toEqual(['--file-selection', '--directory', '--title=T', '--filename=/home/u/'])
  })

  it('读回的路径去掉换行，macOS 去掉结尾的 /', () => {
    expect(pickedPath('/home/u/x\n', 'linux')).toBe('/home/u/x')
    expect(pickedPath('/Users/u/x/\n', 'darwin')).toBe('/Users/u/x')
    expect(pickedPath('D:\\素材', 'win32')).toBe('D:\\素材')
    expect(pickedPath('', 'linux')).toBeNull()
  })

  it('只认本机地址打开的页面', () => {
    for (const host of ['localhost:9010', '127.0.0.1:4000', '[::1]:9010', 'LOCALHOST'])
      expect(isLoopbackHost(host)).toBe(true)
    for (const host of ['dfs.tail1234.ts.net', '192.168.1.5:9010', '127.0.0.2', undefined])
      expect(isLoopbackHost(host)).toBe(false)
  })

  it('选到回路径，取消回空，同时只开一个', async () => {
    const fake = join(scratch.dir, 'zenity')
    writeFileSync(
      fake,
      '#!/bin/sh\nsleep 0.2\nif [ "$PICK" = cancel ]; then exit 1; fi\nprintf "%s\\n" "/picked/目录"\n',
    )
    chmodSync(fake, 0o755)
    const picker = new NativePicker({ tool: 'zenity', path: fake }, { env: { PICK: 'ok' } })
    const first = picker.pick('/home', 'T')
    expect(await picker.pick('/home', 'T')).toMatchObject({ ok: false, busy: true })
    expect(await first).toEqual({ ok: true, path: '/picked/目录' })
    const cancel = new NativePicker({ tool: 'zenity', path: fake }, { env: { PICK: 'cancel' } })
    expect(await cancel.pick('/home', 'T')).toEqual({ ok: true, path: null })
  })

  it('超时算取消', async () => {
    const fake = join(scratch.dir, 'zenity')
    writeFileSync(fake, '#!/bin/sh\nexec sleep 10\n')
    chmodSync(fake, 0o755)
    const picker = new NativePicker({ tool: 'zenity', path: fake }, { env: {}, timeoutMs: 200 })
    expect(await picker.pick('/home', 'T')).toEqual({ ok: true, path: null })
  })
})
