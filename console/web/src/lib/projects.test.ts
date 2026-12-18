import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ProjectList } from '../../../shared/api'
import { api } from './api'
import {
  projectDraftGrant,
  projectListSnapshot,
  projectPresence,
  projectSendGrant,
  recordProjectSeen,
  refreshProjectList,
} from './projects'

vi.mock('./api', () => ({ api: vi.fn() }))

afterEach(() => {
  vi.mocked(api).mockReset()
})

const ID = 'prj_01M7S3V22D1TKTMM4EH8YBJR4A'

function listOf(...ids: string[]): ProjectList {
  return {
    projects: ids.map((id) => ({ id, name: id, title: null, dir: `/work/${id}`, openedAt: null, problem: null })),
    home: '/home/me',
    newProjectsDir: '/home/me/Projects/dfs',
  }
}

describe('projectPresence', () => {
  it('列表里有就是在', () => {
    expect(projectPresence(listOf(ID), ID, null)).toBe('listed')
  })

  it('列表还没读到、或读到的不是这次查过的，先查一遍再说', () => {
    expect(projectPresence(null, ID, null)).toBe('checking')
    expect(projectPresence(listOf(), ID, null)).toBe('checking')
    expect(projectPresence(listOf(), ID, 'prj_other')).toBe('checking')
  })

  it('为它重新读过列表还是没有，才算没有这个项目', () => {
    expect(projectPresence(listOf(), ID, ID)).toBe('missing')
  })
})

describe('直连会话的发送条件', () => {
  const project = 'remote~peer_first~p'
  const other = 'remote~peer_second~p'
  const current = () => projectSendGrant(project, 't')
  type Remote = NonNullable<ProjectList['projects'][number]['remote']>
  async function refresh(change: Partial<Remote> = {}) {
    const list = listOf(project, other)
    for (const item of list.projects) {
      item.name = '同名工程'
      item.remote = {
        machine: '同名电脑',
        status: 'online',
        generation: 1,
        scopes: ['read'],
        ...(item.id === project ? change : {}),
      }
    }
    vi.mocked(api).mockResolvedValueOnce(list)
    await refreshProjectList()
  }

  it('连续有效才保留暂存，同名关系、本机和委托各走各的入口', async () => {
    await refresh()
    const grant = current()
    const unaffected = projectSendGrant(other, 't2')
    expect(grant).toBeTruthy()
    expect(unaffected).toBeTruthy()
    expect(unaffected).not.toBe(grant)
    await refresh({ closedThreads: ['closed'] })
    expect(current()).toBe(grant)
    expect(projectSendGrant(project, 'closed')).toBeNull()
    expect(projectDraftGrant(project)).toBe(grant)
    expect(projectSendGrant(project, 'thr_delegated_t')).toBeNull()
    expect(projectSendGrant('remote~thr_delegated_t~p', 't')).toBeNull()
    await refresh({ status: 'offline' })
    expect(current()).toBeNull()
    expect(projectSendGrant(project, null)).toBeNull()
    expect(projectSendGrant(other, 't2')).toBe(unaffected)
    expect(projectSendGrant(ID, 'local')).toBe('local')
    await refresh()
    expect(current()).toBeTruthy()
    expect(current()).not.toBe(grant)
    const recovered = current()
    await refresh({ generation: 2 })
    expect(current()).toBeTruthy()
    expect(current()).not.toBe(recovered)
  })

  it.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])('不使用无效代次 %s 认领远程卡片', async (generation) => {
    await refresh({ generation })
    expect(current()).toBeNull()
  })

  it('可新开要求项目仍在清单内且正常，远程授权变化只影响对应电脑', async () => {
    const list = listOf(ID, project, other)
    const remote = { machine: '同名电脑', status: 'online', generation: 1, scopes: ['read'] } satisfies Remote
    list.projects[1].remote = { ...remote, scopes: ['edit'] }
    list.projects[2].remote = remote
    vi.mocked(api).mockResolvedValueOnce(list)
    await refreshProjectList()
    expect(projectDraftGrant(ID)).toBe('local')
    expect(projectDraftGrant(project)).toBeNull()
    expect(projectDraftGrant(other)).toBeTruthy()
    const broken = listOf(ID)
    broken.projects[0].problem = '目录不存在'
    vi.mocked(api).mockResolvedValueOnce(broken)
    await refreshProjectList()
    expect(projectDraftGrant(ID)).toBeNull()
    expect(projectDraftGrant(other)).toBeNull()
  })

  it('清单缺失、不可读、未核对、撤权、到期或查询失败时暂停，恢复后不沿用旧的发送许可', async () => {
    for (const status of ['unconfirmed', 'revoked', 'expired'] as const) {
      await refresh({ status })
      expect(current()).toBeNull()
    }
    await refresh({ scopes: [] })
    expect(current()).toBeNull()
    await refresh({ generation: undefined })
    expect(current()).toBeNull()
    await refresh()
    const before = current()
    vi.mocked(api).mockRejectedValueOnce(new Error('offline'))
    await expect(refreshProjectList()).rejects.toThrow('offline')
    expect(current()).toBeNull()
    await refresh()
    expect(current()).not.toBe(before)
    vi.mocked(api).mockResolvedValueOnce(listOf(other))
    await refreshProjectList()
    expect(current()).toBeNull()
  })
})

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}

function openedList(openedAt: number): ProjectList {
  const list = listOf(ID)
  return { ...list, projects: list.projects.map((project) => ({ ...project, openedAt })) }
}

describe('离开项目后回到全部项目', () => {
  it('等"最近打开"记下了才取列表', async () => {
    const seen = deferred<{ ok: true }>()
    const calls: string[] = []
    vi.mocked(api).mockImplementation((path: string) => {
      calls.push(path)
      return (path.endsWith('/seen') ? seen.promise : Promise.resolve(openedList(2))) as Promise<never>
    })
    void recordProjectSeen(ID)
    const refreshed = refreshProjectList()
    await Promise.resolve()
    expect(calls).toEqual([`/api/projects/${ID}/seen`])
    seen.resolve({ ok: true })
    expect((await refreshed).projects[0].openedAt).toBe(2)
    expect(calls).toEqual([`/api/projects/${ID}/seen`, '/api/projects'])
  })

  it('没记下也照样取列表', async () => {
    vi.mocked(api).mockImplementation(
      (path: string) =>
        (path.endsWith('/seen')
          ? Promise.reject(new Error('项目列表里没有这个项目'))
          : Promise.resolve(openedList(3))) as Promise<never>,
    )
    void recordProjectSeen(ID)
    expect((await refreshProjectList()).projects[0].openedAt).toBe(3)
  })

  it('先发的请求后回来，不盖掉后发的', async () => {
    const older = deferred<ProjectList>()
    const newer = deferred<ProjectList>()
    const replies = [older, newer]
    vi.mocked(api).mockImplementation(() => replies.shift()?.promise as Promise<never>)
    const first = refreshProjectList()
    const second = refreshProjectList()
    await vi.waitFor(() => expect(api).toHaveBeenCalledTimes(2))
    newer.resolve(openedList(20))
    await second
    older.resolve(openedList(10))
    await first
    expect(projectListSnapshot()?.projects[0].openedAt).toBe(20)
  })
})
