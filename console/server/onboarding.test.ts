import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ProviderStatus } from '../shared/api.ts'
import { loadConfig } from './config.ts'
import { openDataDir } from './db.ts'
import { nodeTooOld, Onboarding, type OnboardingOptions, type ProbeCommand, versionOf } from './onboarding.ts'
import { tempDir } from './testing.ts'

const FOUND: Record<string, string> = {
  git: 'git version 2.47.3',
  node: 'v24.22.2',
  npm: '11.6.2',
  npx: '11.6.2',
  ffmpeg: 'ffmpeg version 7.1.1 Copyright (c) 2000-2025 the FFmpeg developers',
  tailscale: '1.90.6\n  tailscale commit: abc',
}

const temps: ReturnType<typeof tempDir>[] = []

afterEach(() => {
  for (const temp of temps.splice(0)) temp.remove()
})

function scratchDir() {
  const temp = tempDir()
  temps.push(temp)
  return temp.dir
}

function fakeProbe(missing: string[] = []): ProbeCommand {
  return async (command) => (missing.includes(command) ? null : (FOUND[command] ?? null))
}

function provider(name: string, installed: boolean, version: string | null = null) {
  return { id: name.toLowerCase(), name, installed, version, enabled: true } as ProviderStatus
}

function onboarding(
  probe: ProbeCommand,
  providers: ProviderStatus[] = [provider('Codex', true, '0.130.0')],
  extra: Partial<Pick<OnboardingOptions, 'browser' | 'platform' | 'tailscale' | 'tailscaleAllowed'>> = {},
) {
  const db = openDataDir(scratchDir())
  return new Onboarding({
    db,
    browser: () => '/usr/bin/google-chrome',
    probe,
    tailscaleAllowed: loadConfig({}).tailscaleAllowed,
    providers: async () => providers,
    projectsDir: () => ({ path: '/home/me/Documents/DFS Console', problem: null }),
    now: () => 42,
    ...extra,
  })
}

