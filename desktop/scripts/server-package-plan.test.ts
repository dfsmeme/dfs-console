import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  checkPlatformEdition,
  distOf,
  droppableLink,
  LAUNCH_MESSAGE_ENV,
  launchScript,
  missingServiceEntries,
  nodeDistName,
  packageArchiveName,
  parseShasums,
  SERVER_TARGETS,
  serverBuildId,
  serverPackageName,
  serverVersionInfo,
  stableMtime,
  windowsCommandScript,
  wrapperScript,
} from './server-package-plan.ts'

describe('服务包', () => {
  it.each(['personal', 'release'] as const)('%s 只认本版目录中齐全且非空的四个服务入口', (edition) => {
    const root = mkdtempSync(join(tmpdir(), 'dfs-service-entries-'))
    try {
      const dist = `console/${distOf(edition)}`
      const other = distOf(edition === 'personal' ? 'release' : 'personal')
      const monitor = `${dist}/resume-monitor.js`
      mkdirSync(join(root, dist), { recursive: true })
      mkdirSync(join(root, 'console', other))
      writeFileSync(join(root, 'console', other, 'resume-monitor.js'), 'other')
      expect(missingServiceEntries(root, edition)).toEqual([
        `${dist}/server.js`,
        `${dist}/service.js`,
        monitor,
        `${dist}/migration-listener.js`,
      ])
      for (const entry of ['server.js', 'service.js', 'migration-listener.js'])
        writeFileSync(join(root, dist, entry), entry)
      expect(missingServiceEntries(root, edition)).toEqual([monitor])
      mkdirSync(join(root, monitor))
      expect(missingServiceEntries(root, edition)).toEqual([monitor])
      rmSync(join(root, monitor), { recursive: true })
      writeFileSync(join(root, monitor), '')
      expect(missingServiceEntries(root, edition)).toEqual([monitor])
      writeFileSync(join(root, monitor), 'monitor')
      expect(missingServiceEntries(root, edition)).toEqual([])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
  it('构建标识按时间和提交，改过没提交的标 dirty', () => {
    const at = new Date('2026-12-16T01:02:03.456Z')
    expect(serverBuildId(at, 'abc123', false)).toBe('20261216T010203Z.abc123')
    expect(serverBuildId(at, 'abc123', true)).toBe('20261216T010203Z.abc123.dirty')
    expect(serverPackageName('0.5.0', 'b')).toBe('dfs-console-server-0.5.0+b')
  })

  it('从 Node 官方的 SHASUMS256.txt 找到对应压缩包的哈希', () => {
    const hash = 'a'.repeat(64)
    const sums = parseShasums(`${hash}  ${nodeDistName('v24.1.0')}.tar.xz\n${'b'.repeat(64)}  other.tar.gz\nnoise\n`)
    expect(sums.get('node-v24.1.0-linux-x64.tar.xz')).toBe(hash)
    expect(sums.size).toBe(2)
  })

  it.each(['personal', 'release'] as const)('%s 命令跟随链接，用包里的 Node 跑本版入口', (edition) => {
    const script = wrapperScript(edition)
    expect(script).toContain('readlink -f "$0"')
    expect(script).toContain(`"$root/node/bin/node" "$root/app/console/dist-${edition}/service.js" "$@"`)
  })

  it.each([
    ['linux', 'linux', 'linux', 'x64'],
    ['win32', 'windows', 'win', 'x64'],
    ['darwin', 'mac', 'darwin', 'arm64'],
  ] as const)('%s 的暂存平台、Node 发行包、更新包和版本信息一致', (platform, stage, node, arch) => {
    expect(SERVER_TARGETS[platform]).toEqual({ platform: stage, arch })
    expect(nodeDistName('v24.1.0', platform)).toBe(`node-v24.1.0-${node}-${arch}`)
    const name = 'dfs-console-server-0.6.0+b'
    expect(packageArchiveName(name, platform)).toBe(`${name}-${platform}-${arch}.tar.zst`)
    const base = { version: '0.6.0', build: 'b', commit: 'c', builtAt: new Date(0), node: 'v24.1.0' }
    const info = serverVersionInfo({ ...base, edition: 'release', platform })
    expect(info).toEqual({
      ...base,
      name: 'dfs-console-server',
      builtAt: base.builtAt.toISOString(),
      edition: 'release',
      platform,
      arch,
    })
    if (platform === 'linux') expect(serverVersionInfo(base)).toEqual({ ...info, edition: 'personal' })
  })

  it('Windows 和 macOS 只出发布版，平台名只认三个', () => {
    expect(() => checkPlatformEdition('darwin', 'personal')).toThrow('--edition release')
    expect(() => checkPlatformEdition('win32', 'personal')).toThrow('--edition release')
    expect(() => checkPlatformEdition('constructor', 'release')).toThrow()
    expect(() => checkPlatformEdition('mac', 'release')).toThrow('linux、win32 或 darwin')
    expect(() => checkPlatformEdition('darwin', 'release')).not.toThrow()
    expect(() => checkPlatformEdition('linux', 'personal')).not.toThrow()
  })
})

describe('Windows 服务包', () => {
  it('命令是只有 ASCII、CRLF 换行的批处理，读指向文件、转发参数和退出码', () => {
    const script = windowsCommandScript()
    expect([...script].every((char) => char.charCodeAt(0) < 0x80)).toBe(true)
    expect(script.endsWith('\r\n')).toBe(true)
    expect(script.replaceAll('\r\n', '')).not.toMatch(/[\r\n]/)
    const lines = script.split('\r\n')
    expect(lines[0]).toBe('@echo off')
    expect(script).toContain('set "ROOT=%~dp0.."')
    expect(script).toContain('set /p CUR=<"%ROOT%\\current"')
    expect(script).toContain(
      '"%ROOT%\\versions\\%CUR%\\node\\node.exe" "%ROOT%\\versions\\%CUR%\\app\\console\\dist-release\\service.js" %*\r\nexit /b %ERRORLEVEL%\r\n',
    )
    expect(script).toContain('if not defined CUR goto nopointer')
    expect(lines.slice(lines.indexOf(':nopointer'))).toContain('exit /b 1')
  })

  it('出错时用隐藏的 PowerShell 弹框，文字经环境变量传，不拼进脚本', () => {
    const script = launchScript()
    expect(script).toContain("spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script]")
    expect(script).toContain('windowsHide: true')
    expect(script).toContain(`$env:${LAUNCH_MESSAGE_ENV}`)
    expect(script).toContain(`${LAUNCH_MESSAGE_ENV}: message`)
    expect(script).not.toMatch(/'-Command', `/)
    expect(script).toContain('DFS Console 服务')
    expect(script).toContain('DFS Console Server')
  })

  it('固定的修改时间只跟着内容变', () => {
    const a = stableMtime(Buffer.from('a'))
    expect(stableMtime(Buffer.from('a')).getTime()).toBe(a.getTime())
    expect(stableMtime(Buffer.from('b')).getTime()).not.toBe(a.getTime())
    expect(a.getUTCFullYear()).toBeGreaterThanOrEqual(2001)
    expect(a.getUTCFullYear()).toBeLessThan(2022)
  })
})

describe('Windows 包里的符号链接', () => {
  it('只去掉 node_modules/.bin 和指向 packages/ 的 @dfs 工作区链接', () => {
    expect(droppableLink('node_modules/.bin/tsx', '../tsx/dist/cli.mjs')).toBe(true)
    expect(droppableLink('plugins/editor/node_modules/@dfs/ui', '../../../../packages/ui')).toBe(true)
    expect(droppableLink('packages/updater/node_modules/@dfs/contracts', '../../../contracts')).toBe(true)
    expect(droppableLink('console/node_modules/@dfs/updater', '../../../packages/updater')).toBe(true)
  })

  it('别的链接留着，让构建失败', () => {
    expect(droppableLink('node_modules/foo', '../bar')).toBe(false)
    expect(droppableLink('node_modules/.bin/sub/x', '../x')).toBe(false)
    expect(droppableLink('plugins/editor/node_modules/@dfs/ui', '/abs/packages/ui')).toBe(false)
    expect(droppableLink('plugins/editor/node_modules/@dfs/ui', '../../../../../outside')).toBe(false)
    expect(droppableLink('plugins/editor/node_modules/@dfs/ui', '../../../../plugins/other')).toBe(false)
    expect(droppableLink('plugins/editor/node_modules/@other/ui', '../../../../packages/ui')).toBe(false)
  })
})
