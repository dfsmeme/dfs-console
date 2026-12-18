import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { useProjectSendGrant } from '@/lib/projects'
import { useRemote } from '@/lib/remote'
import { type RemoteProjectRef, type RemoteProjectView, remoteProjectId } from '../../../../shared/api'
import { RemoteSessionBar } from './remote-session-bar'

vi.mock('@/lib/remote', () => ({ useRemote: vi.fn() }))
vi.mock('@/lib/projects', async (load) => ({
  ...(await load<typeof import('@/lib/projects')>()),
  useProjectSendGrant: vi.fn(),
}))

const identity = { name: 'Studio', fingerprint: 'BEEF-FACE-DA7A-2222' }
const row: RemoteProjectView = {
  peerId: 'peer_b',
  peerName: 'Studio',
  fingerprint: 'BEEF-FACE-DA7A-3333',
  projectId: 'demo',
  name: 'Demo',
  title: null,
  engine: null,
  generation: 2,
  status: 'online',
  scopes: ['read', 'edit', 'check', 'render'],
  expiresAt: Date.now() + 60_000,
  limited: null,
}
const projectId = remoteProjectId(row.peerId, row.projectId)
const remote: RemoteProjectRef = {
  machine: `${row.peerName} · ${row.fingerprint}`,
  fingerprint: row.fingerprint,
  status: row.status,
  generation: row.generation,
  scopes: row.scopes,
}
const props = { projectId, remote, threadId: 'old', threads: [{ id: 'old' }] }

function render(
  change: Partial<Parameters<typeof RemoteSessionBar>[0]> = {},
  project: Partial<RemoteProjectView> = {},
) {
  const other = { ...row, peerId: 'peer_c', fingerprint: 'BEEF-FACE-DA7A-4444' }
  const view = { identity, projects: [other, { ...row, ...project }], grantors: [], grantor: null }
  vi.mocked(useRemote).mockReturnValue({ view, error: null, reload: vi.fn() })
  return renderToStaticMarkup(createElement(RemoteSessionBar, { ...props, ...change })).replace(/<[^>]+>/g, '')
}

beforeEach(() => {
  vi.mocked(useProjectSendGrant).mockReturnValue({ generation: row.generation })
})

it('同名电脑和同 ID 项目分别显示本机和原项目机，只列两份清单都可用的操作', () => {
  const text = render()
  expect(text).toContain(`助手在本机Studio${identity.fingerprint}项目所在机Studio${row.fingerprint}`)
  expect(text).not.toContain('4444')
  expect(text).toContain('读 · 改 · 检查 · 出片')
  expect(useProjectSendGrant).toHaveBeenCalledWith(projectId, 'old')
  expect(render({}, { scopes: ['read', 'check'] })).toContain('读 · 检查已连上')
  expect(render({ remote: { ...remote, scopes: ['read'] } })).toContain('读已连上')
  expect(render({}, { limited: 'upgrade' })).toContain('读已连上')
})

it.each(['offline', 'unconfirmed', 'expired', 'revoked'] as const)('%s 的清单先后到达时都不列操作', (status) => {
  expect(render({ remote: { ...remote, status } })).not.toMatch(/读|改|检查|出片|已连上/)
  expect(render({}, { status })).not.toMatch(/读|改|检查|出片|已连上/)
})

it('缺读权、过期、身份或代次不符和会话不可用时不借用缓存', () => {
  for (const change of [
    { scopes: ['edit'] },
    { expiresAt: Date.now() - 1 },
    { expiresAt: undefined },
    { fingerprint: 'other' },
    { peerId: 'peer_new' },
    { generation: 3 },
  ] satisfies Partial<RemoteProjectView>[]) {
    expect(render({}, change)).not.toMatch(/改|检查|出片|已连上/)
  }
  expect(render({ threads: [] })).not.toContain('已连上')
  vi.mocked(useProjectSendGrant).mockReturnValue(null)
  expect(render()).not.toContain('已连上')
})

it('清单未到不误报操作不可用，更新失败不再列上次的操作', () => {
  const bar = () => renderToStaticMarkup(createElement(RemoteSessionBar, props))
  vi.mocked(useRemote).mockReturnValue({ view: null, error: null, reload: vi.fn() })
  expect(bar()).not.toMatch(/操作不可用|已连上|读 · 改/)
  const view = { identity, projects: [row], grantors: [], grantor: null }
  vi.mocked(useRemote).mockReturnValue({ view, error: 'offline', reload: vi.fn() })
  expect(bar()).toContain('操作不可用')
  expect(bar()).not.toMatch(/已连上|读 · 改/)
})

it('重新授权后已封存的会话不列新权限，同一项目的新草稿能列', () => {
  const closed = { ...remote, closedThreads: ['old'] }
  for (const text of [render({ remote: closed }), render({ threads: [{ id: 'old', historyThrough: 0 }] })]) {
    expect(text).toContain('仅看历史')
    expect(text).not.toMatch(/读|改|检查|出片|已连上/)
  }
  expect(render({ remote: closed, threadId: null })).toContain('读 · 改 · 检查 · 出片')
})
