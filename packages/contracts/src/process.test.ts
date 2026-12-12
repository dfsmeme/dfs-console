import { describe, expect, it } from 'vitest'
import {
  escapeCmdArgument,
  findExecutable,
  killChildTree,
  killProcessTree,
  pathOf,
  prepareCommand,
  spawnOptions,
  splitPath,
  taskkillPath,
  withPath,
} from './process.ts'

const winEnv = {
  Path: 'C:\\Windows\\system32;"C:\\Program Files\\nodejs";C:\\Users\\张三\\AppData\\Roaming\\npm',
  PATHEXT: '.COM;.EXE;.BAT;.CMD;.VBS',
  ComSpec: 'C:\\Windows\\system32\\cmd.exe',
  SystemRoot: 'C:\\Windows',
}

function files(...names: string[]) {
  const set = new Set(names.map((name) => name.toLowerCase()))
  return (file: string) => set.has(file.toLowerCase())
}

describe('PATH 的读写', () => {
  it('Windows 上不分大小写读 Path，写回时只留一个', () => {
    expect(pathOf(winEnv, 'win32')).toBe(winEnv.Path)
    expect(pathOf(winEnv, 'linux')).toBe('')
    const next = withPath({ ...winEnv, PATH: 'x' }, 'C:\\bin', 'win32')
    expect(Object.keys(next).filter((key) => key.toUpperCase() === 'PATH')).toEqual(['PATH'])
    expect(pathOf(next, 'win32')).toBe('C:\\bin')
    expect(withPath({ Path: 'a' }, 'b', 'win32')).toEqual({ Path: 'b' })
  })

  it('Windows 的分隔符是分号，去掉引号', () => {
    expect(splitPath(winEnv.Path, 'win32')).toEqual([
      'C:\\Windows\\system32',
      'C:\\Program Files\\nodejs',
      'C:\\Users\\张三\\AppData\\Roaming\\npm',
    ])
    expect(splitPath('/usr/bin::/bin', 'linux')).toEqual(['/usr/bin', '/bin'])
  })
})

describe('找命令', () => {
  it('Windows 上按 PATHEXT 补扩展名，不认没扩展名的 sh 脚本', () => {
    const isExecutable = files('C:\\Program Files\\nodejs\\npx', 'C:\\Program Files\\nodejs\\npx.cmd')
    expect(findExecutable('npx', { platform: 'win32', env: winEnv, isExecutable })).toBe(
      'C:\\Program Files\\nodejs\\npx.cmd',
    )
  })

  it('Windows 上 .exe 排在 .cmd 前面，带了扩展名的照原样找', () => {
    const isExecutable = files('C:\\Users\\张三\\AppData\\Roaming\\npm\\codex.cmd', 'C:\\Windows\\system32\\codex.exe')
    expect(findExecutable('codex', { platform: 'win32', env: winEnv, isExecutable })).toBe(
      'C:\\Windows\\system32\\codex.exe',
    )
    expect(findExecutable('codex.cmd', { platform: 'win32', env: winEnv, isExecutable })).toBe(
      'C:\\Users\\张三\\AppData\\Roaming\\npm\\codex.cmd',
    )
  })

  it('Windows 上带目录的命令（含正斜杠）直接补扩展名', () => {
    const isExecutable = files('D:\\工程 1\\node_modules\\.bin\\hyperframes.CMD')
    expect(
      findExecutable('D:\\工程 1\\node_modules\\.bin\\hyperframes', { platform: 'win32', env: winEnv, isExecutable }),
    ).toBe('D:\\工程 1\\node_modules\\.bin\\hyperframes.cmd')
    expect(
      findExecutable('D:/工程 1/node_modules/.bin/hyperframes', { platform: 'win32', env: winEnv, isExecutable }),
    ).toBeNull()
  })

  it('没有 PATHEXT 时用默认的四种', () => {
    const isExecutable = files('C:\\bin\\tool.bat')
    expect(findExecutable('tool', { platform: 'win32', env: { PATH: 'C:\\bin' }, isExecutable })).toBe(
      'C:\\bin\\tool.bat',
    )
  })

  it('Linux 上照旧按冒号分的 PATH 找，不补扩展名', () => {
    const isExecutable = files('/usr/local/bin/npx')
    expect(findExecutable('npx', { platform: 'linux', env: { PATH: '/usr/bin:/usr/local/bin' }, isExecutable })).toBe(
      '/usr/local/bin/npx',
    )
    expect(findExecutable('npx.cmd', { platform: 'linux', env: { PATH: '/usr/local/bin' }, isExecutable })).toBeNull()
  })
})

