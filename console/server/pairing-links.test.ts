import { describe, expect, it } from 'vitest'
import { pairingOffer } from './pairing-links.ts'

describe('配对新设备的链接', () => {
  it('tailnet 在前、本机居中，内网直连的地址放在后面，各给一条链接', () => {
    const offer = pairingOffer(
      {
        local: 'http://127.0.0.1:9010',
        tailnet: 'https://desk.example.ts.net',
        tailnetProblem: null,
        lan: ['http://192.168.1.5:9010', 'http://100.80.1.2:9010'],
      },
      'ABCDEFGHJKLM',
      1,
    )
    expect(offer.links.map((link) => [link.kind, link.url])).toEqual([
      ['tailnet', 'https://desk.example.ts.net/pair#token=ABCDEFGHJKLM'],
      ['local', 'http://127.0.0.1:9010/pair#token=ABCDEFGHJKLM'],
      ['lan', 'http://192.168.1.5:9010/pair#token=ABCDEFGHJKLM'],
      ['lan', 'http://100.80.1.2:9010/pair#token=ABCDEFGHJKLM'],
    ])
    expect(offer.origin).toBe('https://desk.example.ts.net')
  })

  it('内网直连关着时没有内网的链接', () => {
    const offer = pairingOffer({ local: 'http://127.0.0.1:9010', tailnet: null, tailnetProblem: 'x' }, 'ABCD', 1)
    expect(offer.links.map((link) => link.kind)).toEqual(['local'])
  })
})
