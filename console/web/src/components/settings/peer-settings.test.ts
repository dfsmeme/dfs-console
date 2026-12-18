import { ambientLanguage, setAmbientLanguage } from '@dfs/contracts'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import type { RemotePeerView, RemoteView } from '../../../../shared/api'
import { remoteSettingsCopy } from '../../copy/components/settings/remote-settings'
import { PeerSettings } from './peer-settings'

const initial = ambientLanguage()
afterEach(() => setAmbientLanguage(initial))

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
    expect(control(stopped)).toMatch(/\sdisabled=""/)
    expect(control(render({ adding: true }))).toMatch(/\sdisabled=""/)
    const ready = render({})
    expect(ready).toContain(copy.waitingConfirm)
    expect(ready).toContain(copy.restartSetup)
    expect(forgetButton(ready)).toContain(copy.notThis)
    expect(copy.restartSetup).not.toContain(copy.notThis)
    expect(control(ready)).not.toMatch(/\sdisabled=""/)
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
