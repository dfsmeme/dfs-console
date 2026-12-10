import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ProjectList } from '../../../shared/api'
import { api } from './api'
import { projectListSnapshot, projectPresence, recordProjectSeen, refreshProjectList } from './projects'

vi.mock('./api', () => ({ api: vi.fn() }))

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
  afterEach(() => {
    vi.mocked(api).mockReset()
  })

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
