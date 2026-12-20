import { PROJECT_DELETE_HEADER, type ProjectDeleteRequest } from '@dfs/contracts'
import { cleanTempDirs, PROJECT_ID, tempDir } from '@dfs/plugin-server/testing'
import { afterEach, describe, expect, it } from 'vitest'
import { DB_FILE, openDatabase, Store } from './db.ts'
import { OTHER_PROJECT, shotListProjectDelete } from './project-delete.ts'
import { agent, HUB, setup } from './testing.ts'

afterEach(cleanTempDirs)

const OTHER = 'prj_01JBQ7Z8J3X6V2M4N5P6Q7R8SA'
const request = (action: ProjectDeleteRequest['action'], projectId = PROJECT_ID) =>
  ({ projectId, action }) as ProjectDeleteRequest

describe('删除项目时镜头表这边', () => {
  it('列出几个镜头，删掉以后重新打开也没有（连历史和撤销记录），别的项目不动', async () => {
    const db = openDatabase(`${tempDir()}/${DB_FILE}`)
    const s = await setup({ db })
    await agent(s, [structuredClone(HUB)], { threadId: 't1', turnId: 'u1' })
    const other = await setup({ db, projectId: OTHER })
    await agent(other, [structuredClone(HUB)])

    const checked = s.service.projectDelete(request('check'))
    expect(checked.blocked).toBeNull()
    expect(checked.deletes.map((item) => item.text)).toEqual(['2 个镜头'])

    expect(s.service.projectDelete(request('apply'))).toMatchObject({ failures: [], deletes: checked.deletes })
    expect(s.service.list.shots).toEqual([])
    const reopened = await setup({ db })
    expect(reopened.service.list.shots).toEqual([])
    expect(reopened.service.projectDelete(request('check')).deletes).toEqual([])
    const store = new Store(db, PROJECT_ID)
    expect(store.versionCounts().size).toBe(0)
    expect(store.turn('u1')).toBeNull()
    expect((await setup({ db, projectId: OTHER })).service.list.shots).toHaveLength(2)
  })

  it('别的项目的请求不理', async () => {
    const s = await setup()
    await agent(s, [structuredClone(HUB)])
    expect(s.service.projectDelete(request('apply', OTHER)).blocked).toBe(OTHER_PROJECT())
    expect(s.service.list.shots).toHaveLength(2)
  })

  it('不打开项目目录、只按项目 ID 也能列出和删掉', async () => {
    const db = openDatabase(`${tempDir()}/${DB_FILE}`)
    await agent(await setup({ db }), [structuredClone(HUB)])
    const store = new Store(db, PROJECT_ID)
    const checked = shotListProjectDelete(store, PROJECT_ID, request('check'))
    expect(checked.deletes[0]?.text).toBe('2 个镜头')
    expect(shotListProjectDelete(store, PROJECT_ID, request('apply', OTHER)).blocked).toBe(OTHER_PROJECT())
    expect(shotListProjectDelete(store, PROJECT_ID, request('apply'))).toEqual({ ...checked, failures: [] })
    expect(store.load()).toBeNull()
    expect(shotListProjectDelete(store, PROJECT_ID, request('check')).deletes).toEqual([])
  })

  it('只认工作台直接来的请求', async () => {
    const s = await setup()
    const call = (headers: Record<string, string>) =>
      s.app.fetch(
        new Request('http://127.0.0.1/api/project-delete', {
          method: 'POST',
          headers,
          body: JSON.stringify(request('check')),
        }),
      )
    const denied = await call({})
    expect(denied.status).toBe(403)
    expect(await denied.json()).toEqual({ error: '只有工作台删除项目时能调这个接口' })
    expect((await call({ [PROJECT_DELETE_HEADER]: '1' })).status).toBe(200)
  })
})
