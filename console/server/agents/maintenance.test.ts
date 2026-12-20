import { mkdirSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { tempDir, writeText } from '../testing.ts'
import {
  compareVersions,
  installPaths,
  LatestVersions,
  latestUrl,
  parseLatest,
  resolveUpdatePlan,
  versionAdvisory,
} from './maintenance.ts'

const cleanups: (() => void)[] = []

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
})

function plan(provider: 'claude' | 'codex', real: string, resolved = real, pnpmVersion: string | null = null) {
  return resolveUpdatePlan({ provider, paths: { resolved, real }, env: { PATH: '/usr/bin' }, pnpmVersion })
}

describe('安装方式和更新命令', () => {
  it('官方安装脚本：claude update、codex update（CODEX_HOME 设成安装目录）', () => {
    const claude = plan('claude', '/home/u/.local/share/claude/versions/2.1.0', '/home/u/.local/bin/claude')
    expect(claude).toMatchObject({
      method: 'native',
      automatic: true,
      display: '/home/u/.local/bin/claude update',
      latest: { kind: 'claude-native' },
    })
    expect(claude.command).toMatchObject({ executable: '/home/u/.local/bin/claude', args: ['update'] })
    const codex = plan('codex', '/home/u/.codex/packages/standalone/releases/0.1/codex', '/home/u/.local/bin/codex')
    expect(codex).toMatchObject({
      method: 'native',
      display: '/home/u/.local/bin/codex update',
      latest: { kind: 'codex-native' },
    })
    expect(codex.command?.env).toMatchObject({ CODEX_HOME: '/home/u/.codex', PATH: '/usr/bin' })
  })

  it('npm 全局：带上安装前缀，问 npm 的最新版本', () => {
    const npm = plan('claude', '/opt/node/lib/node_modules/@anthropic-ai/claude-code/cli.js', '/opt/node/bin/claude')
    expect(npm).toMatchObject({
      method: 'npm',
      automatic: true,
      latest: { kind: 'npm', packageName: '@anthropic-ai/claude-code' },
    })
    expect(npm.command?.args).toEqual([
      'install',
      '-g',
      '--prefix',
      '/opt/node',
      '--allow-scripts=@anthropic-ai/claude-code',
      '@anthropic-ai/claude-code@latest',
    ])
    vi.stubEnv('DFS_CONSOLE_HOME', 'C:/张 三')
    try {
      expect(plan('codex', 'C:/张 三/tools/codex/codex.cmd').command?.args).toContain('C:/张 三/tools/codex')
      expect(plan('codex', 'C:/other/tools/codex/codex.cmd').method).toBe('unknown')
    } finally {
      vi.unstubAllEnvs()
    }
    expect(plan('codex', '/a/node_modules/x/lib/node_modules/@openai/codex/bin/codex.js').method).toBe('unknown')
  })

  it('bun、pnpm（10.4 起带 --allow-build）、yarn、volta、Homebrew', () => {
    expect(plan('codex', '/home/u/.bun/bin/codex').display).toBe('bun i -g @openai/codex@latest')
    expect(plan('codex', '/home/u/.local/share/pnpm/codex', undefined, '10.5.1').display).toBe(
      'pnpm add -g --allow-build=@openai/codex @openai/codex@latest',
    )
    expect(plan('codex', '/home/u/.local/share/pnpm/codex', undefined, '9.15.0').display).toBe(
      'pnpm add -g @openai/codex@latest',
    )
    expect(plan('codex', '/home/u/.config/yarn/global/node_modules/@openai/codex/bin/codex.js').display).toBe(
      'yarn global add @openai/codex@latest',
    )
    expect(plan('codex', '/home/u/.volta/bin/volta-shim', '/home/u/.volta/bin/codex').display).toBe(
      'volta install @openai/codex@latest',
    )
    const brew = plan('codex', '/opt/homebrew/Caskroom/codex/0.169.0/codex', '/opt/homebrew/bin/codex')
    expect(brew).toMatchObject({ method: 'homebrew', display: 'brew upgrade --cask codex' })
    expect(brew.command?.executable).toBe('/opt/homebrew/bin/brew')
  })

  it('mise 只给命令不执行，Nix 和认不出的都不执行', () => {
    expect(plan('claude', '/home/u/.local/share/mise/installs/claude/2.1.0/bin/claude')).toMatchObject({
      method: 'mise',
      automatic: false,
      command: null,
      display: 'mise upgrade claude',
    })
    expect(plan('claude', '/nix/store/abc-claude/bin/claude')).toMatchObject({
      method: 'nix',
      automatic: false,
      display: null,
    })
    expect(plan('claude', '/usr/local/bin/claude')).toMatchObject({
      method: 'unknown',
      automatic: false,
      display: null,
    })
    expect(
      plan('claude', '/home/u/.local/share/claude/node_modules/x/lib/node_modules/@anthropic-ai/claude-code/c'),
    ).toMatchObject({
      method: 'native',
    })
  })

  it('按符号链接指向的真实路径判断', () => {
    const dir = tempDir('dfs-install-')
    cleanups.push(dir.remove)
    const real = join(dir.dir, 'prefix', 'lib', 'node_modules', '@openai', 'codex', 'bin', 'codex.js')
    writeText(real, '#!/bin/sh\n')
    mkdirSync(join(dir.dir, 'prefix', 'bin'), { recursive: true })
    symlinkSync(real, join(dir.dir, 'prefix', 'bin', 'codex'))
    const paths = installPaths(join(dir.dir, 'prefix', 'bin', 'codex'))
    expect(paths.real).toBe(real)
    expect(resolveUpdatePlan({ provider: 'codex', paths, env: {} }).command?.args).toContain(join(dir.dir, 'prefix'))
  })
})

