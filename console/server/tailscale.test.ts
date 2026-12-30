import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  type CommandResult,
  classifyStderr,
  inspectTailscale,
  parseServeRoot,
  parseTailscaleStatus,
  SERVE_TIMEOUT_MS,
  STATUS_TIMEOUT_MS,
  serveCommand,
  setupTailscaleServe,
  TailscaleCommandError,
  type TailscaleRunner,
} from './tailscale.ts'

function fixture(name: string) {
  return readFileSync(new URL(`./test-fixtures/tailscale/${name}.json`, import.meta.url), 'utf8')
}

const ok = (stdout: string): CommandResult => ({ code: 0, stdout, stderr: '' })
const failed = (code: number, stderr: string): CommandResult => ({ code, stdout: '', stderr })

function fakeRunner(responses: Record<string, CommandResult | TailscaleCommandError>) {
  const calls: { args: string[]; timeoutMs: number }[] = []
  const run: TailscaleRunner = async (args, timeoutMs) => {
    calls.push({ args, timeoutMs })
    const key = args[0] === 'serve' && args[1] === 'status' ? 'serve status' : args[0]
    const response = responses[key]
    if (!response) throw new Error(`没准备 ${args.join(' ')} 的回答`)
    if (response instanceof TailscaleCommandError) throw response
    if (key === 'serve' && response.code === 0) responses['serve status'] = ok(fixture('serve-ours'))
    return response
  }
  return { run, calls }
}

describe('parseTailscaleStatus', () => {
  it('读出运行状态、MagicDNS 名和 https 能力', () => {
    expect(parseTailscaleStatus(fixture('status-running'))).toEqual({
      running: true,
      dnsName: 'studio.example-tailnet.ts.net',
      httpsEnabled: true,
    })
  })

  it('tailnet 没开 HTTPS', () => {
    expect(parseTailscaleStatus(fixture('status-no-https'))?.httpsEnabled).toBe(false)
  })

  it('没登录、停了', () => {
    expect(parseTailscaleStatus(fixture('status-needs-login'))).toMatchObject({ running: false, dnsName: null })
    expect(parseTailscaleStatus(fixture('status-stopped'))?.running).toBe(false)
  })

  it('没有 MagicDNS 名', () => {
    expect(parseTailscaleStatus(fixture('status-no-magicdns'))?.dnsName).toBeNull()
  })

  it('老版本没有 CapMap、没有 BackendState 时不下结论', () => {
    expect(parseTailscaleStatus('{"Self":{"DNSName":"a.b.ts.net."}}')).toEqual({
      running: null,
      dnsName: 'a.b.ts.net',
      httpsEnabled: null,
    })
  })

  it('不是 JSON', () => {
    expect(parseTailscaleStatus('oops')).toBeUndefined()
    expect(parseTailscaleStatus('[]')).toBeUndefined()
  })
})

describe('serveCommand', () => {
  it('把 tailnet 的 HTTPS 443 转到本机端口', () => {
    expect(serveCommand(9010)).toEqual(['serve', '--bg', '--https=443', 'http://127.0.0.1:9010'])
  })
})

describe('parseServeRoot', () => {
  it.each([
    ['没有任何配置（null）', 'null', { kind: 'none' }],
    ['空对象', '{}', { kind: 'none' }],
    ['已经指向工作台', fixture('serve-ours'), { kind: 'ours' }],
    ['只占了别的路径', fixture('serve-other-path-only'), { kind: 'other', target: 'Tailscale Serve' }],
    ['只占了别的端口', fixture('serve-other-port'), { kind: 'none' }],
    ['443 根路径是别的服务', fixture('serve-other'), { kind: 'other', target: 'http://127.0.0.1:3000' }],
    ['443 是 TCP 转发', fixture('serve-tcp-forward'), { kind: 'other', target: 'TCP 转发到 127.0.0.1:8443' }],
  ])('%s', (_, text, expected) => {
    expect(parseServeRoot(text, 9010)).toEqual(expected)
  })

  it('Proxy 的各种写法都认得是工作台', () => {
    for (const proxy of ['9010', '127.0.0.1:9010', 'http://localhost:9010', 'http://127.0.0.1:9010/']) {
      const text = JSON.stringify({ Web: { 'x.ts.net:443': { Handlers: { '/': { Proxy: proxy } } } } })
      expect(parseServeRoot(text, 9010)).toEqual({ kind: 'ours' })
    }
    const https = JSON.stringify({
      Web: { 'x.ts.net:443': { Handlers: { '/': { Proxy: 'https://127.0.0.1:9010' } } } },
    })
    expect(parseServeRoot(https, 9010)).toMatchObject({ kind: 'other' })
  })

  it('静态目录也算被占了', () => {
    const text = JSON.stringify({ Web: { 'x.ts.net:443': { Handlers: { '/': { Path: '/srv/www' } } } } })
    expect(parseServeRoot(text, 9010)).toEqual({ kind: 'other', target: '目录 /srv/www' })
  })

  it('读不懂时返回 undefined', () => {
    expect(parseServeRoot('nope', 9010)).toBeUndefined()
  })
})

