import { UPLOAD_GRANT_HEADER, UPLOAD_OFFSET_HEADER } from '@dfs/contracts'
import { formatPageApi, PAGE_API_HEADER } from '@dfs/contracts/page-version'
import { parseUploadTarget } from '@dfs/contracts/uploads'
import { Hono } from 'hono'
import { describe, expect, it, vi } from 'vitest'
import { type RemoteProjectView, remoteProjectId } from '../../shared/api.ts'
import { CONSOLE_API_VERSION } from '../../shared/build.ts'
import type { AppEnv } from '../app.ts'
import { checkUploadGrant, fencedJson } from './assets-relay.ts'
import { mountAssetsRelayRoutes } from './assets-route.ts'

function relay(direct = false) {
  const project = {
    peerId: 'peer',
    projectId: 'prj_1',
    peerName: 'peer',
    generation: 2,
    status: 'online',
    scopes: ['read', 'edit'],
  } as RemoteProjectView
  const app = new Hono<AppEnv>().basePath('/api')
  const call = vi.fn(async (_peer: string, _project: string, _op: string, args: Record<string, unknown>) => ({
    token: 'ticket',
    status: 200,
    body: { ok: true, session: { offset: Buffer.from(String(args.data ?? ''), 'base64').length } },
  }))
  mountAssetsRelayRoutes(app, {
    projects: () => [project],
    call,
    direct: () => (direct ? { origins: ['https://project.invalid'], fingerprint: 'fp', name: 'peer' } : null),
  })
  const send = (path: string, generation?: string) => {
    const patch = path === 'uploads/upl_1'
    const cancel = path === 'upload-batches/b1/items/upl_1'
    const req = new Request(
      'http://test/api/remote/projects/' +
        encodeURIComponent(remoteProjectId(project.peerId, project.projectId)) +
        '/assets/api/' +
        path,
      {
        method: patch ? 'PATCH' : cancel ? 'DELETE' : 'POST',
        headers: { [UPLOAD_OFFSET_HEADER]: '0', ...(generation ? { [UPLOAD_GRANT_HEADER]: generation } : {}) },
        body: patch ? new Uint8Array(192 * 1024) : '{}',
      },
    )
    return { req, result: Promise.resolve(app.fetch(req, { device: null, onHost: true })).then((r) => r.json()) }
  }
  const route = async (version?: number) => {
    const id = remoteProjectId(project.peerId, project.projectId)
    const headers = version === undefined ? {} : { [PAGE_API_HEADER]: formatPageApi({ console: version }) }
    const response = await app.request(
      `/api/remote/projects/${encodeURIComponent(id)}/upload-route`,
      { headers },
      { device: null, onHost: false },
    )
    return response.json()
  }
  return { call, send, route }
}

describe('中转按任务的原授权处理每次请求', () => {
  it('旧页面拿不到新直传票，当前页面仍可直传', async () => {
    const { route, call } = relay(true)
    await expect(route()).resolves.toMatchObject({ direct: null, generation: 2 })
    await expect(route(2)).resolves.toMatchObject({ direct: null, generation: 2 })
    expect(call).not.toHaveBeenCalled()
    await expect(route(CONSOLE_API_VERSION)).resolves.toMatchObject({
      direct: { bases: ['https://project.invalid/api/remote/direct/ticket/'] },
    })
    expect(call).toHaveBeenCalledTimes(1)
  })

  it('批次保存原代次，项目取工作台核对的项目，恢复时仍能核对原代次', () => {
    const target = {
      kind: 'thread-selection',
      projectId: 'remote~peer~prj_1',
      title: null,
      threadKey: 't',
      grantGeneration: 7,
      selectionIds: ['a'.repeat(32)],
    }
    const result = fencedJson(
      'create',
      { target, items: [{}] },
      { projectId: 'prj_1', peerId: 'peer', peerName: 'peer', device: 'tab' },
    ) as { target: unknown }
    expect(result.target).toEqual({ ...target, projectId: 'prj_1' })
    expect(parseUploadTarget(result.target)).toEqual({ ...target, kind: 'thread', projectId: 'prj_1' })
  })

  it('普通选择核对代次和件数，旧普通目标不能转交，委托仍可登记', () => {
    const context = { projectId: 'prj_1', peerId: 'peer', peerName: 'peer', device: 'tab' }
    const target = { kind: 'thread', projectId: 'remote~peer~prj_1', grantGeneration: 2, threadKey: 't', title: null }
    const selected = { ...target, kind: 'thread-selection', selectionIds: ['a'.repeat(32)] }
    expect(() => checkUploadGrant('create', { target: selected }, 2)).not.toThrow()
    expect(() => checkUploadGrant('create', { target: selected }, 3)).toThrow()
    expect(() => checkUploadGrant('create', { target: { ...selected, grantGeneration: undefined } }, 2)).toThrow()
    expect(() => fencedJson('create', { target, items: [{}] }, context)).toThrow(/刷新|refresh/)
    expect(() => fencedJson('create', { target: selected, items: [{}, {}] }, context)).toThrow()
    const delegated = { ...target, threadKey: 'thr_delegated_t:stamp:draft' }
    expect(fencedJson('create', { target: delegated, items: [{}] }, context)).toMatchObject({
      target: { ...delegated, projectId: 'prj_1' },
    })
  })

  it.each([
    'upload-batches/b1/items/upl_1',
    'upload-batches/b1/resume',
    'uploads/upl_1/resume',
    'uploads/upl_1',
    'uploads/upl_1/precheck',
    'upload-batches/b1/claim',
    'upload-batches/b1/items',
  ])('%s 已换代或缺失时不读取负载', async (path) => {
    const { call, send } = relay()
    for (const generation of ['1', undefined]) {
      const { req, result } = send(path, generation)
      await expect(result).resolves.toMatchObject({ refused: true, code: 'stale-generation' })
      expect(req.bodyUsed).toBe(false)
    }
    expect(call).not.toHaveBeenCalled()
    await expect(send(path, '2').result).resolves.toMatchObject({ ok: true })
    expect(call).toHaveBeenCalledTimes(1)
    expect(call.mock.calls[0]?.[3]?.path).toBe(`api/${path}`)
  })
})
