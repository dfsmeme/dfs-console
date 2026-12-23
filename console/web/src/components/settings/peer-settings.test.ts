import { ambientLanguage, setAmbientLanguage } from '@dfs/contracts'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ConsoleAddress, RemotePeerView, RemoteView } from '../../../../shared/api'
import { remoteSettingsCopy } from '../../copy/components/settings/remote-settings'
import { PeerSettings } from './peer-settings'

const reach = vi.hoisted(() => ({ addresses: null as ConsoleAddress[] | null }))
vi.mock('@/lib/reachability', async (original) => ({
  ...(await original<typeof import('@/lib/reachability')>()),
  useReachability: () => ({ found: reach.addresses && { addresses: reach.addresses, tailnet: null }, error: null }),
}))

const initial = ambientLanguage()
afterEach(() => {
  setAmbientLanguage(initial)
  reach.addresses = null
})

function render(change: Partial<RemotePeerView>) {
  const peer: RemotePeerView = {
    id: 'other',
    name: 'B',
    fingerprint: 'example',
    confirmed: false,
    lastSeenAt: null,
    online: false,
    address: null,
    problem: null,
    ...change,
  }
  const view: RemoteView = {
    identity: { name: 'A', fingerprint: 'here' },
    grantors: [],
    projects: [],
    grantor: { peers: [peer], grants: [], projects: [] },
  }
  return renderToStaticMarkup(createElement(PeerSettings, { view, renderGrants: () => null }))
}

function control(html: string) {
  const button = html.match(/<button[^>]*data-remote-confirm[^>]*>/)?.[0]
  expect(button).toBeDefined()
  return button
}

function forgetButton(html: string) {
  return html.match(/<button[^>]*data-remote-forget[^>]*>.*?<\/button>/)?.[0]
}

describe.each(['zh', 'en'] as const)('添加电脑（%s）', (lang) => {
  it('尚未完成的核对不可点击，普通待核对项可以点击', () => {
    setAmbientLanguage(lang)
    const copy = remoteSettingsCopy[lang]
    const stopped = render({ problem: 'incomplete setup' })
    expect(stopped).toContain(copy.incomplete)
    expect(stopped).toContain('incomplete setup')
    expect(stopped).not.toContain(copy.waitingConfirm)
    expect(forgetButton(stopped)).toContain(copy.remove)
    expect(control(stopped)).toMatch(/\saria-disabled="true"/)
    expect(control(render({ adding: true }))).toMatch(/\saria-disabled="true"/)
    const ready = render({})
    expect(ready).toContain(copy.waitingConfirm)
    expect(ready).toContain(copy.restartSetup)
    expect(forgetButton(ready)).toContain(copy.notThis)
    expect(copy.restartSetup).not.toContain(copy.notThis)
    expect(control(ready)).not.toMatch(/\saria-disabled="true"/)
  })

  it('仅在本机核对后说明尚未连通，提供重新互认的步骤，已有连接不受影响', () => {
    setAmbientLanguage(lang)
    const copy = remoteSettingsCopy[lang]
    const local = render({ confirmed: true })
    expect(local).toContain(copy.neverSeen)
    expect(local).toContain(copy.restartSetup)
    expect(local).not.toContain('data-remote-confirm')
    const online = render({ confirmed: true, online: true, lastSeenAt: 1000 })
    expect(online).toContain(copy.online)
    expect(online).not.toContain(copy.setupHelp)
    expect(render({ confirmed: true, online: true })).not.toContain(copy.neverSeen)
    expect(render({ confirmed: true, lastSeenAt: 1000 })).not.toContain(copy.setupHelp)
  })
})

const LOCAL = 'http://127.0.0.1:9010'
const HTTPS = 'https://desk.example.ts.net/'
const DIRECT = 'http://100.80.1.2:9010'
const LANS = ['http://192.168.1.5:9010', 'http://10.0.0.5:9010']

function address(
  kind: ConsoleAddress['kind'],
  url: string | null,
  state: ConsoleAddress['state'],
  peerProblem: string | null,
): ConsoleAddress {
  return { kind, url, state, peerProblem, problem: null, audience: 'browser' }
}

function shown(addresses: ConsoleAddress[]) {
  reach.addresses = addresses
  const html = render({})
  return {
    html,
    kinds: [...html.matchAll(/data-peer-address="([^"]+)" data-peer-address-usable="([^"]+)"/g)].map(
      ([, kind, usable]) => `${kind}:${usable}`,
    ),
    copies: html.match(/data-copy=/g)?.length ?? 0,
  }
}

describe.each(['zh', 'en'] as const)('这台的地址（%s）', (lang) => {
  const local = address('local', LOCAL, 'ok', 'same computer')
  const lan = LANS.map((url) => address('lan', url, 'ok', 'not encrypted'))

  it('没有能用的：生成连接码之前就让对方生成，列出原因和本机地址', () => {
    setAmbientLanguage(lang)
    const copy = remoteSettingsCopy[lang]
    const { html, kinds, copies } = shown([
      local,
      address('tailnet', null, 'problem', '443 taken'),
      address('tailnet-direct', DIRECT, 'off', 'LAN direct off'),
      ...lan,
    ])
    expect(html).not.toContain('data-remote-code=')
    expect(html).toContain('data-peer-unreachable')
    expect(html).not.toContain(copy.inviteDescription)
    expect(kinds).toEqual(['tailnet:false', 'tailnet-direct:false', 'lan:false', 'local:false'])
    for (const text of ['443 taken', 'LAN direct off', 'not encrypted', 'same computer', DIRECT, LOCAL, ...LANS])
      expect(html).toContain(text)
    expect(copies).toBe(1)
  })

  it('有能用的：排在前面、能复制，不列本机，内网地址写明不能用、不给复制', () => {
    setAmbientLanguage(lang)
    const copy = remoteSettingsCopy[lang]
    const { html, kinds, copies } = shown([
      local,
      address('tailnet', null, 'problem', '443 taken'),
      address('tailnet-direct', DIRECT, 'ok', null),
      ...lan,
    ])
    expect(html).not.toContain('data-peer-unreachable')
    expect(html).toContain(copy.inviteDescription)
    expect(kinds).toEqual(['tailnet-direct:true', 'tailnet:false', 'lan:false'])
    expect(html).not.toContain(LOCAL)
    expect(html).toContain(copy.unusable)
    expect(copies).toBe(1)
    expect(shown([local, address('tailnet', HTTPS, 'ok', null)]).kinds).toEqual(['tailnet:true'])
  })

  it('地址还没读到时不先说连不上', () => {
    setAmbientLanguage(lang)
    expect(render({})).not.toContain('data-peer-unreachable')
  })
})