describe('classifyStderr', () => {
  it.each([
    ['Logged out.\nLog in at: https://login.tailscale.com/a/xxx', 'not-running'],
    ["failed to connect to local tailscaled; it doesn't appear to be running", 'not-running'],
    ["Access denied: serve config denied\nUse 'sudo tailscale serve ...'", 'permission-denied'],
    ['open /var/run/tailscale/tailscaled.sock: permission denied', 'permission-denied'],
    ['Serve is not enabled on your tailnet.', 'https-disabled'],
    ['something else', 'unknown'],
  ])('%s', (stderr, kind) => {
    expect(classifyStderr(stderr)).toBe(kind)
  })
})

describe('setupTailscaleServe', () => {
  it('满足条件时配置 serve，超时用 3.5 秒和 10 秒', async () => {
    const { run, calls } = fakeRunner({
      status: ok(fixture('status-running')),
      'serve status': ok('{}'),
      serve: ok(''),
    })
    const result = await setupTailscaleServe({ run, localPort: 9010, platform: 'linux' })
    expect(result).toEqual({ ok: true, url: 'https://studio.example-tailnet.ts.net/', published: true })
    expect(calls).toEqual([
      { args: ['status', '--json'], timeoutMs: STATUS_TIMEOUT_MS },
      { args: ['serve', 'status', '--json'], timeoutMs: STATUS_TIMEOUT_MS },
      { args: ['status', '--json'], timeoutMs: STATUS_TIMEOUT_MS },
      { args: ['serve', 'status', '--json'], timeoutMs: STATUS_TIMEOUT_MS },
      { args: serveCommand(9010), timeoutMs: SERVE_TIMEOUT_MS },
      { args: ['status', '--json'], timeoutMs: STATUS_TIMEOUT_MS },
      { args: ['serve', 'status', '--json'], timeoutMs: STATUS_TIMEOUT_MS },
    ])
    expect(STATUS_TIMEOUT_MS).toBe(3500)
    expect(SERVE_TIMEOUT_MS).toBe(10_000)
  })

  it('已经指向工作台时不再执行 serve', async () => {
    const { run, calls } = fakeRunner({
      status: ok(fixture('status-running')),
      'serve status': ok(fixture('serve-ours')),
    })
    const result = await setupTailscaleServe({ run, localPort: 9010 })
    expect(result).toMatchObject({ ok: true, published: true })
    expect(calls.map((c) => c.args[0])).toEqual(['status', 'serve'])
  })

  it('443 被别的服务占了就不覆盖', async () => {
    const { run, calls } = fakeRunner({
      status: ok(fixture('status-running')),
      'serve status': ok(fixture('serve-other')),
    })
    const result = await setupTailscaleServe({ run, localPort: 9010 })
    expect(result).toMatchObject({ ok: false, problem: 'port-occupied' })
    expect(!result.ok && result.message).toContain('http://127.0.0.1:3000')
    expect(!result.ok && result.message).not.toContain(' off')
    expect(calls.some((c) => c.args.includes('--bg'))).toBe(false)
  })

  it.each([
    ['没装 tailscale', { status: new TailscaleCommandError('missing', 'ENOENT') }, 'missing', 'Tailscale'],
    ['status 超时', { status: new TailscaleCommandError('timeout', 'x') }, 'timeout', 'tailscale status'],
    ['没登录', { status: ok(fixture('status-needs-login')) }, 'not-running', 'tailscale up'],
    ['停了', { status: ok(fixture('status-stopped')) }, 'not-running', 'tailscale up'],
    [
      'tailscaled 没运行',
      { status: failed(1, "failed to connect to local tailscaled; it doesn't appear to be running") },
      'not-running',
      'tailscale up',
    ],
    ['没有 MagicDNS 名', { status: ok(fixture('status-no-magicdns')) }, 'no-dns-name', 'MagicDNS'],
    ['没开 HTTPS 证书', { status: ok(fixture('status-no-https')) }, 'https-disabled', 'HTTPS Certificates'],
    ['status 不是 JSON', { status: ok('garbage') }, 'status-failed', 'tailscale status --json'],
    [
      '读不出 serve status',
      { status: ok(fixture('status-running')), 'serve status': failed(1, 'boom') },
      'serve-status-failed',
      '无法确认',
    ],
    [
      'Linux 上没有权限',
      {
        status: ok(fixture('status-running')),
        'serve status': ok('{}'),
        serve: failed(1, 'Access denied: serve config denied'),
      },
      'permission-denied',
      'sudo tailscale set --operator=$USER',
    ],
    [
      'serve 超时',
      {
        status: ok(fixture('status-running')),
        'serve status': ok('{}'),
        serve: new TailscaleCommandError('timeout', 'x'),
      },
      'timeout',
      'tailscale serve',
    ],
    [
      'serve 别的错误',
      { status: ok(fixture('status-running')), 'serve status': ok('null'), serve: failed(7, 'weird') },
      'serve-failed',
      '退出码 7',
    ],
  ] as const)('%s', async (_, responses, problem, hint) => {
    const { run } = fakeRunner(responses as Record<string, CommandResult | TailscaleCommandError>)
    const result = await setupTailscaleServe({ run, localPort: 9010, platform: 'linux' })
    expect(result).toMatchObject({ ok: false, problem })
    expect(!result.ok && result.message).toContain(hint)
  })

  it('不是 Linux 时，没有权限的提示不提 operator', async () => {
    const { run } = fakeRunner({
      status: ok(fixture('status-running')),
      'serve status': ok('{}'),
      serve: failed(1, 'Access denied'),
    })
    const result = await setupTailscaleServe({ run, localPort: 9010, platform: 'darwin' })
    expect(!result.ok && result.message).not.toContain('operator')
  })
})