describe('起命令', () => {
  it('Linux 上原样起', () => {
    expect(prepareCommand('npx', ['--yes', 'a b'], { platform: 'linux' })).toEqual({
      file: 'npx',
      args: ['--yes', 'a b'],
      verbatim: false,
    })
  })

  it('Windows 上 .exe 直接起，用找到的完整路径', () => {
    const isExecutable = files('C:\\Windows\\system32\\git.exe')
    expect(prepareCommand('git', ['status'], { platform: 'win32', env: winEnv, isExecutable })).toEqual({
      file: 'C:\\Windows\\system32\\git.exe',
      args: ['status'],
      verbatim: false,
    })
  })

  it('Windows 上找不到的命令原样起，让调用的地方拿到 ENOENT', () => {
    expect(prepareCommand('ffmpeg', [], { platform: 'win32', env: winEnv, isExecutable: () => false })).toEqual({
      file: 'ffmpeg',
      args: [],
      verbatim: false,
    })
  })

  it('Windows 上 .cmd 经 cmd.exe 起，路径的空格和参数的特殊字符都转义', () => {
    const isExecutable = files('C:\\Program Files\\nodejs\\npx.cmd')
    const prepared = prepareCommand('npx', ['--yes', 'hyperframes@0.10.6', 'C:\\Users\\张三\\工程 & 片%PATH%'], {
      platform: 'win32',
      env: winEnv,
      isExecutable,
    })
    expect(prepared.file).toBe('C:\\Windows\\system32\\cmd.exe')
    expect(prepared.verbatim).toBe(true)
    expect(prepared.args.slice(0, 3)).toEqual(['/d', '/s', '/c'])
    expect(prepared.args[3]).toBe(
      '"C:\\Program^ Files\\nodejs\\npx.cmd ^"--yes^" ^"hyperframes@0.10.6^" ^"C:\\Users\\张三\\工程^ ^&^ 片^%PATH^%^""',
    )
  })

  it('node_modules/.bin 里的 .cmd 包装要转义两次', () => {
    const isExecutable = files('D:\\片\\node_modules\\.bin\\hyperframes.cmd')
    const prepared = prepareCommand('D:\\片\\node_modules\\.bin\\hyperframes', ['a&b'], {
      platform: 'win32',
      env: winEnv,
      isExecutable,
    })
    expect(prepared.args[3]).toBe('"D:\\片\\node_modules\\.bin\\hyperframes.cmd ^^^"a^^^&b^^^""')
  })

  it('参数里的引号和结尾的反斜杠按 Windows 的规矩转义', () => {
    expect(escapeCmdArgument('say "hi"', false)).toBe('^"say^ \\^"hi\\^"^"')
    expect(escapeCmdArgument('C:\\dir\\', false)).toBe('^"C:\\dir\\\\^"')
    expect(escapeCmdArgument('', false)).toBe('^"^"')
  })

  it('Windows 上一律藏起控制台窗口；要成组的进程在 Windows 上不 detached', () => {
    const plain = { file: 'x', args: [], verbatim: false }
    expect(spawnOptions({ group: true }, plain, 'win32')).toEqual({ windowsHide: true, detached: false })
    expect(spawnOptions({ group: true }, plain, 'linux')).toEqual({ windowsHide: true, detached: true })
    expect(spawnOptions({ detached: true }, { ...plain, verbatim: true }, 'win32')).toEqual({
      detached: true,
      windowsHide: true,
      windowsVerbatimArguments: true,
    })
  })
})

describe('结束进程树', () => {
  it('Linux 上给整个进程组发信号', () => {
    const sent: [number, string | number][] = []
    const kill = (pid: number, signal: NodeJS.Signals | 0) => {
      sent.push([pid, signal])
    }
    expect(killProcessTree(42, 'SIGTERM', { platform: 'linux', kill })).toBe(true)
    expect(sent).toEqual([[-42, 'SIGTERM']])
    expect(
      killProcessTree(42, 'SIGKILL', {
        platform: 'linux',
        kill: () => {
          throw new Error('ESRCH')
        },
      }),
    ).toBe(false)
  })

  it('Windows 上用系统目录里的 taskkill 连子进程一起强制结束', () => {
    const runs: [string, string[]][] = []
    const run = (file: string, args: string[]) => {
      runs.push([file, args])
      return 0
    }
    expect(killProcessTree(42, 'SIGTERM', { platform: 'win32', env: winEnv, run })).toBe(true)
    expect(runs).toEqual([['C:\\Windows\\System32\\taskkill.exe', ['/PID', '42', '/T', '/F']]])
    expect(killProcessTree(42, 'SIGKILL', { platform: 'win32', env: winEnv, run: () => 128 })).toBe(false)
    expect(taskkillPath({})).toBe('C:\\Windows\\System32\\taskkill.exe')
  })

  it('Windows 上 force 为 false 时 taskkill 不加 /F', () => {
    const runs: string[][] = []
    const run = (_file: string, args: string[]) => {
      runs.push(args)
      return 0
    }
    expect(killProcessTree(42, 'SIGTERM', { platform: 'win32', env: winEnv, run, force: false })).toBe(true)
    expect(runs).toEqual([['/PID', '42', '/T']])
  })

  it('Windows 上信号 0 只看进程在不在，不调 taskkill', () => {
    const run = () => {
      throw new Error('不该调')
    }
    expect(killProcessTree(42, 0, { platform: 'win32', run, kill: () => {} })).toBe(true)
  })

  it('Windows 上已经退出的子进程不再按进程号结束，免得进程号被别的程序重用', () => {
    let called = false
    const run = () => {
      called = true
      return 0
    }
    expect(killChildTree({ pid: 42, exitCode: 0, signalCode: null }, 'SIGTERM', { platform: 'win32', run })).toBe(false)
    expect(called).toBe(false)
    expect(killChildTree({ pid: 42, exitCode: null, signalCode: null }, 'SIGTERM', { platform: 'win32', run })).toBe(
      true,
    )
  })

  it('没有进程号时什么都不做', () => {
    expect(killProcessTree(undefined, 'SIGTERM', { platform: 'linux' })).toBe(false)
  })
})

describe('PowerShell', () => {
  it('用系统目录里的 powershell.exe，脚本按 UTF-16 编成 base64，不经命令行转义', async () => {
    const { powerShellArgs, windowsPowerShell } = await import('./process.ts')
    expect(windowsPowerShell({ SystemRoot: 'D:\\Win' })).toBe(
      'D:\\Win\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    )
    const args = powerShellArgs('Write-Output \'张三 & "x"\'')
    expect(args.slice(0, 5)).toEqual(['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand'])
    const script = Buffer.from(args[5] as string, 'base64').toString('utf16le')
    expect(script).toContain('[Console]::OutputEncoding=[Text.Encoding]::UTF8;Write-Output \'张三 & "x"\'')
  })
})
