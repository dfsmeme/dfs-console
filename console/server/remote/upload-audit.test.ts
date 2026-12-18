import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import { ambientLanguage, newProjectId, setAmbientLanguage, UPLOAD_GRANT_HEADER } from '@dfs/contracts'
import { Hono } from 'hono'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import type { AppEnv } from '../app.ts'
import { remoteCopy } from '../copy/remote.ts'
import { openDatabase } from '../db.ts'
import { DIRECT_PREFIX, DirectTickets, type RelayReply } from './assets-relay.ts'
import { RemoteError } from './files.ts'
import { RemoteGrantee } from './grantee.ts'
import { RemoteGrantor } from './grantor.ts'
import { mountRemoteRoutes } from './service.ts'
import { RemoteStore } from './store.ts'

const initial = ambientLanguage()
afterEach(() => setAmbientLanguage(initial))

const path = 'api/upload-batches/b1/items/upl_1'

function setup(kind: string) {
  const db = openDatabase(':memory:')
  onTestFinished(() => db.close())
  const store = new RemoteStore(db)
  const { id: peerId } = store.saveRelationship({ publicKey: 'peer', name: 'A', epoch: 'first', address: null })
  store.confirmRelationship(peerId)
  const projectId = newProjectId()
  const { generation } = store.setGrant(peerId, {
    projectIds: [projectId],
    scopes: ['read', 'edit'],
    expiresAt: Date.now() + 60_000,
  })
  const deps = {
    store,
    identity: { publicKey: 'C', fingerprint: 'C', sign: vi.fn() },
    name: () => 'C',
    publish: vi.fn(),
  }
  const grantee = new RemoteGrantee(deps)
  const tickets = new DirectTickets()
  const call = vi.fn<() => Promise<RelayReply>>()
  const grantor = new RemoteGrantor({
    ...deps,
    grantee,
    tickets,
    projects: { list: () => [], resolve: () => ({ id: projectId, name: 'test', dir: '/project' }) },
    assetsRelay: { call, stream: vi.fn() },
  })
  const app = new Hono<AppEnv>()
  mountRemoteRoutes(app, { ...deps, grantee, grantor })
  const csv = async () => (await app.request('/remote/audit?format=csv', {}, { device: null, onHost: true })).text()
  const cancel = async () => {
    if (kind === 'assets.upload') {
      const reply = await grantee.links.host?.answer(
        peerId,
        { t: 'req', id: '1', op: kind, projectId, generation, session: null, args: { method: 'DELETE', path } },
        new AbortController().signal,
      )
      return reply?.t === 'res' && reply.ok ? reply.result : reply
    }
    const { token } = tickets.issue({ peerId, projectId, generation, device: 'device' })
    const req = Readable.from([]) as IncomingMessage
    req.method = 'DELETE'
    req.headers = { [UPLOAD_GRANT_HEADER]: String(generation) }
    const res = { writeHead: vi.fn(), end: vi.fn() }
    await grantor.direct(req, res as unknown as ServerResponse, `${DIRECT_PREFIX}${token}/${path}`, '')
    return { status: res.writeHead.mock.calls[0][0], body: JSON.parse(res.end.mock.calls[0][0]) }
  }
  return { call, cancel, store, csv }
}

describe.each(['assets.upload', 'assets.direct'])('%s 单件取消的项目操作记录', (kind) => {
  it.each([
    ['zh', true, '已取消上传'],
    ['zh', false, '未取消任何上传'],
    ['en', true, 'Upload cancelled'],
    ['en', false, 'No uploads cancelled'],
  ] as const)('%s 请求已处理，cancelled=%s，列表和导出都记下实际结果', async (language, cancelled, detail) => {
    setAmbientLanguage(language)
    const { call, cancel, store, csv } = setup(kind)
    const reply = { status: 200, body: { ok: true, cancelled } }
    call.mockResolvedValue(reply)
    expect(await cancel()).toEqual(reply)
    expect(store.auditLog()).toMatchObject([{ kind, ok: true, detail }])
    const [head, row] = (await csv()).split('\n')
    expect(head).toBe('id,at,initiator,initiator_id,agent,agent_id,generation,session,kind,project,target,ok,detail')
    expect(row.split(',')).toHaveLength(13)
    expect(row.split(',').slice(-2)).toEqual(['true', detail])
  })

  it('没有取消结果时不推断，HTTP 和业务失败仍记失败', async () => {
    const { call, cancel, store } = setup(kind)
    for (const reply of [
      { status: 200, body: { ok: true } },
      { status: 404, body: { error: 'missing' } },
      { status: 200, body: { ok: false } },
    ]) {
      call.mockResolvedValueOnce(reply)
      expect(await cancel()).toEqual(reply)
    }
    expect(store.auditLog()).toMatchObject([
      { ok: false, detail: null },
      { ok: false, detail: null },
      { ok: true, detail: null },
    ])
  })

  it.each([true, false])('执行前失败保留原因，执行后未送达保留 cancelled=%s 和原因', async (cancelled) => {
    setAmbientLanguage('zh')
    const { call, cancel, store, csv } = setup(kind)
    call.mockRejectedValueOnce(new RemoteError('failed', 'before'))
    await cancel()
    call.mockImplementationOnce(async () => {
      vi.spyOn(store, 'grant').mockImplementationOnce(() => {
        throw new RemoteError('failed', 'after')
      })
      return { status: 200, body: { ok: true, cancelled } }
    })
    await cancel()
    const [withheld, failed] = store.auditLog()
    expect(failed).toMatchObject({ ok: false, detail: 'before' })
    expect(withheld.ok).toBe(true)
    expect(withheld.detail).toContain(remoteCopy.zh.undelivered('after'))
    expect(withheld.detail).toContain(cancelled ? '已取消上传' : '未取消任何上传')
    const [, withheldRow, failedRow] = (await csv()).split('\n')
    expect(withheldRow.split(',').slice(-2)).toEqual(['true', withheld.detail])
    expect(failedRow.split(',').slice(-2)).toEqual(['false', 'before'])
  })
})
