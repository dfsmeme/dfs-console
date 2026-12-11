import { describe, expect, it } from 'vitest'
import { addressForHost, reachability } from './reachability.ts'

const base = {
  local: 'http://127.0.0.1:9010',
  tailscaleAllowed: true,
  direct: { lan: ['http://192.168.1.5:9010'], tailnet: ['http://100.80.1.2:9010'] },
}

describe('访问地址', () => {
  it('都开着：本机、Tailscale、Tailscale 直连、内网直连，写出 tailnet 名和机器名', () => {
    const found = reachability({
      ...base,
      tailnet: { kind: 'on', url: 'https://tim01.tail8e4d7f.ts.net/' },
      lan: { kind: 'on' },
    })
    expect(found.addresses.map((entry) => [entry.kind, entry.url, entry.audience, entry.state])).toEqual([
      ['local', 'http://127.0.0.1:9010', 'this-computer', 'ok'],
      ['tailnet', 'https://tim01.tail8e4d7f.ts.net/', 'browser', 'ok'],
      ['tailnet-direct', 'http://100.80.1.2:9010', 'desktop-client', 'ok'],
      ['lan', 'http://192.168.1.5:9010', 'desktop-client', 'ok'],
    ])
    expect(found.tailnet).toEqual({ machine: 'tim01', tailnet: 'tail8e4d7f.ts.net' })
  })

  it('关着、配置中、有问题时各写原因和修法；内网直连关着时照样列出地址', () => {
    const found = reachability({ ...base, tailnet: { kind: 'off' }, lan: { kind: 'off' } })
    const [, tailnet, direct, lan] = found.addresses
    expect(tailnet).toMatchObject({ url: null, state: 'off' })
    expect(tailnet?.problem).toContain('打开')
    expect(direct).toMatchObject({ url: 'http://100.80.1.2:9010', state: 'off' })
    expect(lan).toMatchObject({ url: 'http://192.168.1.5:9010', state: 'off' })
    expect(lan?.problem).toContain('内网直连关着')
    expect(found.tailnet).toBeNull()

    const busy = reachability({ ...base, tailnet: { kind: 'busy', enabling: true }, lan: { kind: 'off' } })
    expect(busy.addresses[1]).toMatchObject({ state: 'busy', problem: '正在配置 tailscale serve…' })

    const broken = reachability({
      ...base,
      tailnet: { kind: 'problem', message: 'Tailscale 没在运行' },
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
    expect(found.addresses[2]?.problem).toContain('没有内网地址')
  })

  it('按请求的主机名找到当前地址', () => {
    const { addresses } = reachability({
      ...base,
      tailnet: { kind: 'on', url: 'https://tim01.tail8e4d7f.ts.net/' },
      lan: { kind: 'on' },
    })
    expect(addressForHost(addresses, 'tim01.tail8e4d7f.ts.net')?.kind).toBe('tailnet')
    expect(addressForHost(addresses, 'TIM01.tail8e4d7f.ts.net')?.kind).toBe('tailnet')
    expect(addressForHost(addresses, '127.0.0.1:9010')?.kind).toBe('local')
    expect(addressForHost(addresses, 'localhost:9010')?.kind).toBe('local')
    expect(addressForHost(addresses, 'localhost:9011')).toBeNull()
    expect(addressForHost(addresses, '192.168.1.5:9010')?.kind).toBe('lan')
    expect(addressForHost(addresses, 'evil.example')).toBeNull()
    expect(addressForHost(addresses, undefined)).toBeNull()
  })
})
