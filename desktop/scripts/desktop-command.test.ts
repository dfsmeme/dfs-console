import { execFileSync, spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installDesktopCommand, type PackedApp } from './desktop-command.ts'
import { PRODUCT_NAME } from './stage-plan.ts'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'dfs command '))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))
const stub = '#!/bin/sh\nprintf "%s\\0" "$ELECTRON_RUN_AS_NODE" "$DFS_CONSOLE_LOGIN" "$@"\n'
const run = (path: string, ...args: string[]) =>
  execFileSync(path, args, { env: { PATH: process.env.PATH }, encoding: 'utf8' })
    .split('\0')
    .slice(0, -1)
const unpacked = (appOutDir: string): PackedApp => ({
  appOutDir,
  packager: {
    getResourcesDir: () => {
      throw new Error('只有 mac 向打包器要资源目录')
    },
  },
})
const macApp = (appOutDir: string, app = 'dfs-console.app'): PackedApp => ({
  appOutDir,
  packager: { getResourcesDir: (out) => join(out, app, 'Contents', 'Resources') },
})
const tree = (root: string): string[] =>
  readdirSync(root, { recursive: true, encoding: 'utf8' })
    .map((path) => path.split('\\').join('/'))
    .sort()

describe('同一桌面安装的窗口和命令', () => {
  it.skipIf(process.platform !== 'linux').each(['personal', 'release'] as const)(
    'Linux %s 命令链接和 AppRun 分派到同版入口',
    (edition) => {
      const file = join(dir, 'dfs-console')
      writeFileSync(file, stub, { mode: 0o755 })
      installDesktopCommand(unpacked(dir), 'linux', edition)
      const link = join(dir, 'shortcut')
      const alternative = join(dir, '命令 链接')
      symlinkSync(file, alternative)
      symlinkSync(alternative, link)
      const dist = join(dir, 'resources/server/console', `dist-${edition}`)
      const service = join(dist, 'service.js')
      const data = '/样例/演示 资料/本机'
      for (const [entry, flags] of [
        [link, []],
        [file, []],
        [file, ['--no-sandbox']],
      ] as const) {
        for (const args of [
          [],
          ['--quit'],
          ['--other', 'status'],
          ['--', 'stop'],
          ['--no-sandbox', '--quit'],
          ['项目 目录'],
        ])
          expect(run(entry, ...flags, ...args)).toEqual(['', '', ...flags, ...args])
        for (const command of [
          'start',
          'stop',
          'restart',
          'open',
          'status',
          'pair',
          'install',
          'uninstall',
          'help',
          '-h',
          '--help',
        ]) {
          const args = [command, '--data', data, '--wait', '']
          expect(run(entry, ...flags, ...args)).toEqual(['1', '', service, 'desktop', ...args])
        }
        const login = [`--data=${data}`, '--port=31234']
        expect(run(entry, ...flags, '--dfs-login', ...login)).toEqual(['1', '1', service, 'desktop', 'start', ...login])
        expect(run(entry, ...flags, '--dfs-service')).toEqual(['1', '', join(dist, 'server.js')])
      }
      for (const flags of [['--no-sandbox', '--no-sandbox'], ['--no-sandbox=true'], ['--other', '--no-sandbox']])
        expect(run(file, ...flags, 'open')).toEqual(['', '', ...flags, 'open'])
    },
  )
  it.skipIf(process.platform === 'win32').each(['personal', 'release'] as const)(
    'mac %s 命令放进打包器给的应用（文件名和显示名不同），随应用移动，路径可有空格',
    (edition) => {
      const out = join(dir, 'out 目录', 'mac arm64')
      const root = join(out, 'dfs-console.app', 'Contents')
      mkdirSync(join(root, 'MacOS'), { recursive: true })
      mkdirSync(join(root, 'Resources'))
      writeFileSync(join(root, 'MacOS', 'dfs-console'), stub, { mode: 0o755 })
      installDesktopCommand(macApp(out), 'mac', edition)
      expect(existsSync(join(out, `${PRODUCT_NAME}.app`))).toBe(false)
      expect(readdirSync(out)).toEqual(['dfs-console.app'])
      const moved = join(dir, '应用 程序', 'dfs-console.app')
      mkdirSync(join(dir, '应用 程序'))
      execFileSync('mv', [join(out, 'dfs-console.app'), moved])
      const contents = join(moved, 'Contents')
      expect(run(join(contents, 'Resources/bin/dfs-console'), 'stop', '--wait', '项目 目录')).toEqual([
        '1',
        '',
        join(contents, `Resources/server/console/dist-${edition}/service.js`),
        'desktop',
        'stop',
        '--wait',
        '项目 目录',
      ])
    },
  )
  it.each([
    ['没有应用', (out: string) => mkdirSync(out, { recursive: true }), 'dfs-console.app'],
    [
      '应用里没有 Resources',
      (out: string) => mkdirSync(join(out, 'dfs-console.app', 'Contents', 'MacOS'), { recursive: true }),
      'dfs-console.app',
    ],
    [
      'Resources 是文件',
      (out: string) => {
        mkdirSync(join(out, 'dfs-console.app', 'Contents'), { recursive: true })
        writeFileSync(join(out, 'dfs-console.app', 'Contents', 'Resources'), '')
      },
      'dfs-console.app',
    ],
    [
      '打包器给的不是应用里的资源目录',
      (out: string) => mkdirSync(join(out, 'dfs-console', 'Contents', 'Resources'), { recursive: true }),
      'dfs-console',
    ],
  ])('mac 找不到打包好的应用资源目录（%s）时失败，不另建目录', (_, prepare, app) => {
    const out = join(dir, 'mac arm64')
    prepare(out)
    const before = tree(dir)
    expect(() => installDesktopCommand(macApp(out, app), 'mac', 'release')).toThrow(/mac 应用里没有资源目录/)
    expect(tree(dir)).toEqual(before)
  })
  describe.skipIf(process.platform === 'win32').each(['personal', 'release'] as const)(
    'mac %s 的退出参数',
    (edition) => {
      const quitStub = [
        '#!/bin/sh',
        `printf "%s\\0" "\${ELECTRON_RUN_AS_NODE-unset}" "\${DFS_CONSOLE_LOGIN-unset}" "$@"`,
        '[ -e "$(dirname "$0")/running" ] && printf "forwarded\\0"',
        `exit "\${STUB_EXIT:-0}"`,
        '',
      ].join('\n')
      let contents: string
      const call = (args: string[], env: Record<string, string> = {}) => {
        const result = spawnSync(join(contents, 'Resources/bin/dfs-console'), args, {
          env: { PATH: process.env.PATH, ...env },
          encoding: 'utf8',
        })
        return { status: result.status, out: result.stdout.split('\0').slice(0, -1), stderr: result.stderr }
      }
      const service = (...args: string[]) => [
        '1',
        'unset',
        join(contents, `Resources/server/console/dist-${edition}/service.js`),
        'desktop',
        ...args,
      ]
      beforeEach(() => {
        const out = join(dir, '应用 程序', 'mac arm64')
        contents = join(out, 'dfs-console.app', 'Contents')
        mkdirSync(join(contents, 'MacOS'), { recursive: true })
        mkdirSync(join(contents, 'Resources'))
        writeFileSync(join(contents, 'MacOS', 'dfs-console'), quitStub, { mode: 0o755 })
        installDesktopCommand(macApp(out), 'mac', edition)
      })
      it.each([
        ['外壳没在运行', false, 0],
        ['外壳在运行', true, 0],
        ['外壳返回错误', false, 3],
      ])('--quit 只交给本安装的外壳，不走服务入口（%s）', (_, running, code) => {
        if (running) writeFileSync(join(contents, 'MacOS', 'running'), '')
        const result = call(['--quit'], { ELECTRON_RUN_AS_NODE: '1', STUB_EXIT: String(code) })
        expect(result.status).toBe(code)
        expect(result.out).toEqual(['unset', 'unset', '--quit', ...(running ? ['forwarded'] : [])])
      })
      it.each([
        [['--quit', 'stop']],
        [['stop', '--quit']],
        [['status', '--data', '/样例/--quit']],
        [['--quit=1']],
        [['--QUIT']],
        [['']],
        [[]],
        [['help']],
        [['start', '--data', '/样例/演示 资料']],
      ])('其他参数照旧交给命令入口：%j', (args) => {
        const result = call(args)
        expect(result.status).toBe(0)
        expect(result.out).toEqual(service(...args))
      })
      it('找不到外壳时 --quit 和普通命令一样失败', () => {
        rmSync(join(contents, 'MacOS', 'dfs-console'))
        for (const args of [['--quit'], ['status']]) {
          const result = call(args)
          expect(result.status).not.toBe(0)
          expect(result.out).toEqual([])
        }
      })
    },
  )
  it('Windows 命令把单独的 --quit 交给外壳，其余照旧交给命令入口', () => {
    installDesktopCommand(unpacked(dir), 'windows', 'release')
    expect(readFileSync(join(dir, 'bin', 'dfs-console.cmd'), 'utf8')).toBe(
      [
        '@echo off',
        'setlocal',
        'if not "%~1"=="--quit" goto service',
        'if not "%~2"=="" goto service',
        'if not "%2%2"=="" goto service',
        'set "ELECTRON_RUN_AS_NODE="',
        '"%~dp0..\\dfs-console.exe" --quit',
        'exit /b %errorlevel%',
        ':service',
        'set "ELECTRON_RUN_AS_NODE=1"',
        '"%~dp0..\\dfs-console.exe" "%~dp0..\\resources\\server\\console\\dist-release\\service.js" desktop %*',
        'exit /b %errorlevel%',
        '',
      ].join('\r\n'),
    )
  })
  it.runIf(process.platform === 'win32')('Windows 命令只把恰好一个 --quit 交给外壳', () => {
    const app = join(dir, '安装 目录')
    mkdirSync(app)
    writeFileSync(join(app, 'dfs-console.exe'), readFileSync(process.execPath))
    installDesktopCommand(unpacked(app), 'windows', 'release')
    const dist = join(app, 'resources', 'server', 'console', 'dist-release')
    mkdirSync(dist, { recursive: true })
    writeFileSync(
      join(dist, 'service.js'),
      'process.stdout.write(JSON.stringify([process.env.ELECTRON_RUN_AS_NODE ?? null, ...process.argv.slice(2)]))\nprocess.exit(7)\n',
    )
    const call = (raw: string) => {
      const result = spawnSync('cmd.exe', ['/d', '/s', '/c', `""${join(app, 'bin', 'dfs-console.cmd')}" ${raw}"`], {
        encoding: 'utf8',
        windowsVerbatimArguments: true,
        env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ELECTRON_RUN_AS_NODE: '1' },
      })
      return { status: result.status, out: result.stdout, stderr: result.stderr }
    }
    for (const raw of ['--quit', '"--quit"']) {
      const result = call(raw)
      expect(result.status).toBe(9)
      expect(result.out).toBe('')
      expect(result.stderr).toContain('--quit')
    }
    for (const [raw, args] of [
      ['--quit ""', ['--quit', '']],
      ['--quit "" status', ['--quit', '', 'status']],
      ['--quit "a b"', ['--quit', 'a b']],
      ['status', ['status']],
      ['status "演示 资料"', ['status', '演示 资料']],
      ['"" --quit', ['', '--quit']],
    ] as const) {
      const result = call(raw)
      expect(result.status).toBe(7)
      expect(JSON.parse(result.out)).toEqual(['1', 'desktop', ...args])
    }
  })
  it('Windows 命令从安装目录找程序和同版本的命令入口', () => {
    installDesktopCommand(unpacked(dir), 'windows', 'personal')
    const script = readFileSync(join(dir, 'bin', 'dfs-console.cmd'), 'utf8')
    expect(script).toContain(
      '"%~dp0..\\dfs-console.exe" "%~dp0..\\resources\\server\\console\\dist-personal\\service.js" desktop %*',
    )
    expect(script).toContain('exit /b %errorlevel%')
  })
})
