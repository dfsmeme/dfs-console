import { Menu } from '@dfs/ui/components/ui/menu'
import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { projectSendGrant, refreshProjectList } from '@/lib/projects'
import type { ProjectSummary, RemoteProjectRef } from '../../../../shared/api'
import { NoThreadsPage } from '../no-threads-page'
import { ProjectChoices } from './new-thread-menu'

const api = vi.hoisted(() => vi.fn())
vi.mock('@/lib/api', () => ({ api }))
vi.mock('@/lib/projects', async (load) => ({
  ...(await load<typeof import('@/lib/projects')>()),
  useCachedProjectList: () => null,
}))

vi.mock('./app-shell', () => ({ ContentFrame: ({ children }: { children: ReactNode }) => children }))

const local: ProjectSummary = { id: 'demo', name: 'demo', title: null, dir: '/demo', openedAt: null, problem: null }

function project(peer: string, tail: string, change: Partial<RemoteProjectRef> = {}): ProjectSummary {
  const fingerprint = `BEEF-FACE-DA7A-${tail}`
  const machine = `Digital Production Studio - Editing Workstation · ${fingerprint}`
  return {
    ...local,
    id: `remote~peer_${peer}~demo`,
    dir: '',
    name: `${machine} / demo`,
    title: `${machine} / Demo 01`,
    remote: { machine, fingerprint, status: 'online', generation: 1, scopes: ['read'], ...change },
  }
}

const b = project('B', '2222')

async function loadChoices(change: Partial<RemoteProjectRef>) {
  const c = project('C', '3333', change)
  const projects = [local, b, c]
  api.mockResolvedValueOnce({ projects, home: '/', newProjectsDir: '/' })
  await refreshProjectList()
  return (purpose: 'draft' | 'navigate') =>
    renderToStaticMarkup(
      createElement(
        Menu,
        null,
        createElement(ProjectChoices, { projects, purpose, loading: false, onChoose: vi.fn() }),
      ),
    )
}

function disabled(html: string) {
  return [...html.matchAll(/<[^>]*data-new-thread-project="([^"]+)"[^>]*>/g)]
    .filter(([tag]) => tag.includes('aria-disabled="true"'))
    .map(([, id]) => id)
}

describe('新会话目标和项目导航', () => {
  it.each([
    { status: 'offline' },
    { status: 'revoked' },
    { status: 'unconfirmed' },
    { status: 'expired' },
    { scopes: [] },
    { generation: undefined },
  ] satisfies Partial<RemoteProjectRef>[])('仅停用不可新开的同名远端 %j，仍可导航到历史', async (change) => {
    const render = await loadChoices(change)
    const draft = render('draft')
    expect(disabled(draft)).toEqual(['remote~peer_C~demo'])
    expect(disabled(render('navigate'))).toEqual([])
    const page = renderToStaticMarkup(createElement(NoThreadsPage, { project: project('C', '3333', change) }))
    expect(page).toMatch(/<button[^>]*disabled=""/)
    expect(page).not.toContain('/new/')
    expect(page).toContain('>BEEF-FACE-DA7A-3333<')
    expect(page).toContain('>Digital Production Studio - Editing Workstation<')
    expect(draft).toContain('>BEEF-FACE-DA7A-2222<')
    expect(draft).toContain('>BEEF-FACE-DA7A-3333<')
    expect(draft).toContain('>Demo 01<')
  })

  it('新一代授权可新开，原历史仍不可发送', async () => {
    const render = await loadChoices({ generation: 2, closedThreads: ['saved'] })
    expect(disabled(render('draft'))).toEqual([])
    const page = renderToStaticMarkup(
      createElement(NoThreadsPage, { project: project('C', '3333', { generation: 2 }) }),
    )
    expect(page).toContain('href="/new/remote~peer_C~demo"')
    expect(projectSendGrant('remote~peer_C~demo', 'saved')).toBeNull()
  })
})