describe('最新版本', () => {
  it('官方渠道和 npm 的回复', () => {
    expect(parseLatest({ kind: 'claude-native', channel: 'latest' }, '2.1.330\n')).toBe('2.1.330')
    expect(parseLatest({ kind: 'claude-native', channel: 'latest' }, '<html>')).toBeNull()
    expect(parseLatest({ kind: 'codex-native' }, '{"tag_name":"rust-v0.170.0"}')).toBe('0.170.0')
    expect(parseLatest({ kind: 'npm', packageName: '@openai/codex', tag: 'latest' }, '{"version":"0.170.0"}')).toBe(
      '0.170.0',
    )
    expect(latestUrl({ kind: 'npm', packageName: '@openai/codex', tag: 'latest' })).toBe(
      'https://registry.npmjs.org/@openai%2Fcodex/latest',
    )
  })

  it('缓存一小时，fresh 时重新问；拿不到就是 null', async () => {
    let now = 0
    const asked: string[] = []
    const latest = new LatestVersions({
      fetch: async (url) => {
        asked.push(url)
        return asked.length === 3 ? null : '2.0.0'
      },
      now: () => now,
    })
    expect(await latest.get({ kind: 'claude-native', channel: 'latest' })).toBe('2.0.0')
    expect(await latest.get({ kind: 'claude-native', channel: 'latest' })).toBe('2.0.0')
    expect(asked).toHaveLength(1)
    now = 61 * 60 * 1000
    await latest.get({ kind: 'claude-native', channel: 'latest' })
    expect(asked).toHaveLength(2)
    expect(await latest.get({ kind: 'claude-native', channel: 'latest' }, { fresh: true })).toBeNull()
  })

  it('比当前的新才提示，写明能不能立即更新', () => {
    const native = plan('claude', '/home/u/.local/share/claude/versions/1.0.0', '/home/u/.local/bin/claude')
    expect(compareVersions('2.1.9', '2.1.10')).toBeLessThan(0)
    expect(versionAdvisory(native, '2.1.9', '2.1.10')).toMatchObject({
      status: 'behind',
      canUpdate: true,
      command: '/home/u/.local/bin/claude update',
      method: '官方安装脚本',
    })
    expect(versionAdvisory(native, '2.1.10', '2.1.10')).toMatchObject({ status: 'current', message: null })
    expect(versionAdvisory(native, '2.1.10', null).status).toBe('unknown')
    const unknown = plan('claude', '/usr/local/bin/claude')
    expect(versionAdvisory(unknown, '1.0.0', '2.0.0')).toMatchObject({
      status: 'behind',
      canUpdate: false,
      command: null,
      message: '有新版本 2.0.0，请用安装它的工具更新',
    })
  })
})

describe('Claude 的更新通道', () => {
  it('stable：官方安装脚本按 stable 查最新版本，命令不变', () => {
    const claude = resolveUpdatePlan({
      provider: 'claude',
      paths: { resolved: '/home/u/.local/bin/claude', real: '/home/u/.local/share/claude/versions/2.1.0' },
      env: {},
      channel: 'stable',
    })
    expect(claude.latest).toEqual({ kind: 'claude-native', channel: 'stable' })
    expect(claude.display).toBe('/home/u/.local/bin/claude update')
    expect(latestUrl(claude.latest)).toBe('https://downloads.claude.ai/claude-code-releases/stable')
  })

  it('stable：包管理器装 stable 这个标签，问 npm 的 stable', () => {
    const npm = resolveUpdatePlan({
      provider: 'claude',
      paths: { resolved: '/opt/node/bin/claude', real: '/opt/node/lib/node_modules/@anthropic-ai/claude-code/cli.js' },
      env: {},
      channel: 'stable',
    })
    expect(npm.command?.args.at(-1)).toBe('@anthropic-ai/claude-code@stable')
    expect(latestUrl(npm.latest)).toBe('https://registry.npmjs.org/@anthropic-ai%2Fclaude-code/stable')
  })

  it('Codex 不分通道', () => {
    const codex = resolveUpdatePlan({
      provider: 'codex',
      paths: { resolved: '/home/u/.bun/bin/codex', real: '/home/u/.bun/bin/codex' },
      env: {},
      channel: 'stable',
    })
    expect(codex.display).toBe('bun i -g @openai/codex@latest')
  })
})
