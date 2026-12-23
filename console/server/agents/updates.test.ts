import { chmodSync, mkdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { ConsoleEvent, ProviderStatus } from '../../shared/api.ts'
import { tempDir, until, writeText } from '../testing.ts'
import { readVersion } from './env.ts'
import { LatestVersions } from './maintenance.ts'
import { ProviderRegistry } from './registry.ts'
import { buildSessionConfig, type SessionConfig } from './session-config.ts'
import type { AgentProvider } from './types.ts'
import { failureMessage, runUpdateCommand, splitOutputLines, toProgressLine } from './updates.ts'

const cleanups: (() => void)[] = []

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
})

function scratch() {
  const dir = tempDir('dfs-provider-update-')
  cleanups.push(dir.remove)
  return dir.dir
}

function script(path: string, body: string) {
  writeText(path, `#!/bin/sh\n${body}\n`)
  chmodSync(path, 0o755)
}

describe('更新命令的输出', () => {
  it('进度取最新的非空一行，去掉控制字符，回车覆盖的算一行', () => {
    const split = splitOutputLines('', 'Downloading 10%\rDownloading 55%\r\nDone\npartial')
    expect(split.lines).toEqual(['Downloading 10%', 'Downloading 55%', 'Done'])
    expect(split.partial).toBe('partial')
    expect(toProgressLine('\u001b[32m  Installed  \u001b[0m')).toBe('Installed')
    expect(toProgressLine('   ')).toBeNull()
  })

  it('失败原因：输出里最后一行含 error、fail 的，没有就最后一行', () => {
    expect(
      failureMessage({
        exitCode: 1,
        timedOut: false,
        stdout: '',
        stderr: 'Checking\nError: EACCES permission denied\nTry running claude doctor\n',
      }),
    ).toBe('更新命令退出码 1：Error: EACCES permission denied')
    expect(failureMessage({ exitCode: 2, timedOut: false, stdout: 'last words\n', stderr: '' })).toBe(
      '更新命令退出码 2：last words',
    )
  })

  it('跑命令：进度、退出码、环境；超时整组停掉', async () => {
    const dir = scratch()
    script(join(dir, 'ok'), 'echo "step one"\nsleep 0.2\necho "$GREETING"\nexit 0')
    const lines: string[] = []
    const ok = await runUpdateCommand(
      { executable: join(dir, 'ok'), args: [], env: { PATH: process.env.PATH, GREETING: 'hello from env' } },
      { onProgress: (line) => lines.push(line) },
    )
    expect(ok).toMatchObject({ exitCode: 0, timedOut: false })
    expect(ok.stdout).toContain('hello from env')
    expect(lines.at(-1)).toBe('hello from env')

    script(join(dir, 'slow'), `sleep 30 &\necho $! > "${join(dir, 'child.pid')}"\nwait`)
    const slow = await runUpdateCommand(
      { executable: join(dir, 'slow'), args: [], env: { PATH: process.env.PATH } },
      { timeoutMs: 300 },
    )
    expect(slow.timedOut).toBe(true)
    expect(failureMessage(slow)).toContain('已停止')
    const child = Number(readFileSync(join(dir, 'child.pid'), 'utf8'))
    await until(() => {
      try {
        process.kill(child, 0)
        return false
      } catch {
        return true
      }
    }, 5000)
  })
})

class ScriptProvider implements AgentProvider {
  readonly id = 'claude' as const
  readonly #executable: string
  readonly #env: Record<string, string | undefined>
  generation = 0
  #cached: ProviderStatus | null = null

  constructor(executable: string, env: Record<string, string | undefined>) {
    this.#executable = executable
    this.#env = env
  }

  config(): SessionConfig {
    return buildSessionConfig({
      provider: 'claude',
      command: this.#executable,
      configDir: null,
      launchArgs: [],
      variables: [],
      base: this.#env,
      generation: this.generation,
    })
  }

  invalidate() {
    this.#cached = null
  }