describe('inspectTailscale', () => {
  it('只读：没发布时报告 published=false，不执行 serve', async () => {
    const { run, calls } = fakeRunner({ status: ok(fixture('status-running')), 'serve status': ok('null') })
    expect(await inspectTailscale({ run, localPort: 9010 })).toEqual({
      ok: true,
      url: 'https://studio.example-tailnet.ts.net/',
      published: false,
    })
    expect(calls).toHaveLength(2)
  })
})

describe('找 tailscale', () => {
  it('没装时直接说没装', async () => {
    const { spawnTailscale } = await import('./tailscale.ts')
    await expect(spawnTailscale('/nowhere/tailscale')(['status'], 1000)).rejects.toMatchObject({ kind: 'missing' })
  })

  it('优先用 PATH 上的，Windows 和 macOS 也认默认安装位置', async () => {
    const { tailscaleExecutable } = await import('./tailscale.ts')
    const installed = 'D:\\Program Files\\Tailscale\\tailscale.exe'
    expect(tailscaleExecutable({ ProgramFiles: 'D:\\Program Files', Path: '' }, 'win32', (f) => f === installed)).toBe(
      installed,
    )
    expect(tailscaleExecutable({ ProgramFiles: 'D:\\Program Files', Path: '' }, 'win32', () => false)).toBe('tailscale')
    expect(
      tailscaleExecutable({ Path: 'C:\\bin' }, 'win32', (f) => f === 'C:\\bin\\tailscale.exe' || f === installed),
    ).toBe('tailscale')
    expect(tailscaleExecutable({ PATH: '' }, 'linux', () => true)).toBe('tailscale')
    expect(tailscaleExecutable({ PATH: '' }, 'darwin', () => true)).toBe(
      '/Applications/Tailscale.app/Contents/MacOS/Tailscale',
    )
  })
})
