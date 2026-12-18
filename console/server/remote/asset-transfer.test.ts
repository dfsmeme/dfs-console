import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { peerMachineOf, peerScopeOf, type UploadSession } from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AssetTransferView } from '../../shared/api.ts'
import { remoteBridgeText } from '../agent-text/remote/bridge.ts'
import { tempDir, until, writeText } from '../testing.ts'
import { reportedTransfers, Transfers } from '../transfers.ts'
import { AssetShipper, assetRefsIn, rewriteAssetRefs } from './asset-transfer.ts'
import { DirectTickets, directUploadOrigins, fencedJson, relayDevice, relayRoute } from './assets-relay.ts'
import { RemoteError } from './files.ts'

const LOCAL = 'ast_01ARZ3NDEKTSV4RRFFQ69G5FAV'
const THERE = 'ast_01BX5ZZKBKACTAV9WEVGEMMVRZ'
const PEER = 'peer2'
const KEY = { peerId: PEER, projectId: 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV' }

describe('素材引用（0210）', () => {
  it('分出这台的、项目那台的和第三台的；改写时项目那台的去掉前缀，传过去的换成那台的 ID', () => {
    const args = { panel: 'p1', material: { asset: LOCAL }, list: [`remote~${PEER}~${THERE}`, `remote~other~${THERE}`] }
    const found = assetRefsIn(args, PEER)
    expect([...found.local]).toEqual([LOCAL])
    expect([...found.here]).toEqual([THERE])
    expect([...found.elsewhere]).toEqual([`remote~other~${THERE}`])
    const shipped = new Map([[LOCAL, 'ast_01CX5ZZKBKACTAV9WEVGEMMVRZ']])
    expect(rewriteAssetRefs(args, PEER, shipped)).toEqual({
      panel: 'p1',
      material: { asset: 'ast_01CX5ZZKBKACTAV9WEVGEMMVRZ' },
      list: [THERE, `remote~other~${THERE}`],
    })
  })
})

describe('中转和直传的边界（0210）', () => {
  const context = {
    projectId: KEY.projectId,
    peerId: 'host1',
    peerName: '主机',
    device: relayDevice('host1', KEY.projectId, 1, 'dev'),
  }

  it('只放行上传和卡片这几条路，别的素材库接口一律不认', () => {
    expect(relayRoute('DELETE', 'api/upload-batches/b1/items/upl_1')).toBe('item-delete')
    expect(relayRoute('DELETE', 'api/uploads/upl_1')).toBeNull()
    expect(relayRoute('DELETE', 'api/upload-batches//items/upl_1')).toBeNull()
    expect(relayRoute('POST', 'api/upload-batches')).toBe('create')
    expect(relayRoute('PATCH', 'api/uploads/upl_1')).toBe('patch')
    expect(relayRoute('GET', `api/assets/${THERE}/card`)).toBe('card')
    expect(relayRoute('DELETE', `api/assets/${THERE}`)).toBeNull()
    expect(relayRoute('GET', 'api/assets')).toBeNull()
    expect(relayRoute('POST', 'api/upload-batches/clear')).toBeNull()
    expect(relayRoute('GET', 'api/uploads/../assets')).toBeNull()
    expect(relayDevice('host1', KEY.projectId, 1, 'a b/c')).toBe(`peer:host1~${KEY.projectId}~1:link`)
  })

  it('设备可以换，机器归属不变，授权代次不同不能接着传', () => {
    const scope = peerScopeOf(context.device)
    expect(scope).toBe(peerScopeOf(relayDevice('host1', KEY.projectId, 1, 'other')))
    expect(scope).not.toBe(peerScopeOf(relayDevice('host1', KEY.projectId, 2, 'dev')))
    expect(peerMachineOf(scope ?? '')).toBe('host1')
  })

  it('建批次时项目钉死在授权的项目，来源机器和名字用连接上的，不信请求里写的', () => {
    const body = fencedJson(
      'create',
      {
        target: { kind: 'library', projectId: 'prj_other' },
        projectId: 'prj_other',
        backend: 'desktop',
        items: [
          { name: 'a.mp3', size: 3, origin: { machine: 'forged', name: '假的', assetId: LOCAL } },
          { name: 'b.mp3', size: 3 },
        ],
      },
      context,
    ) as { projectId: string; backend: string; target: { projectId: string }; items: { origin?: unknown }[] }
    expect(body.projectId).toBe(KEY.projectId)
    expect(body.target.projectId).toBe(KEY.projectId)
    expect(body.backend).toBe('browser')
    expect(body.items[0]?.origin).toEqual({ machine: 'host1', name: '主机', assetId: LOCAL })
    expect(body.items[1]?.origin).toBeUndefined()
    expect(() => fencedJson('create', { items: [] }, context)).toThrow(RemoteError)
  })

  it('直传票据到期、对方被忘掉就失效；直传只给加密的和本机的地址', () => {
    let clock = 0
    const tickets = new DirectTickets(() => clock)
    const one = tickets.issue({ peerId: 'host1', projectId: KEY.projectId, device: 'peer:host1:d', generation: 2 })
    const two = tickets.issue({ peerId: 'host2', projectId: KEY.projectId, device: 'peer:host2:d', generation: 1 })
    expect(tickets.resolve(one.token)?.generation).toBe(2)
    tickets.forgetPeer('host1')
    expect(tickets.resolve(one.token)).toBeNull()
    clock = one.expiresAt
    expect(tickets.resolve(two.token)).toBeNull()
    expect(tickets.resolve('nope')).toBeNull()
    expect(
      directUploadOrigins([
        { kind: 'lan', url: 'http://192.168.1.5:9012/', state: 'ok' },
        { kind: 'local', url: 'http://127.0.0.1:9012/', state: 'ok' },
        { kind: 'tailnet', url: 'https://box.tail.ts.net/', state: 'ok' },
        { kind: 'tailnet-direct', url: null, state: 'ok' },
      ] as never),
    ).toEqual(['https://box.tail.ts.net', 'http://127.0.0.1:9012'])
  })
})

interface FakeItem extends UploadSession {
  hash: string | null
  data: Buffer
  origin: unknown
}

function fakeLibrary(existing: Map<string, string> = new Map()) {
  const items = new Map<string, FakeItem>()
  const calls: { method: string; path: string; offset?: number }[] = []
  let generation = 1
  let online = true
  let dropAfterPatches = Number.POSITIVE_INFINITY
  let patches = 0
  let tamper = false
  const session = (item: FakeItem): UploadSession => {
    const { hash: _h, data: _d, origin: _o, ...rest } = item
    return { ...rest }
  }
  const call = async (_peer: string, _project: string, op: string, args: Record<string, unknown>) => {
    expect(op).toBe('assets.upload')
    if (!online) throw new RemoteError('offline', 'offline')
    const method = args.method as string
    const path = args.path as string
    calls.push({ method, path, ...(typeof args.offset === 'number' ? { offset: args.offset } : {}) })
    const id = path.split('/')[method === 'DELETE' ? 4 : 2] ?? ''
    if (method === 'POST' && path === 'api/upload-batches') {
      const input = (args.json as { items: { name: string; size: number; origin: unknown }[] }).items[0]
      const item: FakeItem = {
        id: `upl_${items.size + 1}`,
        batchId: 'b1',
        ordinal: 0,
        name: input?.name ?? '',
        size: input?.size ?? 0,
        lastModified: null,
        offset: 0,
        state: 'uploading',
        projectId: KEY.projectId,
        folderPath: null,
        assetId: null,
        duplicate: false,
        expired: false,
        error: null,
        sender: null,
        createdAt: 0,
        updatedAt: 0,
        hash: null,
        data: Buffer.alloc(0),
        origin: input?.origin,
      }
      items.set(item.id, item)
      return { status: 200, body: { ok: true, batch: { id: 'b1' }, items: [session(item)] } }
    }
    const item = items.get(id)
    if (!item) return { status: 404, body: { error: 'gone' } }
    if (path.endsWith('/precheck')) {
      item.hash = (args.json as { sha256: string }).sha256
      const have = existing.get(item.hash)
      if (have) Object.assign(item, { state: 'done', assetId: have, duplicate: true })
      return { status: 200, body: { session: session(item) } }
    }
    if (method === 'GET') return { status: 200, body: { session: session(item) } }
    if (method === 'PATCH') {
      if (args.offset !== item.offset)
        return { status: 409, body: { ok: false, reason: 'offset', session: session(item) } }
      patches++
      if (patches > dropAfterPatches) {
        dropAfterPatches = Number.POSITIVE_INFINITY
        online = false
        throw new RemoteError('offline', 'offline')
      }
      item.data = Buffer.concat([item.data, Buffer.from(args.data as string, 'base64')])
      item.offset = item.data.length
      if (item.offset === item.size) {
        const got = createHash('sha256')
          .update(tamper ? Buffer.concat([item.data, Buffer.from('x')]) : item.data)
          .digest('hex')
        if (got !== item.hash) Object.assign(item, { state: 'failed', error: '内容和哈希对不上' })
        else Object.assign(item, { state: 'done', assetId: 'ast_01DX5ZZKBKACTAV9WEVGEMMVRZ' })
      }
      return { status: 200, body: { ok: true, session: session(item) } }
    }
    return { status: 200, body: { ok: true } }
  }
  return {
    items,
    calls,
    grantee: {
      call: call as never,
      online: () => online,
      projects: () =>
        [
          { ...KEY, peerName: '剪辑电脑', status: online ? 'online' : 'offline', scopes: ['read', 'edit'], generation },
        ] as never,
    },
    regrant() {
      generation++
    },
    set online(value: boolean) {
      online = value
    },
    dropAfter(count: number) {
      dropAfterPatches = count
    },
    tamper() {
      tamper = true
    },
  }
}

describe('用上时把原件传到项目那台（0210）', () => {
  let dir: ReturnType<typeof tempDir>
  let file: string
  let content: Buffer
  let published: AssetTransferView[][]
  let transfers: Transfers

  beforeEach(() => {
    dir = tempDir('dfs-ship-test-')
    file = join(dir.dir, '12月14日(1).mp3')
    content = Buffer.from('0123456789'.repeat(10))
    writeText(file, content)
    published = []
    transfers = new Transfers((_thread, list) => published.push(list))
  })

  afterEach(() => dir.remove())

  const local = () => ({
    file: async (id: string) =>
      id === LOCAL
        ? {
            name: '12月14日(1).mp3',
            size: content.length,
            hash: createHash('sha256').update(content).digest('hex'),
            mimeType: 'audio/mpeg',
            path: file,
          }
        : null,
  })

  it('分块传完、按哈希核对，记下来源；进度在会话里看得到，传完就是成了', async () => {
    const library = fakeLibrary()
    const shipper = new AssetShipper({ grantee: library.grantee, local: local(), transfers, piece: 30 })
    const result = await shipper.ship(KEY, 'thr_1', LOCAL, 'zh')
    expect(result).toEqual({ ok: true, id: 'ast_01DX5ZZKBKACTAV9WEVGEMMVRZ' })
    const item = [...library.items.values()][0]
    expect(item?.data.equals(content)).toBe(true)
    expect(item?.origin).toEqual({ assetId: LOCAL })
    expect(library.calls.filter((call) => call.method === 'PATCH').map((call) => call.offset)).toEqual([0, 30, 60, 90])
    expect(published.at(-1)?.[0]).toMatchObject({ state: 'done', kind: 'machine', to: '剪辑电脑', bytes: 100 })
  })

  it('那台的库里已有同样内容：一个字节都不传，直接用那份', async () => {
    const hash = createHash('sha256').update(content).digest('hex')
    const library = fakeLibrary(new Map([[hash, THERE]]))
    const shipper = new AssetShipper({ grantee: library.grantee, local: local(), transfers })
    expect(await shipper.ship(KEY, 'thr_1', LOCAL, 'zh')).toEqual({ ok: true, id: THERE })
    expect(library.calls.some((call) => call.method === 'PATCH')).toBe(false)
  })

  it('传到一半断开：等连上后问那台收到了多少，从那里接着传，已到的字节不重传', async () => {
    const library = fakeLibrary()
    library.dropAfter(2)
    const shipper = new AssetShipper({ grantee: library.grantee, local: local(), transfers, piece: 30 })
    const pending = shipper.ship(KEY, 'thr_1', LOCAL, 'zh', 60_000)
    await new Promise((resolve) => setTimeout(resolve, 100))
    library.online = true
    expect(await pending).toEqual({ ok: true, id: 'ast_01DX5ZZKBKACTAV9WEVGEMMVRZ' })
    const offsets = library.calls.filter((call) => call.method === 'PATCH').map((call) => call.offset)
    expect(offsets).toEqual([0, 30, 60, 60, 90])
    expect(library.calls.some((call) => call.method === 'GET')).toBe(true)
    expect([...library.items.values()][0]?.data.equals(content)).toBe(true)
  })

  it('续传前已经收回再授权，旧任务不能借新代次续传或删除残片', async () => {
    const library = fakeLibrary()
    library.dropAfter(1)
    const shipper = new AssetShipper({ grantee: library.grantee, local: local(), transfers, piece: 30 })
    const pending = shipper.ship(KEY, 'thr_1', LOCAL, 'zh')
    await until(() => !library.grantee.online())
    const before = library.calls.length
    library.regrant()
    library.online = true
    await expect(pending).resolves.toMatchObject({ ok: false, kind: 'failed' })
    expect(library.calls).toHaveLength(before)
    expect([...library.items.values()][0]?.data.length).toBe(30)
    await expect(shipper.ship(KEY, 'thr_2', LOCAL, 'zh')).resolves.toMatchObject({ ok: true })
    expect(library.items.size).toBe(2)
  })

  it('一直连不上就失败并写明；核对不上也失败并删掉那台上的半截；都不留成功的结果', async () => {
    const offline = fakeLibrary()
    offline.dropAfter(1)
    const shipper = new AssetShipper({
      grantee: offline.grantee,
      local: local(),
      transfers,
      piece: 30,
      reconnectWaitMs: 50,
    })
    const result = await shipper.ship(KEY, 'thr_1', LOCAL, 'zh', 60_000)
    expect(result).toMatchObject({ ok: false, kind: 'failed' })
    expect(result.ok ? '' : 'error' in result ? result.error : '').toBe(
      remoteBridgeText.zh.shipOffline('12月14日(1).mp3', '剪辑电脑'),
    )
    const tampered = fakeLibrary()
    tampered.tamper()
    const again = new AssetShipper({ grantee: tampered.grantee, local: local(), transfers, piece: 30 })
    expect(await again.ship(KEY, 'thr_1', LOCAL, 'zh')).toMatchObject({ ok: false, kind: 'failed' })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(tampered.calls.at(-1)).toMatchObject({ method: 'DELETE', path: 'api/upload-batches/b1/items/upl_1' })
  })

  it('还没传完就先回"正在传"，再调同样的参数拿到同一份传输的结果；负责人停了就写明停了', async () => {
    const library = fakeLibrary()
    library.dropAfter(1)
    const shipper = new AssetShipper({ grantee: library.grantee, local: local(), transfers, piece: 30 })
    const first = await shipper.ship(KEY, 'thr_1', LOCAL, 'zh', 30)
    expect(first).toMatchObject({ ok: false, kind: 'pending', name: '12月14日(1).mp3', total: 100 })
    const running = transfers.list('thr_1').find((entry) => entry.state === 'running')
    expect(running).toBeDefined()
    expect(transfers.stop(running?.id ?? '')).toBe(true)
    const second = await shipper.ship(KEY, 'thr_1', LOCAL, 'zh', 5000)
    expect(second).toEqual({
      ok: false,
      kind: 'failed',
      name: '12月14日(1).mp3',
      error: remoteBridgeText.zh.shipStopped('12月14日(1).mp3'),
    })
    expect(transfers.list('thr_1').at(-1)?.state).toBe('stopped')
    expect(library.items.size).toBe(1)
  })

  it('这台的库里没有这个素材：不传，写明', async () => {
    const library = fakeLibrary()
    const shipper = new AssetShipper({ grantee: library.grantee, local: local(), transfers })
    expect(await shipper.ship(KEY, 'thr_1', THERE, 'zh')).toMatchObject({
      ok: false,
      error: remoteBridgeText.zh.noLocalAsset(THERE),
    })
    expect(library.calls).toEqual([])
  })
})

describe('插件报来的传输（0210 本机加进项目）', () => {
  it('同一套显示：开始、进度、停止经回复传回；别的插件拿不到这份；不再报就算失败', async () => {
    const published: AssetTransferView[][] = []
    const transfers = new Transfers((_thread, list) => published.push(list))
    const report = reportedTransfers(transfers, 30)
    const base = { threadId: 'thr_1', name: 'a.mp4', total: 100, error: null }
    const started = report('editor\u0000prj_1', { ...base, bytes: 10, state: 'running' })
    expect(started).toMatchObject({ stop: false })
    expect(transfers.list('thr_1')[0]).toMatchObject({ kind: 'project', bytes: 10, state: 'running' })
    expect(report('assets\u0000', { ...base, id: started?.id, bytes: 20, state: 'running' })).toBeNull()
    transfers.stop(started?.id ?? '')
    expect(report('editor\u0000prj_1', { ...base, id: started?.id, bytes: 40, state: 'running' })).toMatchObject({
      stop: true,
    })
    report('editor\u0000prj_1', { ...base, id: started?.id, bytes: 40, state: 'stopped' })
    expect(transfers.list('thr_1')[0]?.state).toBe('stopped')
    expect(report('editor\u0000prj_1', { ...base, bytes: 0, state: 'done' })).toBeNull()
    const quiet = report('editor\u0000prj_1', { ...base, bytes: 1, state: 'running' })
    await new Promise((resolve) => setTimeout(resolve, 80))
    expect(transfers.list('thr_1').find((entry) => entry.id === quiet?.id)?.state).toBe('failed')
  })
})