describe('上手检查', () => {
  it('全停用时不把旧安装记录当作就绪，允许暂不添加', async () => {
    const report = await onboarding(fakeProbe(), [{ ...provider('Codex', true), enabled: false }]).report()
    expect(report.items.find((item) => item.id === 'assistant')).toMatchObject({
      optional: true,
      ok: false,
      found: null,
      links: [],
    })
  })

  it('都装了时逐项写版本', async () => {
    const report = await onboarding(fakeProbe()).report()
    expect(report.items.map((item) => [item.id, item.ok, item.found])).toEqual([
      ['git', true, 'git 2.47.3'],
      ['node', true, 'Node.js 24.22.2'],
      ['npm', true, 'npm 11.6.2'],
      ['ffmpeg', true, 'ffmpeg 7.1.1'],
      ['browser', true, 'google-chrome'],
      ['assistant', true, 'Codex 0.130.0'],
      ['tailscale', true, 'Tailscale 1.90.6'],
    ])
    expect(report.projectsDir).toEqual({ path: '/home/me/Documents/DFS Console', problem: null })
    expect(report.checkedAt).toBe(42)
  })

  it('缺的写明做什么用、去哪装；Tailscale 是可选的', async () => {
    const report = await onboarding(
      fakeProbe(['git', 'node', 'npm', 'npx', 'ffmpeg', 'tailscale']),
      [provider('Claude', false), provider('Codex', false)],
      { browser: () => null },
    ).report()
    const byId = Object.fromEntries(report.items.map((item) => [item.id, item]))
    expect(Object.values(byId).every((item) => !item.ok)).toBe(true)
    expect(byId.git?.missing).toContain('未找到 git')
    expect(byId.git?.links[0]?.url).toBe('https://git-scm.com/downloads')
    expect(byId.npm?.missing).toContain('随 Node.js 一同安装')
    expect(byId.ffmpeg?.missing).toContain('sudo apt install ffmpeg')
    expect(byId.ffmpeg?.links[0]?.url).toBe('https://ffmpeg.org/download.html')
    expect(byId.browser?.missing).toContain('未找到 Chrome')
    expect(byId.browser?.links[0]?.url).toBe('https://www.google.com/chrome/')
    expect(byId.assistant?.links.map((link) => link.label)).toEqual(['Claude Code', 'Codex', 'Antigravity', 'Pi'])
    expect(byId.tailscale?.optional).toBe(true)
    expect(report.items.filter((item) => item.optional).map((item) => item.id)).toEqual(['tailscale'])
  })

  it('Windows 上缺的给 winget 的装法，四种助手都有指南', async () => {
    const report = await onboarding(
      fakeProbe(['git', 'node', 'npm', 'npx', 'ffmpeg', 'tailscale']),
      [provider('Claude', false)],
      { platform: 'win32' },
    ).report()
    const byId = Object.fromEntries(report.items.map((item) => [item.id, item]))
    expect(byId.git?.missing).toContain('winget install --id Git.Git -e')
    expect(byId.node?.missing).toContain('winget install OpenJS.NodeJS.LTS')
    expect(byId.ffmpeg?.missing).toContain('winget install Gyan.FFmpeg')
    expect(byId.tailscale?.missing).toContain('winget install tailscale.tailscale')
    expect(byId.assistant?.links.map((link) => link.label)).toEqual(['Claude Code', 'Codex', 'Antigravity', 'Pi'])
  })

  it('macOS 上 ffmpeg 给 brew 的装法；Windows 上 node 旧了给升级命令', async () => {
    const mac = await onboarding(fakeProbe(['ffmpeg']), undefined, { platform: 'darwin' }).report()
    expect(mac.items.find((item) => item.id === 'ffmpeg')?.missing).toContain('brew install ffmpeg')
    const old: ProbeCommand = async (command) => (command === 'node' ? 'v22.11.0' : (FOUND[command] ?? null))
    const win = await onboarding(old, undefined, { platform: 'win32' }).report()
    expect(win.items.find((item) => item.id === 'node')?.missing).toContain('winget upgrade OpenJS.NodeJS.LTS')
  })

  it('环境禁用 Tailscale 时，首次上手和重新检查都不找、不运行也不提示安装', async () => {
    const probe = vi.fn(fakeProbe())
    const tailscale = vi.fn(() => 'tailscale')
    const check = onboarding(probe, undefined, {
      tailscaleAllowed: loadConfig({ DFS_CONSOLE_TAILSCALE: 'off' }).tailscaleAllowed,
      tailscale,
    })
    for (const seen of [false, true]) {
      if (seen) check.markSeen()
      const report = await check.report()
      expect(report.seen).toBe(seen)
      expect(tailscale).not.toHaveBeenCalled()
      expect(probe.mock.calls.map(([command]) => command)).toEqual(['git', 'node', 'npm', 'npx', 'ffmpeg'])
      expect(report.items.map((item) => item.id)).toEqual(['git', 'node', 'npm', 'ffmpeg', 'browser', 'assistant'])
      probe.mockClear()
    }
  })

  it('Tailscale 用找到的那个程序查（Windows 上不在 PATH 时认默认安装位置）', async () => {
    const asked: string[] = []
    const probe: ProbeCommand = async (command) => {
      asked.push(command)
      return FOUND[command] ?? null
    }
    await onboarding(probe, undefined, { tailscale: () => 'C:\\Program Files\\Tailscale\\tailscale.exe' }).report()
    expect(asked).toContain('C:\\Program Files\\Tailscale\\tailscale.exe')
  })

  it('有 npm 没有 npx 时算 npm 缺', async () => {
    const report = await onboarding(fakeProbe(['npx'])).report()
    expect(report.items.find((item) => item.id === 'npm')?.ok).toBe(false)
    expect(report.tools).toMatchObject({ npm: 'ready', npx: 'missing' })
  })

  it('Node 太旧时算缺，写明要哪个版本', async () => {
    const old: ProbeCommand = async (command) => (command === 'node' ? 'v20.19.2' : (FOUND[command] ?? null))
    const node = (await onboarding(old).report()).items.find((item) => item.id === 'node')
    expect(node?.ok).toBe(false)
    expect(node?.found).toBe('Node.js 20.19.2')
    expect(node?.missing).toContain('22.19 以上')
    expect(nodeTooOld('22.19.0')).toBe(false)
    expect(nodeTooOld('22.12.1')).toBe(true)
    expect(nodeTooOld('24.1')).toBe(false)
  })

  it('检查前先重新读 PATH，变了就让助手重新探测', async () => {
    let path = '/usr/bin'
    const refreshes: boolean[] = []
    const probe: ProbeCommand = async (command) =>
      command === 'node' && !path.includes('nvm') ? null : (FOUND[command] ?? null)
    const check = new Onboarding({
      db: openDataDir(scratchDir()),
      browser: () => '/usr/bin/google-chrome',
      probe,
      tailscaleAllowed: true,
      providers: async (refresh) => {
        refreshes.push(refresh)
        return [provider('Codex', true, '0.130.0')]
      },
      refreshPath: async () => {
        if (path.includes('nvm')) return false
        path = `/home/me/.nvm/bin:${path}`
        return true
      },
      projectsDir: () => ({ path: '/p', problem: null }),
    })
    expect((await check.report()).items.find((item) => item.id === 'node')?.ok).toBe(true)
    await check.report()
    expect(refreshes).toEqual([true, false])
  })

  it('已有助手也重新探测其他缺项，开着程序装的助手能查到', async () => {
    const refreshes: boolean[] = []
    let installed = false
    const check = new Onboarding({
      db: openDataDir(scratchDir()),
      browser: () => '/usr/bin/google-chrome',
      probe: fakeProbe(),
      tailscaleAllowed: true,
      providers: async (refresh) => {
        refreshes.push(refresh)
        return [provider('Pi', true, '1.0.0'), provider('Codex', refresh && installed, '0.177.1')]
      },
      projectsDir: () => ({ path: '/p', problem: null }),
    })
    expect((await check.report()).items.find((item) => item.id === 'assistant')?.found).toBe('Pi 1.0.0')
    installed = true
    expect((await check.report()).items.find((item) => item.id === 'assistant')?.found).toContain('Codex 0.177.1')
    expect(refreshes).toEqual([false, true, false, true])
  })

  it('看过一次就记下', async () => {
    const check = onboarding(fakeProbe())
    expect((await check.report()).seen).toBe(false)
    check.markSeen()
    check.markSeen()
    expect((await check.report()).seen).toBe(true)
  })

  it('从命令输出里取版本号', () => {
    expect(versionOf('git version 2.47.3')).toBe('2.47.3')
    expect(versionOf('v24.1')).toBe('24.1')
    expect(versionOf(null)).toBeNull()
    expect(versionOf('private path and output')).toBeNull()
  })
})
