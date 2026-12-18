import { describe, expect, it } from 'vitest'
import { tempDir } from '../testing.ts'
import {
  LAUNCH_AGENT_LABEL,
  LoginItemError,
  launchAgentFile,
  launchAgentLoginItem,
  launchAgentPlist,
  RUN_KEY,
  RUN_VALUE,
  reg,
  runItemCommand,
  windowsLoginItem,
} from './login-item.ts'

describe('Windows 登录项（HKCU Run，不要管理员）', () => {
  it.each([
    [true, 'absent', true],
    [false, 'absent', false],
    [false, 'denied', false],
    [true, '', false],
    [true, 'unknown', false],
  ] as const)('读取 Run 失败后仅接受明确无项的二次核实 %s %j', async (ok, out, missing) => {
    const calls: string[] = []
    const result = await reg(['query', RUN_KEY, '/v', RUN_VALUE], async (file, args, env) => {
      calls.push(file)
      if (args[0] === 'query') return { ok: false, out: 'unknown' }
      expect(file.endsWith('powershell.exe')).toBe(true)
      expect(args.at(-1)).toContain('GetValueNames()')
      expect(env.DFS_RUN_VALUE).toBe(RUN_VALUE)
      return { ok, out }
    })
    expect(calls).toHaveLength(2)
    expect(result).toEqual({ ok: false, out: 'unknown', missing })
  })
  it('写的是不随版本变的启动器，带 --login；中文路径原样带引号', async () => {
    const prefix = 'C:\\Users\\张三\\AppData\\Local\\Programs\\dfs-console-server'
    expect(runItemCommand(prefix)).toBe(
      `"${prefix}\\launcher\\dfs-console.exe" "${prefix}\\launcher\\launch.cjs" --login`,
    )
    const calls: string[][] = []
    let exists = false
    const item = windowsLoginItem(prefix, async (args) => {
      calls.push(args)
      if (args[0] === 'add') exists = true
      if (args[0] === 'delete') exists = false
      return {
        ok: args[0] !== 'query' || exists,
        missing: args[0] === 'query' && !exists,
        out: exists
          ? `${RUN_KEY.replace('HKCU', 'HKEY_CURRENT_USER')}\r\n    ${RUN_VALUE}    REG_SZ    ${runItemCommand(prefix)}`
          : '',
      }
    })
    expect(await item.enabled()).toBe(false)
    await item.set(true)
    expect(calls[2]).toEqual(['add', RUN_KEY, '/v', RUN_VALUE, '/t', 'REG_SZ', '/d', runItemCommand(prefix), '/f'])
    expect(RUN_KEY.startsWith('HKCU\\')).toBe(true)
    expect(await item.enabled()).toBe(true)
    await item.set(false)
    expect(await item.enabled()).toBe(false)
  })

  it('拿掉时本来就没有不算错；写不进去时报原因', async () => {
    const item = windowsLoginItem('C:\\p', async (args) => ({
      ok: false,
      missing: args[0] === 'query',
      out: `拒绝访问 ${args[0]}`,
    }))
    await expect(item.set(false)).resolves.toBeUndefined()
    await expect(item.set(true)).rejects.toThrow(LoginItemError)
  })
  it('读取失败不得覆盖或移除登录项，删除失败后也不能以查询失败为准', async () => {
    let present = false
    const calls: string[] = []
    const item = windowsLoginItem('C:\\a', async ([verb]) => {
      calls.push(verb ?? '')
      if (verb === 'query' && present) return { ok: true, out: `${RUN_VALUE} REG_SZ ${runItemCommand('C:\\a')}` }
      present = false
      return { ok: false, out: '' }
    })
    await expect(item.set(false)).rejects.toThrow(LoginItemError)
    await expect(item.set(true)).rejects.toThrow(LoginItemError)
    expect(calls).toEqual(['query', 'query'])
    present = true
    await expect(item.set(false)).rejects.toThrow(LoginItemError)
    expect(calls.slice(2)).toEqual(['query', 'delete', 'query'])
  })
})

describe('mac 登录项（LaunchAgent）', () => {
  it('登录时起看护进程，不由 launchd 反复拉（重起交给看护进程），路径里有空格和特殊字符也转义好', async () => {
    const prefix = '/Users/张三/Library/Application Support/dfs-console-server'
    const plist = launchAgentPlist(prefix)
    expect(plist).toContain(`<key>Label</key><string>${LAUNCH_AGENT_LABEL}</string>`)
    expect(plist).toContain(
      `<array><string>${prefix}/current/bin/dfs-console</string><string>supervise</string><string>--prefix</string><string>${prefix}</string></array>`,
    )
    expect(plist).toContain('<key>RunAtLoad</key><true/>')
    expect(plist).toContain('<key>KeepAlive</key><false/>')
    expect(launchAgentPlist('/a&b<c>')).toContain('/a&amp;b&lt;c&gt;/current')
    const temp = tempDir()
    try {
      const item = launchAgentLoginItem(prefix, temp.dir)
      expect(launchAgentFile(temp.dir)).toBe(`${temp.dir}/Library/LaunchAgents/${LAUNCH_AGENT_LABEL}.plist`)
      expect(await item.enabled()).toBe(false)
      await item.set(true)
      expect(await item.enabled()).toBe(true)
      await item.set(false)
      await item.set(false)
      expect(await item.enabled()).toBe(false)
    } finally {
      temp.remove()
    }
  })
})

it('托管服务不读写其他安装的注册表或 LaunchAgent', async () => {
  const temp = tempDir()
  const calls: string[] = []
  const win = windowsLoginItem('D:\\a', async ([verb]) => {
    calls.push(verb ?? '')
    return { ok: true, out: runItemCommand('D:\\b') }
  })
  const mac = launchAgentLoginItem('/another', temp.dir)
  const own = launchAgentLoginItem('/original', temp.dir)
  try {
    await own.set(true)
    for (const item of [win, mac]) {
      await expect(item.enabled()).rejects.toThrow(LoginItemError)
      await expect(item.set(true)).rejects.toThrow(LoginItemError)
      await expect(item.set(false)).rejects.toThrow(LoginItemError)
    }
    expect(calls).toEqual(['query', 'query', 'query'])
    expect(await own.enabled()).toBe(true)
  } finally {
    temp.remove()
  }
})
