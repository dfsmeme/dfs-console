import { describe, expect, it } from 'vitest'
import type { ProviderStatus } from '../shared/api.ts'
import { openDataDir } from './db.ts'
import { nodeTooOld, Onboarding, type ProbeCommand, versionOf } from './onboarding.ts'
import { tempDir } from './testing.ts'

const FOUND: Record<string, string> = {
  git: 'git version 2.47.3',
  node: 'v24.22.2',
  npm: '11.6.2',
  npx: '11.6.2',
  tailscale: '1.90.6\n  tailscale commit: abc',
}

function fakeProbe(missing: string[] = []): ProbeCommand {
  return async (command) => (missing.includes(command) ? null : (FOUND[command] ?? null))
}

function provider(name: string, installed: boolean, version: string | null = null) {
  return { name, installed, version } as ProviderStatus
}

function onboarding(probe: ProbeCommand, providers: ProviderStatus[] = [provider('Codex', true, '0.130.0')]) {
  const db = openDataDir(tempDir().dir)
  return new Onboarding({
    db,
    probe,
    providers: async () => providers,
    projectsDir: () => ({ path: '/home/me/Documents/DFS Console', problem: null }),
    now: () => 42,
  })
}

describe('上手检查', () => {
  it('都装了时逐项写版本', async () => {
    const report = await onboarding(fakeProbe()).report()
    expect(report.items.map((item) => [item.id, item.ok, item.found])).toEqual([
      ['git', true, 'git 2.47.3'],
      ['node', true, 'Node.js 24.22.2'],
      ['npm', true, 'npm 11.6.2'],
      ['assistant', true, 'Codex 0.130.0'],
      ['tailscale', true, 'Tailscale 1.90.6'],
    ])
    expect(report.projectsDir).toEqual({ path: '/home/me/Documents/DFS Console', problem: null })
    expect(report.checkedAt).toBe(42)
  })

  it('缺的写明做什么用、去哪装；Tailscale 是可选的', async () => {
    const report = await onboarding(fakeProbe(['git', 'node', 'npm', 'npx', 'tailscale']), [
      provider('Claude', false),
      provider('Codex', false),
    ]).report()
    const byId = Object.fromEntries(report.items.map((item) => [item.id, item]))
    expect(Object.values(byId).every((item) => !item.ok)).toBe(true)
    expect(byId.git?.missing).toContain('未找到 git')
    expect(byId.git?.links[0]?.url).toBe('https://git-scm.com/downloads')
    expect(byId.npm?.missing).toContain('随 Node.js 一同安装')
    expect(byId.assistant?.links.map((link) => link.label)).toEqual(['Claude Code', 'Codex', 'Antigravity', 'Pi'])
    expect(byId.tailscale?.optional).toBe(true)
    expect(report.items.filter((item) => item.optional).map((item) => item.id)).toEqual(['tailscale'])
  })

  it('有 npm 没有 npx 时算 npm 缺', async () => {
    const report = await onboarding(fakeProbe(['npx'])).report()
    expect(report.items.find((item) => item.id === 'npm')?.ok).toBe(false)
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
      db: openDataDir(tempDir().dir),
      probe,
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

  it('一个助手都没找到时重新探测，开着程序装的助手也查得到', async () => {
    const refreshes: boolean[] = []
    let installed = false
    const check = new Onboarding({
      db: openDataDir(tempDir().dir),
      probe: fakeProbe(),
      providers: async (refresh) => {
        refreshes.push(refresh)
        return [provider('Codex', refresh && installed, '0.177.1')]
      },
      projectsDir: () => ({ path: '/p', problem: null }),
    })
    expect((await check.report()).items.find((item) => item.id === 'assistant')?.ok).toBe(false)
    installed = true
    expect((await check.report()).items.find((item) => item.id === 'assistant')?.ok).toBe(true)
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
  })
})
