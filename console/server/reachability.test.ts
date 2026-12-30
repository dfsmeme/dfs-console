import { describe, expect, it } from 'vitest'
import { addressForHost, reachability } from './reachability.ts'
import { normalizeAddress } from './remote/peer-address.ts'

const base = {
  local: 'http://127.0.0.1:9010',
  tailscaleAllowed: true,
  tailscaleFound: true,
  direct: { lan: ['http://192.168.1.5:9010'], tailnet: ['http://100.80.1.2:9010'] },
}

describe('访问地址', () => {
  it('都开着：本机、Tailscale、Tailscale 直连、内网直连，写出 tailnet 名和机器名', () => {
    const found = reachability({
      ...base,
      tailnet: { kind: 'on', url: 'https://desk1.example.ts.net/' },
      lan: { kind: 'on' },
    })
    expect(found.addresses.map((entry) => [entry.kind, entry.url, entry.audience, entry.state])).toEqual([
      ['local', 'http://127.0.0.1:9010', 'this-computer', 'ok'],
      ['tailnet', 'https://desk1.example.ts.net/', 'browser', 'ok'],
      ['tailnet-direct', 'http://100.80.1.2:9010', 'desktop-client', 'ok'],
      ['lan', 'http://192.168.1.5:9010', 'desktop-client', 'ok'],
    ])
    expect(found.tailnet).toEqual({ machine: 'desk1', tailnet: 'example.ts.net' })
  })

  it('关着、配置中、有问题时各写原因和修法；内网直连关着时照样列出地址', () => {
    const found = reachability({ ...base, tailnet: { kind: 'off' }, lan: { kind: 'off' } })
    const [, tailnet, direct, lan] = found.addresses
    expect(tailnet).toMatchObject({ url: null, state: 'off' })
    expect(tailnet?.problem).toContain('开启')
    expect(direct).toMatchObject({ url: 'http://100.80.1.2:9010', state: 'off' })
    expect(lan).toMatchObject({ url: 'http://192.168.1.5:9010', state: 'off' })
    expect(lan?.problem).toContain('内网直连已关闭')
    expect(found.tailnet).toBeNull()

    const busy = reachability({ ...base, tailnet: { kind: 'busy', enabling: true }, lan: { kind: 'off' } })
    expect(busy.addresses[1]).toMatchObject({ state: 'busy', problem: '正在配置 tailscale serve…' })

    const broken = reachability({
      ...base,
      tailnet: { kind: 'problem', reason: 'not-running', message: 'Tailscale 没在运行' },
      lan: { kind: 'problem', message: '端口被占' },
    })
    expect(broken.addresses.map((entry) => [entry.state, entry.problem])).toEqual([
      ['ok', null],
      ['problem', 'Tailscale 没在运行'],
      ['problem', '端口被占'],
      ['problem', '端口被占'],
    ])
  })

  it('环境变量关了远程访问时写明', () => {
    const found = reachability({ ...base, tailscaleAllowed: false, tailnet: { kind: 'off' }, lan: { kind: 'off' } })
    expect(found.addresses[1]?.problem).toContain('DFS_CONSOLE_TAILSCALE=off')
  })

  it('没有内网地址：内网直连开着时写明，没有 tailnet 地址时不列 Tailscale 直连', () => {
    const found = reachability({
      ...base,
      direct: { lan: [], tailnet: [] },
      tailnet: { kind: 'off' },
      lan: { kind: 'on' },
    })
    expect(found.addresses.map((entry) => entry.kind)).toEqual(['local', 'tailnet', 'lan'])
    expect(found.addresses[2]).toMatchObject({ url: null, state: 'problem' })
    expect(found.addresses[2]?.problem).toContain('暂无内网地址')
  })

  it.each([80, 9012])('按 HTTPS 来源匹配自定义端口 %i', (port) => {
    const host = 'desk1.example.ts.net'
    const { addresses } = reachability({
      ...base,
      tailnet: { kind: 'on', url: `https://${host}:${port}/` },
      lan: { kind: 'off' },
    })
    expect(addressForHost(addresses, `${host}:${port}`)?.kind).toBe('tailnet')
    expect(addressForHost(addresses, host)).toBeNull()
  })
  it('按请求的主机名找到当前地址', () => {
    const { addresses } = reachability({
      ...base,
      tailnet: { kind: 'on', url: 'https://desk1.example.ts.net/' },
      lan: { kind: 'on' },
    })
    expect(addressForHost(addresses, 'desk1.example.ts.net')?.kind).toBe('tailnet')
    expect(addressForHost(addresses, 'DESK1.example.ts.net')?.kind).toBe('tailnet')
    expect(addressForHost(addresses, '127.0.0.1:9010')?.kind).toBe('local')
    expect(addressForHost(addresses, 'localhost:9010')?.kind).toBe('local')
    expect(addressForHost(addresses, 'localhost:9011')).toBeNull()
    expect(addressForHost(addresses, '192.168.1.5:9010')?.kind).toBe('lan')
    expect(addressForHost(addresses, 'evil.example')).toBeNull()
    expect(addressForHost(addresses, undefined)).toBeNull()
  })

  it('互连只能用 Tailscale 地址，和连接时的检查一致；内网地址不因内网直连开着而变', () => {
    const { addresses } = reachability({
      ...base,
      tailnet: { kind: 'on', url: 'https://desk1.example.ts.net/' },
      lan: { kind: 'on' },
    })
    const usable = addresses.filter((entry) => entry.peerProblem === null)
    expect(usable.map((entry) => entry.kind)).toEqual(['tailnet', 'tailnet-direct'])
    for (const entry of usable) expect(() => normalizeAddress(entry.url ?? '')).not.toThrow()
    const lan = addresses.find((entry) => entry.kind === 'lan')
    expect(lan?.peerProblem).toContain('不能用于互连')
    expect(() => normalizeAddress(lan?.url ?? '')).toThrow()
  })

  it('443 被占只影响 HTTPS，100.x 能否互连取决于实际监听状态', () => {
    const input = {
      ...base,
      tailnet: { kind: 'problem', reason: 'port-occupied', message: 'HTTPS 端口 443 已被占用' },
      lan: { kind: 'off' },
    } as const
    const problems = (change = {}) =>
      Object.fromEntries(
        reachability({ ...input, ...change }).addresses.map((entry) => [entry.kind, entry.peerProblem]),
      )
    const found = problems()
    expect(found.tailnet).toBe('HTTPS 端口已被其他程序占用')
    expect(problems({ lan: { kind: 'on' } })['tailnet-direct']).toBeNull()
    expect(problems({ tailnet: { kind: 'off' } }).tailnet).toBe('远程访问已关闭，开启后可用')
    expect(found['tailnet-direct']).toContain('开启后可使用此地址互连')
    expect(found.lan).not.toContain('内网直连')
    expect(problems({ lan: { kind: 'problem', message: '端口被占' } })['tailnet-direct']).toBe('内网直连未能开启')
  })

  it('核实不了对方时，内网直连开着 100.x 也不能用来互连', () => {
    const direct = (change: object) =>
      reachability({ ...base, tailnet: { kind: 'off' }, lan: { kind: 'on' }, ...change }).addresses.find(
        (entry) => entry.kind === 'tailnet-direct',
      )
    expect(direct({})).toMatchObject({ state: 'ok', peerProblem: null })
    expect(direct({ tailscaleFound: false })?.peerProblem).toContain('找不到 tailscale 命令')
    expect(direct({ tailscaleAllowed: false })?.peerProblem).toContain('DFS_CONSOLE_TAILSCALE=off')
  })
})
