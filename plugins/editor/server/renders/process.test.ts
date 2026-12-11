import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { isAlive, killTree, NODE_WRAPPER, renderLaunch, spawnRender, WRAPPER } from './process.ts'

const dirs: string[] = []

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function scratch() {
  const dir = mkdtempSync(path.join(tmpdir(), 'render-process-'))
  dirs.push(dir)
  return dir
}

async function waitFor(check: () => boolean) {
  const deadline = Date.now() + 10_000
  while (!check()) {
    if (Date.now() > deadline) throw new Error('timeout')
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

describe('出片进程外面那一层', () => {
  const base = { cwd: '/w', exitFile: '/w/exit/r1', logFile: '/w/r1.log', env: { PATH: '/usr/bin' } }

  it('Linux、mac 上照旧用 sh 包一层', () => {
    expect(renderLaunch({ ...base, command: ['npx', '--yes', 'hyperframes@1.0.0'], platform: 'linux' })).toEqual({
      file: 'sh',
      args: ['-c', WRAPPER, 'dfs-render', '/w/exit/r1', 'npx', '--yes', 'hyperframes@1.0.0'],
      env: base.env,
    })
  })

  it('Windows 上没有 sh：用用户装的 node 跑一小段脚本，不用安装目录里的程序（更新时会被安装包停掉）', () => {
    const launch = renderLaunch({
      ...base,
      command: ['npx', '--yes', 'hyperframes@1.0.0'],
      env: { Path: 'C:\\Program Files\\nodejs', ComSpec: 'C:\\Windows\\system32\\cmd.exe' },
      platform: 'win32',
      node: 'C:\\Program Files\\nodejs\\node.exe',
    })
    expect(launch.file).toBe('C:\\Program Files\\nodejs\\node.exe')
    expect(launch.env.ELECTRON_RUN_AS_NODE).toBeUndefined()
    expect(launch.args.slice(0, 3)).toEqual(['-e', NODE_WRAPPER, '/w/exit/r1'])
  })

  it('Windows 上找不到 node 时退回工作台自带的运行时，.cmd 的命令先转好', () => {
    const launch = renderLaunch({
      ...base,
      node: null,
      command: ['C:\\Program Files\\nodejs\\npx.cmd', '--yes', 'hyperframes@1.0.0', 'D:\\张三 的片\\out.mp4'],
      env: { Path: 'C:\\Program Files\\nodejs', ComSpec: 'C:\\Windows\\system32\\cmd.exe' },
      platform: 'win32',
    })
    expect(launch.file).toBe(process.execPath)
    expect(launch.env.ELECTRON_RUN_AS_NODE).toBe('1')
    expect(launch.args.slice(0, 5)).toEqual(['-e', NODE_WRAPPER, '/w/exit/r1', '1', 'C:\\Windows\\system32\\cmd.exe'])
    expect(launch.args.slice(5, 8)).toEqual(['/d', '/s', '/c'])
    expect(launch.args[8]).toContain('C:\\Program^ Files\\nodejs\\npx.cmd')
    expect(launch.args[8]).toContain('^"D:\\张三^ 的片\\out.mp4^"')
  })

  it('Windows 的那段脚本真的能跑：等命令结束，把退出码写进退出码文件，自己也退出', async () => {
    const dir = scratch()
    const exitFile = path.join(dir, 'exit')
    const logFile = path.join(dir, 'log')
    const started = await spawnRender({
      cwd: dir,
      command: ['/bin/sh', '-c', 'echo 出片中 && exit 3'],
      exitFile,
      logFile,
      env: { ...process.env },
      platform: 'win32',
    })
    await waitFor(() => existsSync(exitFile))
    expect(readFileSync(exitFile, 'utf8')).toBe('3\n')
    expect(readFileSync(logFile, 'utf8')).toContain('出片中')
    await waitFor(() => !isAlive(started.pid, null))
  })

  it('Windows 的那段脚本起不来命令时写 127', async () => {
    const dir = scratch()
    const exitFile = path.join(dir, 'exit')
    await spawnRender({
      cwd: dir,
      command: [path.join(dir, 'no-such-command')],
      exitFile,
      logFile: path.join(dir, 'log'),
      env: { ...process.env },
      platform: 'win32',
    })
    await waitFor(() => existsSync(exitFile))
    expect(readFileSync(exitFile, 'utf8')).toBe('127\n')
  })

  it('Windows 上停出片用 taskkill 结束整棵进程树，等它真的没了', async () => {
    const dir = scratch()
    const started = await spawnRender({
      cwd: dir,
      command: ['/bin/sh', '-c', 'sleep 30'],
      exitFile: path.join(dir, 'exit'),
      logFile: path.join(dir, 'log'),
      env: { ...process.env },
    })
    const killed: number[] = []
    await killTree(started.pid, started.startTicks, 5000, undefined, {
      platform: 'win32',
      killWindowsTree: (pid) => {
        killed.push(pid)
        process.kill(-pid, 'SIGKILL')
        return true
      },
    })
    expect(killed).toEqual([started.pid])
    expect(isAlive(started.pid, started.startTicks)).toBe(false)
  })
})