  async status(options: { refresh?: boolean } = {}): Promise<ProviderStatus> {
    if (this.#cached && !options.refresh) return this.#cached
    const config = this.config()
    const version = config.executable ? await readVersion(config.executable, config.env) : null
    this.#cached = {
      id: 'claude',
      name: 'Claude',
      enabled: true,
      installed: Boolean(config.executable),
      executable: config.executable,
      version,
      loggedIn: true,
      account: null,
      models: [],
      defaultModel: null,
      problem: null,
      checkedAt: Date.now(),
      advisory: null,
      update: null,
    }
    return this.#cached
  }

  newSessionId() {
    return null
  }

  open(): never {
    throw new Error('不开会话')
  }

  async shutdown() {}
}

function fakeNativeClaude(dir: string) {
  const state = join(dir, 'state')
  mkdirSync(state)
  writeFileSync(join(state, 'version'), '1.0.0')
  const real = join(dir, 'home', '.local', 'share', 'claude', 'versions', '1.0.0')
  script(
    real,
    [
      `state="${state}"`,
      'case "$1" in',
      '  --version) echo "$(cat "$state/version") (Claude Code)" ;;',
      '  update)',
      '    echo "update" >> "$state/calls"',
      '    if [ -f "$state/fail" ]; then echo "Checking for updates"; echo "Error: EACCES permission denied" >&2; echo "Try running claude doctor" >&2; exit 1; fi',
      '    if [ -f "$state/same" ]; then echo "Already latest"; exit 0; fi',
      '    echo "Checking for updates"; sleep 0.3; printf "Downloading 50%%\\r"; sleep 1.2; echo "Downloading 100%"',
      '    echo "2.0.0" > "$state/version"; echo "Successfully updated to 2.0.0" ;;',
      'esac',
    ].join('\n'),
  )
  const link = join(dir, 'home', '.local', 'bin', 'claude')
  mkdirSync(join(dir, 'home', '.local', 'bin'), { recursive: true })
  symlinkSync(real, link)
  return { state, link }
}

function registryFor(provider: ScriptProvider, latest = '2.0.0') {
  const events: ConsoleEvent[] = []
  const bumps: string[] = []
  const asked: string[] = []
  const registry = new ProviderRegistry({
    providers: [provider],
    publish: (event) => events.push(event),
    bump: (id) => {
      bumps.push(id)
      provider.generation++
    },
    latest: new LatestVersions({
      fetch: async (url) => {
        asked.push(url)
        return url.startsWith('https://registry.npmjs.org/') ? JSON.stringify({ version: latest }) : latest
      },
    }),
  })
  return { registry, events, bumps, asked }
}

