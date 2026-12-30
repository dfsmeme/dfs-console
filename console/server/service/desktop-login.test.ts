import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { desktopExecutable } from '@dfs/contracts/local-console'
import { describe, expect, it } from 'vitest'
import { tempDir } from '../testing.ts'
import { desktopLoginItem } from './desktop-login.ts'
import { LoginItemError, RUN_KEY } from './login-item.ts'

describe('桌面包登录自启', () => {
  it('使用 AppImage 自身或安装目录里的命令', () => {
    expect(desktopExecutable({ APPIMAGE: '/a b.AppImage' }, '/mount/dfs-console-bin')).toBe('/a b.AppImage')
    expect(desktopExecutable({}, '/opt/dfs-console-bin')).toBe('/opt/dfs-console')
  })
  it.runIf(process.platform === 'linux')('桌面 status 按登录项显示模式，查询失败时不猜测', async () => {
    const tmp = tempDir()
    try {
      const data = join(tmp.dir, 'data')
      const env = { HOME: tmp.dir, XDG_CONFIG_HOME: tmp.dir, DFS_CONSOLE_HOME: data, DFS_CONSOLE_TAILSCALE: 'off' }
      const cli = fileURLToPath(new URL('./cli.ts', import.meta.url))
      const status = (language: string) =>
        spawnSync(process.execPath, [cli, 'desktop', 'status'], {
          env: { ...env, DFS_LANGUAGE: language },
          encoding: 'utf8',
        })
      const item = desktopLoginItem(data, 9010, env, 'linux', tmp.dir, process.execPath)
      const file = join(tmp.dir, 'autostart/dfs-console.desktop')
      const off = status('en')
      expect(off.status).toBe(0)
      expect(off.stdout).toContain('Mode: on-demand\nStart at login is off')
      expect(existsSync(file)).toBe(false)
      await item.set(true)
      const original = readFileSync(file, 'utf8')
      const on = status('zh')
      expect(on.status).toBe(0)
      expect(on.stdout).toContain('模式：常驻\n登录后自启已开启')
      expect(readFileSync(file, 'utf8')).toBe(original)
      await item.set(false)
      mkdirSync(file)
      const failed = status('en')
      expect(failed.status).toBe(1)
      expect(failed.stderr).toContain('EISDIR')
      expect(failed.stdout).not.toMatch(/Mode:|Start at login/)
      expect(existsSync(data)).toBe(false)
    } finally {
      tmp.remove()
    }
  })
  it.each(['linux', 'darwin'])('%s 登录只启动一次，不能改写无关文件', async (platform) => {
    const tmp = tempDir()
    try {
      const data = join(tmp.dir, '资料 & 100%')
      const entry = desktopLoginItem(data, 34567, {}, platform, tmp.dir, '/Applications/DFS Console')
      const file =
        platform === 'linux'
          ? join(tmp.dir, '.config/autostart/dfs-console.desktop')
          : join(tmp.dir, 'Library/LaunchAgents/com.dfs.console.desktop.plist')
      expect(await entry.enabled()).toBe(false)
      await entry.set(true)
      expect(await entry.enabled()).toBe(true)
      const text = readFileSync(file, 'utf8')
      expect(text).toContain('--port=34567')
      if (platform === 'linux') {
        expect(text).toContain('--dfs-login')
        expect(text).toContain('资料 & 100%%"')
      } else {
        expect(text).toContain('资料 &amp; 100%')
        expect(text).toContain('<key>KeepAlive</key><false/>')
      }
      const changed = desktopLoginItem(data, 38888, {}, platform, tmp.dir, '/Applications/DFS Console')
      expect(await changed.enabled()).toBe(true)
      await changed.syncPort()
      expect(readFileSync(file, 'utf8')).toContain('--port=38888')
      await entry.set(false)
      expect(await entry.enabled()).toBe(false)
      await changed.syncPort()
      expect(await entry.enabled()).toBe(false)
      writeFileSync(file, 'foreign')
      await changed.syncPort()
      await expect(entry.set(false)).rejects.toThrow(LoginItemError)
      await expect(entry.set(true)).rejects.toThrow(LoginItemError)
      expect(readFileSync(file, 'utf8')).toBe('foreign')
    } finally {
      tmp.remove()
    }
  })
  it('Mac 登录项走后台命令，不直接运行会占程序坞的主程序，旧登录项换写法时保留端口', async () => {
    const tmp = tempDir()
    try {
      const data = join(tmp.dir, 'data')
      const exe = '/Applications/dfs-console.app/Contents/MacOS/dfs-console'
      const entry = desktopLoginItem(data, 9010, {}, 'darwin', tmp.dir, exe)
      const file = join(tmp.dir, 'Library/LaunchAgents/com.dfs.console.desktop.plist')
      await entry.upgrade()
      expect(existsSync(file)).toBe(false)
      await entry.set(true)
      const text = readFileSync(file, 'utf8')
      const command = '/Applications/dfs-console.app/Contents/Resources/bin/dfs-console'
      expect(text).toContain(`<array>\n<string>${command}</string>\n<string>start</string>\n<string>--data=`)
      expect(text).toContain('<key>DFS_CONSOLE_LOGIN</key><string>1</string>')
      expect(text).not.toContain(exe)

      const old = (program: string) =>
        [
          '<?xml version="1.0" encoding="UTF-8"?>',
          '<plist version="1.0"><dict>',
          '<key>Label</key><string>com.dfs.console.desktop</string>',
          '<key>ProgramArguments</key><array>',
          `<string>${program}</string>`,
          '<string>--dfs-login</string>',
          `<string>--data=${data}</string>`,
          '<string>--port=9012</string>',
          '</array>',
          '<key>RunAtLoad</key><true/>',
          '<key>KeepAlive</key><false/>',
          '</dict></plist>',
          '',
        ].join('\n')
      writeFileSync(file, old(exe))
      expect(await entry.enabled()).toBe(true)
      await entry.upgrade()
      expect(readFileSync(file, 'utf8')).toBe(text.replace('--port=9010', '--port=9012'))
      const other = old('/Users/me/Applications/dfs-console.app/Contents/MacOS/dfs-console')
      writeFileSync(file, other)
      await entry.upgrade()
      expect(readFileSync(file, 'utf8')).toBe(other)
      writeFileSync(file, old(exe))
      await entry.set(false)
      expect(existsSync(file)).toBe(false)
    } finally {
      tmp.remove()
    }
  })
  it('Windows 只写当前用户的启动项，保留空格，停用不动别的项', async () => {
    const calls: string[][] = []
    let current = ''
    const make = (port: number) =>
      desktopLoginItem('D:\\资料 库', port, {}, 'win32', '', 'C:\\DFS Console\\dfs-console.exe', async (args) => {
        calls.push(args)
        if (args[0] === 'add') current = args[args.indexOf('/d') + 1] ?? ''
        if (args[0] === 'delete') current = ''
        return {
          ok: args[0] !== 'query' || !!current,
          missing: args[0] === 'query' && !current,
          out: current ? `DFS Console REG_SZ ${current}` : '',
        }
      })
    const item = make(34567)
    await item.set(true)
    expect(calls[1]?.slice(0, 4)).toEqual(['add', RUN_KEY, '/v', 'DFS Console'])
    expect(current).toBe('"C:\\DFS Console\\dfs-console.exe" "--dfs-login" "--data=D:\\资料 库" "--port=34567"')
    expect(await item.enabled()).toBe(true)
    const changed = make(38888)
    expect(await changed.enabled()).toBe(true)
    await changed.syncPort()
    expect(current).toContain('--port=38888')
    await item.set(false)
    expect(await item.enabled()).toBe(false)
    current = 'other program "C:\\DFS Console\\dfs-console.exe" "--dfs-login" "--data=D:\\资料 库" "--port=34567"'
    await expect(item.set(false)).rejects.toThrow(LoginItemError)
    await changed.syncPort()
    expect(current.startsWith('other program')).toBe(true)
    current = 'other program'
    await expect(item.enabled()).rejects.toThrow(LoginItemError)
    await expect(item.set(false)).rejects.toThrow(LoginItemError)
  })
  it('Windows 查不清登录项时不写入或报告自启关闭', async () => {
    const calls: string[] = []
    const item = desktopLoginItem('data', 34567, {}, 'win32', '', 'desktop', async ([verb]) => {
      calls.push(verb ?? '')
      return { ok: false, out: 'denied' }
    })
    await expect(item.enabled()).rejects.toThrow(LoginItemError)
    await expect(item.set(true)).rejects.toThrow(LoginItemError)
    await expect(item.syncPort()).rejects.toThrow(LoginItemError)
    expect(calls).toEqual(['query', 'query', 'query'])
  })
})
