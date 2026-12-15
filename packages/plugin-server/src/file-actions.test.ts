import type { FileActionJob } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import { type FileActionSource, fileActionsRoute } from './file-actions.ts'

const job: FileActionJob = { id: 'j1', ended: false, tone: 'info', title: '正在收', lines: [] }

const source: FileActionSource = {
  state: async (_project, paths) => ({ enabled: paths.length > 1, label: null, reason: null, job: null }),
  run: async () => {
    throw new Error('没有这个项目')
  },
  progress: (_project, id) => (id === job.id ? job : null),
  stop: () => ({ ...job, ended: true }),
}

async function ask(body: unknown) {
  const res = await fileActionsRoute({ save: source })({ req: { json: async () => body } })
  return { status: res.status, body: await res.json() }
}

describe('文件菜单项的接口', () => {
  it('四种请求各回各的，出错写进 error', async () => {
    const projectId = 'prj_1'
    const empty = { state: null, job: null, error: null }
    expect(await ask({ projectId, call: { action: 'state', id: 'save', paths: ['a', 'b'] } })).toEqual({
      status: 200,
      body: { ...empty, state: { enabled: true, label: null, reason: null, job: null } },
    })
    expect((await ask({ projectId, call: { action: 'run', id: 'save', paths: ['a'] } })).body).toEqual({
      ...empty,
      error: '没有这个项目',
    })
    expect((await ask({ projectId, call: { action: 'progress', id: 'save', job: 'j1' } })).body.job).toEqual(job)
    expect((await ask({ projectId, call: { action: 'progress', id: 'save', job: 'gone' } })).body).toEqual(empty)
    expect((await ask({ projectId, call: { action: 'stop', id: 'save', job: 'j1' } })).body.job.ended).toBe(true)
  })

  it('不认识的菜单项、格式不对的请求拒绝', async () => {
    const call = { action: 'state', id: 'other', paths: ['a'] }
    expect((await ask({ projectId: 'prj_1', call })).status).toBe(404)
    expect((await ask({ projectId: 'prj_1', call: { ...call, id: 'constructor' } })).status).toBe(404)
    expect((await ask({ projectId: 'prj_1', call: { ...call, paths: [] } })).status).toBe(400)
    expect((await ask(null)).status).toBe(400)
  })
})
