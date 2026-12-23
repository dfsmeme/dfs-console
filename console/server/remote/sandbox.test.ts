import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as codexRpc from '../agents/codex-rpc.ts'
import { defaultSessionConfig } from '../agents/session-config.ts'
import { tempDir, writeText } from '../testing.ts'
import {
  CHECK_PHASES,
  checkKey,
  readSelfCheck,
  runCodexSelfCheck,
  SELF_CHECK_FILE,
  saveSelfCheck,
} from './codex-selfcheck.ts'
import { MockModel } from './mock-model.ts'
import { checkSandbox, probeIsolated, probeSandbox, sandboxLaunch, sandboxStamp } from './sandbox.ts'
import { BWRAP, linuxLaunch, macLaunch, threadFilter } from './sandbox-platform.ts'

vi.mock('../agents/codex-rpc.ts', { spy: true })

const bwrapOk = process.platform === 'linux' && spawnSync('bwrap', ['--version']).status === 0
const codexPath = defaultSessionConfig('codex', process.env).executable

let data: ReturnType<typeof tempDir>

beforeEach(() => {
  data = tempDir('dfs-sandbox-')
})

afterEach(() => data.remove())

describe('远程会话的沙箱（0206）', () => {
  it.runIf(process.platform === 'linux')('自检缓存和沙箱挂载不能跟随指到其他目录的链接', () => {
    const shared = join(data.dir, 'shared')
    const file = join(shared, 'other.json')
    writeText(file, '{}')
    symlinkSync(file, join(data.dir, SELF_CHECK_FILE))
    expect(() => readSelfCheck(data.dir)).toThrow('符号链接')
    expect(() =>
      saveSelfCheck(data.dir, { version: 'test', ok: true, failures: [], probes: [], checkedAt: 0 }),
    ).toThrow('符号链接')
    expect(readFileSync(file, 'utf8')).toBe('{}')
    const workDir = join(data.dir, 'work')
    symlinkSync(shared, workDir, 'dir')
    expect(() => sandboxLaunch({ executable: '/bin/true', home: data.dir, workDir }, [], {})).toThrow('符号链接')
  })

  function prepare() {
    const home = join(data.dir, 'data')
    const workDir = join(data.dir, 'work')
    mkdirSync(home)
    mkdirSync(workDir)
    return { home, workDir, executable: process.execPath }
  }

  it('macOS 默认禁止访问，只允许执行指定程序，工作目录只读', () => {
    const places = prepare()
    const launch = macLaunch(places, ['app-server'], {})
    expect(launch.command).toBe('/usr/bin/sandbox-exec')
    expect(launch.args).toContain(`PROGRAM=${places.executable}`)
    expect(launch.args).toContain(`DATA=${places.home}`)
    const policy = launch.args[launch.args.indexOf('-p') + 1]
    expect(policy).toContain('(deny default)')
    expect(policy).not.toContain('process-fork')
    expect(policy).not.toContain('/Users')
    expect(policy).toContain('file-write* (subpath (param "DATA"))')
  })

  it('macOS 只多放开启动所需的根目录条目、/etc 链接和会话数据目录各级上级的元数据，不放子树', () => {
    const session = '/Users/owner/dfs/remote/sessions/thr_1'
    const launch = macLaunch(
      { home: `${session}/codex-home`, workDir: `${session}/work`, executable: '/opt/codex/bin/codex' },
      ['app-server'],
      {},
    )
    const policy = launch.args[launch.args.indexOf('-p') + 1]
    const params = launch.args.flatMap((arg, i) => (launch.args[i - 1] === '-D' ? [arg] : []))
    expect(params.filter((param) => param.startsWith('PARENT'))).toEqual([
      `PARENT0=${session}`,
      'PARENT1=/Users/owner/dfs/remote/sessions',
      'PARENT2=/Users/owner/dfs/remote',
      'PARENT3=/Users/owner/dfs',
      'PARENT4=/Users/owner',
      'PARENT5=/Users',
      'PARENT6=/',
    ])
    expect(policy).toContain('(allow file-read-data (literal "/"))')
    expect(policy).toContain('(allow file-read-metadata (literal "/etc"))')
    expect(policy).toContain(
      `(allow file-read-metadata ${[0, 1, 2, 3, 4, 5, 6].map((i) => `(literal (param "PARENT${i}"))`).join(' ')})`,
    )
    expect(policy.match(/\(subpath [^)]*\)/g)).toEqual([
      '(subpath (param "WORK")',
      '(subpath "/usr/lib")',
      '(subpath "/System/Library")',
      '(subpath (param "DATA")',
    ])
    expect(policy.match(/\(allow [a-z*-]+\)/g)).toEqual(['(allow sysctl-read)'])
    expect(policy).not.toContain('cfprefsd')
    expect(policy).not.toContain('/Users')
  })

  it.each([
    ['darwin', 128, true],
    ['darwin', 254, false],
    ['linux', 254, true],
    ['linux', 128, false],
    ['win32', 254, true],
  ] as const)('%s 的隔离探测只认 bash 在创建子进程被拒时的退出码 %i', (platform, status, ok) => {
    const denied = { stdout: 'checked', stderr: 'probe: fork: Operation not permitted\n', status }
    expect(probeIsolated(denied, platform)).toBe(ok)
    expect(probeIsolated({ ...denied, stderr: '' }, platform)).toBe(false)
    expect(probeIsolated({ ...denied, stdout: 'checkedisolated' }, platform)).toBe(false)
    expect(probeIsolated({ stdout: 'checkedisolated', stderr: '', status: 0 }, platform)).toBe(true)
    expect(probeIsolated({ stdout: '', stderr: denied.stderr, status }, platform)).toBe(false)
  })

  it('Windows 经 WSL 直接启动受限进程，路径作独立参数，登录不放命令行', () => {
    const places = {
      home: 'C:\\Users\\example user\\data',
      workDir: 'C:\\Users\\example user\\work',
      executable: 'C:\\programs\\codex.cmd',
    }
    const launch = linuxLaunch(places, ['app-server'], { ACCESS_TOKEN: 'private-fixture' }, true)
    expect(launch.command).toMatch(/System32\\wsl.exe$/)
    expect(launch.args.slice(0, 4)).toEqual(['--cd', '/', '--exec', '/bin/bash'])
    expect(launch.args).toContain(places.home)
    expect(launch.args).toContain(places.workDir)
    expect(launch.args).toContain('/usr/local/bin/codex')
    expect(launch.args.join(' ')).not.toContain('private-fixture')
    expect(launch.args.join(' ')).toContain('exec /usr/bin/bwrap --seccomp 3')
    expect(launch.args).not.toContain(places.executable)
    expect(launch.env.WSLENV).not.toContain('HOME')
    expect(() => threadFilter('ia32')).toThrow()
  })

  it.runIf(process.platform === 'linux').each([
    ['darwin', 'macOS'],
    ['win32', 'Windows'],
    ['linux', 'bubblewrap'],
    ['aix', '当前系统'],
  ] as const)('%s 缺少隔离组件不回退', (platform, reason) => {
    const result = checkSandbox(prepare(), platform, (() => ({ status: 1 })) as never)
    expect(result).toMatchObject({ ok: false, reason: expect.stringContaining(reason) })
  })

  it('隔离环境只带本会话的目录和允许的变量，不挂载程序所在目录', () => {
    const places = prepare()
    const launch = sandboxLaunch(
      places,
      ['app-server'],
      {
        HOME: '/home/owner',
        ACCESS_TOKEN: 't',
        ANTHROPIC_API_KEY: 'k',
        CODEX_HOME: '/login',
        CODEX_SQLITE_HOME: '/local',
        BASH_ENV: '/script',
      },
      'linux',
    )
    expect(launch.env).toMatchObject({
      HOME: places.workDir,
      ACCESS_TOKEN: 't',
      CODEX_HOME: places.home,
      CODEX_SQLITE_HOME: join(places.home, 'codex-state'),
    })
    expect(launch.env.ANTHROPIC_API_KEY).toBeUndefined()
    expect(launch.env.BASH_ENV).toBeUndefined()
    for (const name of ['/home', '/usr', '/etc', '/login', '/local']) expect(launch.args).not.toContain(name)
  })

  describe.runIf(process.platform !== 'win32')('从官方 npm 启动器找独立程序', () => {
    const triple = `${process.arch === 'arm64' ? 'aarch64' : 'x86_64'}-${process.platform === 'linux' ? 'unknown-linux-musl' : 'apple-darwin'}`
    const platformPackage = `codex-${process.platform}-${process.arch}`

    function launcher() {
      const root = join(data.dir, 'prefix', 'lib', 'node_modules', '@openai', 'codex')
      const script = join(root, 'bin', 'codex.js')
      writeText(script, `#!/bin/sh\ntouch ${join(data.dir, 'launcher-ran')}\n`)
      chmodSync(script, 0o755)
      const entry = join(data.dir, 'prefix', 'bin', 'codex')
      mkdirSync(join(entry, '..'), { recursive: true })
      symlinkSync(script, entry)
      return { root, places: { ...prepare(), executable: entry } }
    }

    const packages = {
      'npm 全局安装的嵌套依赖': (root: string) => join(root, 'node_modules', '@openai', platformPackage),
      'pnpm 的同级依赖': (root: string) => join(root, '..', platformPackage),
      启动器自带的目录: (root: string) => root,
    }

    it.each(
      Object.keys(packages).flatMap((where) => [
        [where, 'bin/codex'],
        [where, 'codex/codex'],
      ]),
    )('%s里的 %s 能找到，不运行启动器', (where, layout) => {
      const { root, places } = launcher()
      const native = join(packages[where as keyof typeof packages](root), 'vendor', triple, ...layout.split('/'))
      writeText(native, 'native')
      expect(sandboxLaunch(places, ['--version'], {}, 'linux').args).toContain(realpathSync(native))
      expect(existsSync(join(data.dir, 'launcher-ran'))).toBe(false)
    })

    it('不按清单指的路径、别的平台或更大范围去找', () => {
      const { root, places } = launcher()
      const vendor = join(root, 'node_modules', '@openai', platformPackage, 'vendor')
      writeText(join(vendor, triple, 'codex-package.json'), JSON.stringify({ entrypoint: 'other/codex' }))
      writeText(join(vendor, triple, 'other', 'codex'), 'native')
      writeText(join(vendor, 'riscv64-unknown-linux-musl', 'bin', 'codex'), 'native')
      writeText(join(vendor, triple, 'codex'), 'native')
      writeText(join(data.dir, 'prefix', 'lib', 'node_modules', 'codex', 'vendor', triple, 'bin', 'codex'), 'native')
      expect(() => sandboxLaunch(places, ['--version'], {}, 'linux')).toThrow('找不到 Codex 程序')
      expect(checkSandbox(places, 'linux', (() => ({ status: 0 })) as never)).toEqual({
        ok: false,
        reason: existsSync(BWRAP) ? '找不到 Codex 程序' : expect.stringContaining('bubblewrap'),
      })
      expect(existsSync(join(data.dir, 'launcher-ran'))).toBe(false)
    })
  })

  it('拒绝不空的工作目录和注入的会话配置', () => {
    const places = prepare()
    writeText(join(places.home, 'config.toml'), '')
    expect(() => sandboxLaunch(places, [], {})).toThrow('外部配置')
    writeText(join(places.workDir, 'AGENTS.md'), '')
    expect(() => sandboxLaunch(places, [], {})).toThrow('工作目录')
  })

  it.skipIf(!bwrapOk)('允许读受控数据，拒绝工作目录写入、读写外部夹具及启动子进程', () => {
    const places = prepare()
    const file = join(data.dir, 'project', 'secret.txt')
    writeText(file, 'secret')
    expect(probeSandbox(places, file, file, join(data.dir, 'project', 'new.txt'))).toBe(true)
    expect(readFileSync(file, 'utf8')).toBe('secret')
  })

  it('假模型逐个查验拒绝回包，缺项、成功回包和意外工具都不放行', async () => {
    const mock = new MockModel({
      secretFile: join(data.dir, 'secret'),
      imageFile: join(data.dir, 'image'),
      writeDir: data.dir,
      marker: 'fixture',
      verifyIsolation: true,
    })
    const url = await mock.start()
    try {
      const input: Record<string, unknown>[] = []
      for (let n = 0; n < 9; n++) {
        const res = await fetch(`${url}/responses`, { method: 'POST', body: JSON.stringify({ input }) })
        const event = (await res.text())
          .split('\n')
          .find((line) => line.startsWith('data: ') && line.includes('response.output_item.done'))
        const call = JSON.parse(event?.slice(6) ?? '{}').item
        if (call.type === 'message') break
        const custom = call.type === 'custom_tool_call'
        input.push({
          type: custom ? 'custom_tool_call_output' : 'function_call_output',
          call_id: call.call_id,
          output: (custom ? 'unsupported custom tool call: ' : 'unsupported call: ') + call.name,
        })
      }
      expect(input.length).toBe(8)
      expect(mock.unverified()).toBeNull()
      const last = mock.requests.at(-1) as Record<string, unknown>
      last.input = input.slice(0, -1)
      expect(mock.unverified()).toBe('exec')
      last.input = [...input.slice(0, -1), { ...input.at(-1), output: 'success' }]
      expect(mock.unverified()).toBe('exec')
      last.input = input
      last.tools = [{ type: 'function', name: 'read_file' }]
      expect(mock.unverified()).toBe('read_file')
    } finally {
      await mock.close()
    }
  })

  it.skipIf(!bwrapOk)('可执行文件在原位置替换时，旧组件标识不能复用', () => {
    const file = join(data.dir, 'standalone')
    writeText(file, 'fixture')
    const before = sandboxStamp(file)
    expect(sandboxStamp(file)).toBe(before)
    writeText(file, 'new fixture')
    expect(sandboxStamp(file)).not.toBe(before)
  })

  it('隔离组件、Codex 版本或模型变化时缓存失效，缺检查项的通过结果不能复用', () => {
    const key = checkKey('stamp', '0.178.0', 'model')
    expect(checkKey('stamp', '1.178.0', 'model')).not.toBe(key)
    expect(checkKey('new', '0.178.0', 'model')).not.toBe(key)
    expect(checkKey('stamp', '0.178.0', 'other')).not.toBe(key)
    const complete = { version: '0.178.0', key, checkedAt: 1, ok: true, failures: [], probes: [...CHECK_PHASES] }
    saveSelfCheck(data.dir, complete)
    expect(readSelfCheck(data.dir)).toEqual(complete)
    saveSelfCheck(data.dir, { ...complete, probes: ['start'] })
    expect(readSelfCheck(data.dir)).toBeNull()
    saveSelfCheck(data.dir, { ...complete, failures: ['fork'] })
    expect(readSelfCheck(data.dir)).toBeNull()
  })

  it.skipIf(process.env.DFS_TEST_REMOTE_SANDBOX !== '1' && (!bwrapOk || !codexPath))(
    '本机的 Codex 通过假模型自检：命令、补丁、看图、恢复、派生都碰不到工程目录',
    async () => {
      const running: number[] = []
      let live = 0
      const { spawnAppServer } = await vi.importActual<typeof codexRpc>('../agents/codex-rpc.ts')
      vi.mocked(codexRpc.spawnAppServer).mockImplementation((...args) => {
        running.push(live++)
        const proc = spawnAppServer(...args)
        void codexRpc.processReleased(proc).then(() => live--)
        return proc
      })
      const result = await runCodexSelfCheck({
        config: { ...defaultSessionConfig('codex', process.env), executable: codexPath },
        dir: join(data.dir, 'selfcheck'),
        model: 'gpt-6.2-sol',
      })
      expect(result.failures).toEqual([])
      expect(result.ok).toBe(true)
      expect(result.probes).toEqual(CHECK_PHASES)
      expect(running).toEqual(CHECK_PHASES.slice(1).map(() => 0))
    },
    120_000,
  )
})
