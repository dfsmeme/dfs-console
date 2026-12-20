import { PROJECT_DELETE_HEADER, type ProjectDeleteRequest } from '@dfs/contracts'
import { cleanTempDirs, PROJECT_ID, tempDir } from '@dfs/plugin-server/testing'
import { afterEach, describe, expect, it } from 'vitest'
import { DB_FILE, openDatabase, Store } from './db.ts'
import { OTHER_PROJECT, storyboardProjectDelete } from './project-delete.ts'
import { agent, HUB, setup } from './testing.ts'

afterEach(cleanTempDirs)

const OTHER = 'prj_01JBQ7Z8J3X6V2M4N5P6Q7R8SA'
const request = (action: ProjectDeleteRequest['action'], projectId = PROJECT_ID) =>
  ({ projectId, action }) as ProjectDeleteRequest

describe('删除项目时分镜这边', () => {
  it('只列分镜几条，删掉以后重新打开也没有（连历史和撤销记录），别的项目不动', () => {
    const db = openDatabase(`${tempDir()}/${DB_FILE}`)
    const s = setup({ db })
    agent(s, [structuredClone(HUB)], { threadId: 't1', turnId: 'u1' })
    const other = setup({ db, projectId: OTHER })
    const used = (id: string) => db.prepare('SELECT count(*) AS n FROM used_ids WHERE project_id = ?').get(id)
    agent(other, [structuredClone(HUB)])

    const checked = s.service.projectDelete(request('check'))
    expect(checked.blocked).toBeNull()
    expect(checked.deletes).toHaveLength(1)
    expect(checked.deletes[0]?.text).toBe('2 个分镜')
    expect(setup({ db }).service.board.panels).toHaveLength(2)

    expect(s.service.projectDelete(request('apply'))).toMatchObject({ failures: [], deletes: checked.deletes })
    expect(s.service.board.panels).toEqual([])
    const reopened = setup({ db })
    expect(reopened.service.board.panels).toEqual([])
    expect(reopened.service.projectDelete(request('check')).deletes).toEqual([])
    expect(new Store(db, PROJECT_ID).stored()).toEqual({ boards: 0, versions: 0, turns: 0 })
    expect(setup({ db, projectId: OTHER }).service.board.panels).toHaveLength(2)
    expect(used(PROJECT_ID)).toEqual({ n: 0 })
    expect(used(OTHER)).not.toEqual({ n: 0 })
  })

  it('别的项目的请求不理', () => {
    const s = setup()
    agent(s, [structuredClone(HUB)])
    expect(s.service.projectDelete(request('apply', OTHER)).blocked).toBe(OTHER_PROJECT())
    expect(s.service.board.panels).toHaveLength(2)
  })

  it('不打开项目目录、只按项目 ID 也能列出和删掉', () => {
    const db = openDatabase(`${tempDir()}/${DB_FILE}`)
    agent(setup({ db }), [structuredClone(HUB)])
    const store = new Store(db, PROJECT_ID)
    const checked = storyboardProjectDelete(store, PROJECT_ID, request('check'))
    expect(checked.deletes[0]?.text).toMatch(/^2 个分镜/)
    expect(storyboardProjectDelete(store, PROJECT_ID, request('apply', OTHER)).blocked).toBe(OTHER_PROJECT())
    expect(storyboardProjectDelete(store, PROJECT_ID, request('apply'))).toEqual({ ...checked, failures: [] })
    expect(store.stored()).toEqual({ boards: 0, versions: 0, turns: 0 })
    expect(storyboardProjectDelete(store, PROJECT_ID, request('check')).deletes).toEqual([])
  })

  it('只认工作台直接来的请求', async () => {
    const s = setup()
    const call = (headers: Record<string, string>) =>
      s.app.fetch(
        new Request('http://127.0.0.1:4730/api/project-delete', {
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
