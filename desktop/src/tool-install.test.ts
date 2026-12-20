import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { neededTool } from '@dfs/contracts/desktop'
import { expect, it, vi } from 'vitest'
import { agySource, installRequest, installTool, supportedTarget, systemInstall } from './tool-install.ts'

it('主页面只收固定项目，已有、自定义、权限问题和禁用项都不代装', () => {
  const home = 'http://127.0.0.1:1/'
  expect(installRequest('codex', `${home}settings/providers`)).toBe('codex')
  for (const value of ['npm', 'codex --upgrade', { tool: 'pi', path: '/tmp' }])
    expect(installRequest(value, home)).toBeNull()
  expect(installRequest('git', `${home}plugins/assets`)).toBeNull()
  const checks = { node: 'old', codex: 'ready', pi: 'missing', antigravity: 'permission', claude: 'custom' } as const
  for (const id of ['codex', 'antigravity', 'claude', 'tailscale'] as const) expect(neededTool(checks, id)).toBeNull()
  expect(neededTool(checks, 'pi')).toBe('node')
  expect(neededTool({ ...checks, node: 'ready', npm: 'ready', npx: 'ready' }, 'pi')).toBe('pi')
  expect(neededTool({ node: 'ready', npm: 'ready', npx: 'missing' }, 'node')).toBe('node')
})

it('按平台选官方来源和系统交接，不升级已有程序', () => {
  expect(supportedTarget('win32', 'arm64')).toBe(false)
  expect(agySource('darwin', 'arm64', false)).toMatch(/darwin_arm64\.json$/)
  expect(agySource('win32', 'x64', false)).toMatch(/windows_amd64\.json$/)
  expect(systemInstall('tailscale', 'darwin').pkg).toBe(true)
  expect(systemInstall('git', 'darwin')).toMatchObject({ args: ['--install'], handoff: true })
  expect(systemInstall('ffmpeg', 'darwin', () => true).args).toEqual(['install', 'ffmpeg'])
  expect(systemInstall('git', 'linux', () => true).args).toContain('--no-upgrade')
  vi.stubEnv('LOCALAPPDATA', 'C:/用户')
  try {
    expect(systemInstall('ffmpeg', 'win32', () => true).args).toEqual(
      expect.arrayContaining(['Gyan.FFmpeg', '--no-upgrade']),
    )
  } finally {
    vi.unstubAllEnvs()
  }
})

it('拒绝重复或覆盖未知目录，校验失败保留原安装，系统交接后等复查', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dfs-tools-'))
  const open = vi.fn(async () => {})
  const manifest = {
    url: 'https://storage.googleapis.com/antigravity-public/antigravity-cli/test/agy',
    sha512: '0'.repeat(128),
  }
  const fetch = vi.fn(async (url: string) => (url.endsWith('.json') ? Response.json(manifest) : new Response('wrong')))
  const install = (id: 'antigravity' | 'node' | 'tailscale', accept = true) =>
    installTool(
      id,
      dir,
      async () => ({ antigravity: 'missing', tailscale: 'missing', node: 'ready', npm: 'ready', npx: 'missing' }),
      async () => null,
      async () => accept,
      open,
    )
  vi.stubGlobal('fetch', fetch)
  try {
    const first = install('antigravity')
    expect(await install('antigravity')).toBe('busy')
    expect(await first).toBe('failed')
    expect(readdirSync(join(dir, 'tools'))).toEqual([])
    expect(await install('antigravity', false)).toBe('cancelled')
    const node = join(dir, 'tools', 'node')
    mkdirSync(node)
    expect(await install('node')).toBe('occupied')
    expect(fetch).toHaveBeenCalledTimes(2)
    writeFileSync(join(node, '.dfs-node-v1'), '')
    expect(await install('node')).toBe('failed')
    expect(readdirSync(node)).toEqual(['.dfs-node-v1'])
    if (process.platform === 'linux') {
      expect(await install('tailscale')).toBe('manual')
      expect(open).toHaveBeenCalledWith('https://tailscale.com/download')
    }
  } finally {
    vi.unstubAllGlobals()
    rmSync(dir, { recursive: true, force: true })
  }
})