describe('立即更新（假的 claude，不碰本机装的）', () => {
  it('官方安装脚本装的：执行 claude update，推进度，装好后版本变了算成功，会话配置要重开', async () => {
    const dir = scratch()
    const fake = fakeNativeClaude(dir)
    const provider = new ScriptProvider(fake.link, { PATH: process.env.PATH })
    const { registry, events, bumps, asked } = registryFor(provider)
    const [before] = await registry.list()
    expect(asked).toEqual(['https://downloads.claude.ai/claude-code-releases/latest'])
    expect(before.advisory).toMatchObject({
      status: 'behind',
      latestVersion: '2.0.0',
      canUpdate: true,
      method: '官方安装脚本',
      command: `${fake.link} update`,
    })
    const fingerprint = provider.config().fingerprint
    expect(await registry.update('claude')).toEqual({ ok: true })
    expect(await registry.update('claude')).toEqual({ ok: false, error: 'Claude 正在更新' })
    const progress = () =>
      events.flatMap((event) => (event.type === 'providers' ? [event.providers[0].update?.message ?? ''] : []))
    await until(() => progress().some((message) => message.includes('Downloading')))
    const done = await until(() => {
      const last = events.at(-1)
      const update = last?.type === 'providers' ? last.providers[0].update : null
      return update && update.status !== 'running' ? last : false
    }, 15_000)
    expect(done.type === 'providers' && done.providers[0]).toMatchObject({
      version: '2.0.0',
      advisory: { status: 'current' },
      update: { status: 'succeeded', message: '已更新到 2.0.0，下一轮起使用新版本' },
    })
    expect(readFileSync(join(fake.state, 'calls'), 'utf8')).toBe('update\n')
    expect(bumps).toEqual(['claude'])
    expect(provider.config().fingerprint).not.toBe(fingerprint)
  })

  it('失败：写明退出码和原因，附上输出', async () => {
    const dir = scratch()
    const fake = fakeNativeClaude(dir)
    writeFileSync(join(fake.state, 'fail'), '')
    const provider = new ScriptProvider(fake.link, { PATH: process.env.PATH })
    const { registry, bumps } = registryFor(provider)
    expect(await registry.update('claude')).toEqual({ ok: true })
    await until(() => !registry.isUpdating('claude'), 15_000)
    const [status] = await registry.list()
    expect(status.update).toMatchObject({
      status: 'failed',
      message: '更新命令退出码 1：Error: EACCES permission denied',
      output: expect.stringContaining('Try running claude doctor'),
    })
    expect(status.version).toBe('1.0.0')
    expect(bumps).toEqual([])
    provider.invalidate()
    expect((await registry.list({ refresh: true }))[0].update?.status).toBe('failed')
    writeFileSync(join(fake.state, 'version'), '1.1.0')
    provider.invalidate()
    expect((await registry.list({ refresh: true }))[0].update).toBeNull()
  })

  it('命令跑完版本没变：unchanged', async () => {
    const dir = scratch()
    const fake = fakeNativeClaude(dir)
    writeFileSync(join(fake.state, 'same'), '')
    const provider = new ScriptProvider(fake.link, { PATH: process.env.PATH })
    const { registry } = registryFor(provider)
    await registry.update('claude')
    await until(() => !registry.isUpdating('claude'), 15_000)
    expect((await registry.list())[0].update).toMatchObject({
      status: 'unchanged',
      message: '命令已完成，但版本未变',
    })
  })

  it('失败后程序找不到了：不再带着旧的失败，装回来也不带', async () => {
    const dir = scratch()
    const fake = fakeNativeClaude(dir)
    writeFileSync(join(fake.state, 'fail'), '')
    const { registry } = registryFor(new ScriptProvider(fake.link, { PATH: process.env.PATH }))
    await registry.update('claude')
    await until(() => !registry.isUpdating('claude'), 15_000)
    renameSync(fake.link, `${fake.link}.gone`)
    expect((await registry.list({ refresh: true }))[0]).toMatchObject({ executable: null, update: null })
    renameSync(`${fake.link}.gone`, fake.link)
    expect((await registry.list({ refresh: true }))[0]).toMatchObject({ version: '1.0.0', update: null })
  })

  it('认不出的安装方式不执行，只说用安装它的工具更新', async () => {
    const dir = scratch()
    script(join(dir, 'claude'), 'echo "1.0.0 (Claude Code)"')
    const provider = new ScriptProvider(join(dir, 'claude'), { PATH: process.env.PATH })
    const { registry } = registryFor(provider)
    const [status] = await registry.list()
    expect(status.advisory).toMatchObject({ status: 'behind', canUpdate: false, command: null })
    expect(await registry.update('claude')).toEqual({
      ok: false,
      error: '无法识别 Claude 的安装方式，请用安装它的工具更新',
    })
  })

  it('停用的不检查，也不能更新', async () => {
    const dir = scratch()
    const fake = fakeNativeClaude(dir)
    const provider = new ScriptProvider(fake.link, { PATH: process.env.PATH })
    const registry = new ProviderRegistry({ providers: [provider], enabled: () => false })
    const [status] = await registry.list()
    expect(status).toMatchObject({ enabled: false, version: null, problem: expect.stringContaining('已停用') })
    expect((await registry.update('claude')).ok).toBe(false)
  })
})
