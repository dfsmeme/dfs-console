import { describe, expect, it } from 'vitest'
import { formatPairingLinks, pairingOffer, pairingQrSvg, pairingUrl } from './pairing-links.ts'
import { reachability } from './reachability.ts'

const everything = reachability({
  local: 'http://127.0.0.1:9010',
  tailnet: { kind: 'on', url: 'https://desk.example.ts.net/' },
  tailscaleAllowed: true,
  tailscaleFound: true,
  lan: { kind: 'on' },
  direct: { lan: ['http://192.168.1.5:9010'], tailnet: ['http://100.80.1.2:9010'] },
})

describe('配对新设备的链接', () => {
  it('非默认端口保留在配对链接、二维码和深链中', () => {
    const url = 'https://desk.example.ts.net:9012/'
    const offer = pairingOffer(
      {
        ...everything,
        addresses: everything.addresses.map((entry) => (entry.kind === 'tailnet' ? { ...entry, url } : entry)),
      },
      'ABCDEFGHJKLM',
      1,
    )
    const link = `${url}pair#token=ABCDEFGHJKLM`
    expect(offer.links[0]).toMatchObject({ url: link, qrSvg: pairingQrSvg(link) })
    expect(pairingUrl(url, 'CODE', '/settings/devices')).toBe(`${url}pair#token=CODE&to=%2Fsettings%2Fdevices`)
  })

  it('能用的地址各一条：Tailscale 在前（默认），再是内网直连、Tailscale 直连，本机最后、不出二维码', () => {
    const offer = pairingOffer(everything, 'ABCDEFGHJKLM', 1)
    expect(offer.links.map((link) => [link.kind, link.address, link.url])).toEqual([
      ['tailnet', 'https://desk.example.ts.net/', 'https://desk.example.ts.net/pair#token=ABCDEFGHJKLM'],
      ['lan', 'http://192.168.1.5:9010', 'http://192.168.1.5:9010/pair#token=ABCDEFGHJKLM'],
      ['tailnet-direct', 'http://100.80.1.2:9010', 'http://100.80.1.2:9010/pair#token=ABCDEFGHJKLM'],
      ['local', 'http://127.0.0.1:9010', 'http://127.0.0.1:9010/pair#token=ABCDEFGHJKLM'],
    ])
    expect(offer.links.map((link) => link.qrSvg !== null)).toEqual([true, true, true, false])
    expect(offer.tailnetProblem).toBeNull()
  })

  it('远程访问和内网直连都关着：只有本机，写出 Tailscale 用不了的原因', () => {
    const offer = pairingOffer(
      reachability({
        local: 'http://127.0.0.1:9010',
        tailnet: { kind: 'off' },
        tailscaleAllowed: true,
        tailscaleFound: true,
        lan: { kind: 'off' },
        direct: { lan: ['http://192.168.1.5:9010'], tailnet: [] },
      }),
      'ABCD',
      1,
    )
    expect(offer.links.map((link) => link.kind)).toEqual(['local'])
    expect(offer.tailnetProblem).toContain('远程访问已关闭')
  })

  it('终端先打印地址列表，再打印能用地址的配对链接，默认的带二维码', () => {
    const text = formatPairingLinks(everything, 'ABCDEFGHJKLM', '配对链接：')
    expect(text).toMatch(/ {2}Tailscale +https:\/\/desk\.example\.ts\.net\/ +手机和别的电脑的浏览器用/)
    expect(text).toContain('tailnet：example.ts.net，这台机器：desk')
    expect(text).toContain('Tailscale: https://desk.example.ts.net/pair#token=ABCDEFGHJKLM\n\n')
    expect(text).toContain('本机: http://127.0.0.1:9010/pair#token=ABCDEFGHJKLM')
    expect(text.indexOf('访问地址')).toBeLessThan(text.indexOf('配对链接：'))
  })

  it('常驻服务启动时只打印地址列表和提示，没有一次性码', () => {
    const text = formatPairingLinks(everything, null, '要配对时运行 dfs-console pair。')
    expect(text).toContain('访问地址')
    expect(text).toContain('dfs-console pair')
    expect(text).not.toContain('token=')
  })
})
