import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { peerScopeOf, type RemotePluginRead, UPLOAD_GRANT_HEADER, UPLOAD_OFFSET_HEADER } from '@dfs/contracts'
import { Hono } from 'hono'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WebSocket } from 'ws'
import {
  DEFAULT_MODEL_TRAITS,
  REMOTE_PLUGIN_VERSIONS,
  type RemoteConnectResponse,
  type RemoteInviteResponse,
  type RemoteScope,
  type RemoteView,
  remoteProjectId,
} from '../../shared/api.ts'
import { remoteBridgeText } from '../agent-text/remote/bridge.ts'
import type { AppEnv } from '../app.ts'
import { type Database, openDataDir } from '../db.ts'
import { EventHub } from '../events.ts'
import { Projects } from '../projects.ts'
import { plainSecrets, SecretStore } from '../secrets.ts'
import { closeServer, FakeProvider, listen, makeVideoRepo, tempDir, until, writeText } from '../testing.ts'
import { Conversations } from '../threads/conversations.ts'
import { ThreadStore } from '../threads/store.ts'
import type { AssetShipper } from './asset-transfer.ts'
import { DirectTickets, isDirectPath } from './assets-relay.ts'
import { mountAssetsRelayRoutes } from './assets-route.ts'
import { RemoteBridge } from './bridge.ts'
import { fileHash, RemoteError, relativeParts } from './files.ts'
import { RemoteGrantee } from './grantee.ts'
import { RemoteGrantor } from './grantor.ts'
import { fingerprintOf, loadIdentity } from './identity.ts'
import { MachinesRead } from './machines-read.ts'
import { needsTailnetCheck, normalizeAddress, tailnetCheck, trustedSource, verifiedAddress } from './peer-address.ts'
import { nonce } from './peer-handshake.ts'
import { pluginReader } from './plugin-reader.ts'
import type { ProjectTask } from './project-access.ts'
import { REMOTE_HANDSHAKE_PATH, REMOTE_PROTOCOL } from './protocol.ts'
import { RemoteRendersPage } from './renders-page.ts'
import { pathScrubber } from './scrub.ts'
import {
  handleRemotePeerHttp,
  isRemotePeerPath,
  mountRemoteRoutes,
  type RemoteService,
  upgradeRemotePeer,
} from './service.ts'
import { RemoteStore } from './store.ts'
import { RemoteThreads } from './threads.ts'
import { ABSENT, lockedPart, OP_KEEP_MS, RemoteWrites } from './writes.ts'

interface Side {
  db: Database
  data: ReturnType<typeof tempDir>
  service: RemoteService
  projects: Projects
  events: number
  hub: EventHub
  writes: RemoteWrites
  pluginReply?: Promise<void>
  visible?: (projects: string[], id: string) => boolean | Promise<boolean>
  readAnswer?: (request: unknown) => unknown
  busy: string | null
  tasks: Map<string, ProjectTask>
  agentAllowed: boolean
}

function makeSide(
  name: string,
  now: () => number,
  plugins: Parameters<typeof pluginReader>[0] | null = null,
  writeProtocol?: number,
  data = tempDir('dfs-remote-test-'),
): Side {
  const db = openDataDir(join(data.dir, 'home'))
  const store = new RemoteStore(db, now)
  const identity = loadIdentity(new SecretStore(join(data.dir, 'home', 'secrets'), plainSecrets))
  const projects = new Projects(db, { home: join(data.dir, 'nohome') })
  const side = {
    db,
    data,
    projects,
    hub: new EventHub(),
    events: 0,
    busy: null,
    tasks: new Map(),
    agentAllowed: false,
  } as Side
  const publish = () => {
    side.events++
    side.hub.publish({ type: 'remote' })
  }
  side.writes = new RemoteWrites({
    db,
    dir: join(data.dir, 'home', 'remote', 'writes'),
    name: () => name,
    localWriter: () => side.busy,
    waitMs: 1500,
  })
  const grantee = new RemoteGrantee({
    store,
    identity,
    name: () => name,
    publish,
    now,
    agentAllowed: () => side.agentAllowed,
    callTimeoutMs: 3000,
    pluginVersions: { ...REMOTE_PLUGIN_VERSIONS },
    version: () => (writeProtocol ? '0.9.0' : '0.8.0'),
    writeProtocol,
  })
  side.service = {
    store,
    identity,
    name: () => name,
    grantor: new RemoteGrantor({
      grantee,
      store,
      identity,
      name: () => name,
      projects,
      tasks: {
        resolve: (id) => side.tasks.get(id) ?? null,
        bound: (id, session) =>
          [...side.tasks.values()].findLast((task) => (task.agent?.peerId ?? null) === id && task.session === session)
            ?.id ?? null,
        agentAllowed: () => side.agentAllowed,
      },
      plugins: plugins ? pluginReader(plugins) : null,
      writes: side.writes,
      rendersPage: async (pageProjectId, call, turn) => {
        pageCalls.push({ projectId: pageProjectId, call, turn })
        if (call.action === 'start') return { ok: true, id: `rnd_${pageCalls.length}` }
        if (call.action === 'state')
          return {
            renders: { records: [{ out: join(projectDir, 'video', 'out', 'a.mp4'), log: `${homedir()}/.cache/x` }] },
            engines: null,
          }
        return { ok: true }
      },
      remoteRead: async (pluginId, body) => {
        remoteReads.push({ pluginId, body })
        if (side.readAnswer) return side.readAnswer(body.request)
        const request = body.request as { op?: string; id?: string }
        if (side.visible && request?.op === 'get' && request.id)
          return (await side.visible(body.projects, request.id)) ? { asset: { id: request.id } } : { error: 'hidden' }
        return { echoed: body.request, projects: body.projects, machine: body.machine }
      },
      assetsRelay: {
        call: async (context, input) => {
          relayCalls.push({ context, input })
          if (input.method === 'PATCH' && input.data) {
            const offset = Number(input.offset) + Buffer.from(input.data, 'base64').length
            return { status: 200, body: { ok: true, session: { offset } } }
          }
          return { status: 200, body: { ok: true, path: input.path } }
        },
        stream: async (context, req, res, path, headers) => {
          let bytes = 0
          for await (const chunk of req) bytes += (chunk as Buffer).length
          relayCalls.push({ context, input: { method: 'PATCH', path, bytes } })
          res.writeHead(200, { ...headers, 'content-type': 'application/json' }).end('{"ok":true}')
        },
      },
      cutVoiceover: async (args, { recheck, ...context }) => {
        await side.pluginReply
        recheck()
        cutCalls.push({ args, ...context })
        return { content: [{ type: 'text', text: `剪好了 ${CUT_MADE}` }] }
      },
      tickets: new DirectTickets(now),
      directOrigins: () => ['http://127.0.0.1:1'],
      publish,
      now,
      writeProtocol,
      version: () => (writeProtocol ? '0.9.0' : '0.8.0'),
    }),
    grantee,
  }
  return side
}

function serve(side: Side) {
  const server = createServer((req, res) => {
    const pathname = new URL(req.url ?? '/', 'http://x').pathname
    if (isRemotePeerPath(pathname)) return handleRemotePeerHttp(side.service, req, res)
    if (isDirectPath(pathname)) return void side.service.grantor.direct(req, res, pathname, '')
    res.writeHead(404).end()
  })
  server.on('upgrade', (req, socket, head) => {
    const pathname = new URL(req.url ?? '/', 'http://x').pathname
    if (isRemotePeerPath(pathname)) return upgradeRemotePeer(side.service, req, socket, head)
    socket.destroy()
  })
  return server
}

let clock = Date.parse('2026-12-17T00:00:00Z')
const now = () => clock
let host: Side
let editRig: Side
let server: Server
let address: string
let projectId: string
let projectDir: string

const pluginCalls: { params: unknown; turn: unknown }[] = []
const remoteReads: { pluginId: string; body: RemotePluginRead }[] = []
const pageCalls: { projectId: string; call: unknown; turn: unknown }[] = []
const relayCalls: { context: unknown; input: unknown }[] = []
const cutCalls: { args: unknown; projectId: string; threadId: string }[] = []
const CUT_MADE = 'ast_01FX5ZZKBKACTAV9WEVGEMMVRZ'

const fakeRpc = async (_projectId: string, pluginId: string, method: string, params: unknown, turn?: unknown) => {
  if (method === 'tools/call') {
    pluginCalls.push({ params, turn: turn ?? null })
    await editRig.pluginReply
  }
  if (method === 'tools/list' && pluginId === 'editor')
    return {
      tools: [
        { name: 'check_video', annotations: { readOnlyHint: true } },
        { name: 'grab_frames', annotations: { readOnlyHint: true } },
        { name: 'render', annotations: { readOnlyHint: false } },
        { name: 'render_status', annotations: { readOnlyHint: true } },
        { name: 'cancel_render', annotations: { readOnlyHint: false } },
        { name: 'add_asset', annotations: { readOnlyHint: false } },
      ],
    }
  if (method === 'tools/list')
    return {
      tools: [
        {
          name: 'get_shots',
          description: 'read',
          annotations: { readOnlyHint: true },
          inputSchema: { type: 'object' },
        },
        { name: 'look_at_keyframes', annotations: { readOnlyHint: true } },
        { name: 'update_shot', annotations: { readOnlyHint: false } },
      ],
    }
  return { content: [{ type: 'text', text: `${pluginId}:${JSON.stringify(params)}` }] }
}

function appFor(side: Side) {
  const app = new Hono<AppEnv>().basePath('/api')
  mountRemoteRoutes(app, side.service)
  return (path: string, init: RequestInit = {}, onHost = true) =>
    app.fetch(new Request(`http://x/api${path}`, init), { device: null, onHost })
}

async function connected() {
  const invite = host.service.grantee.invite()
  const peer = await editRig.service.grantor.connect(address, invite.code)
  editRig.service.grantor.confirm(peer.id)
  const grantor = host.service.grantee.peers()[0]
  host.service.grantee.confirm(grantor.id)
  return { granteeId: peer.id, grantorId: grantor.id }
}

async function granted(scopes: RemoteScope[]) {
  const ids = await connected()
  editRig.service.grantor.setGrant(ids.granteeId, { projectIds: [projectId], scopes, expiresAt: clock + 86400_000 })
  await until(() => host.service.grantee.projects()[0]?.status === 'online')
  return ids
}

beforeEach(async () => {
  pluginCalls.length = 0
  remoteReads.length = 0
  pageCalls.length = 0
  relayCalls.length = 0
  cutCalls.length = 0
  clock = Date.parse('2026-12-17T00:00:00Z')
  host = makeSide('主机', now)
  editRig = makeSide('剪辑电脑', now, fakeRpc)
  server = serve(host)
  address = await listen(server)
  projectDir = makeVideoRepo(editRig.data.dir, 'projects/新品演示 (1)', 'root')
  writeText(join(projectDir, 'index.html'), '<div>m3 卡片</div>\n<script>tl.to(".card", {x: 1}, 2.5)</script>\n')
  writeText(join(projectDir, 'src', 'a.js'), 'const card = 1\n')
  projectId = editRig.projects.add(projectDir).id
  editRig.service.grantor.start()
})

afterEach(async () => {
  editRig.service.grantor.close()
  host.service.grantee.close()
  await closeServer(server)
  for (const side of [host, editRig]) {
    side.db.close()
    side.data.remove()
  }
})

describe('逐台互连（0129）', () => {
  const grant = (side: Side, id: string, project: string) =>
    side.service.grantor.setGrant(id, { projectIds: [project], scopes: ['read'], expiresAt: clock + 86400_000 })

  it('只有剪辑电脑能拨出，双方同时按本地身份读对方，重复添加不换关系', async () => {
    editRig.service.grantee.pluginVersions.storyboard = 2
    const { granteeId, grantorId } = await connected()
    const remote = host.service.store.relationship(grantorId)
    const local = editRig.service.store.relationship(granteeId)
    expect(local?.epoch).toBe(remote?.epoch)
    expect(local?.publicKey).toBe(host.service.identity.publicKey)
    expect(remote?.publicKey).toBe(editRig.service.identity.publicKey)
    expect(host.service.store.peers('grantee')[0].address).toBeNull()
    const again = await editRig.service.grantor.connect(address, host.service.grantee.invite().code)
    expect(again.id).toBe(granteeId)
    expect(host.service.grantee.peers()).toHaveLength(1)
    expect(editRig.service.grantor.view().peers).toHaveLength(1)
    await until(() => editRig.service.grantee.peers()[0]?.online)
    expect(host.service.grantee.projects()).toEqual([])
    expect(editRig.service.grantee.projects()).toEqual([])
    const otherDir = makeVideoRepo(host.data.dir, 'projects/新品演示 (1)', 'root')
    writeText(join(otherDir, 'index.html'), 'other')
    const other = host.projects.add(otherDir)
    if (!local || !remote) throw Error('no relationship')
    grant(host, remote.granteeId, other.id)
    grant(editRig, granteeId, projectId)
    await until(() => editRig.service.grantee.projects().length && host.service.grantee.projects().length)
    expect(host.service.grantee.projects()[0].pluginIssues).toEqual([{ plugin: 'storyboard', caller: 1, host: 2 }])
    expect(editRig.service.grantee.projects()[0].pluginIssues).toEqual([{ plugin: 'storyboard', caller: 2, host: 1 }])
    const reads = await Promise.all([
      host.service.grantee.call(grantorId, projectId, 'files.read', { path: 'index.html' }),
      editRig.service.grantee.call(local.grantorId, other.id, 'files.read', { path: 'index.html' }),
    ])
    expect(reads).toMatchObject([{ text: expect.stringContaining('m3') }, { text: 'other' }])
    expect(host.service.store.auditLog()[0].peerId).toBe(remote.granteeId)
    expect(editRig.service.store.auditLog()[0].peerId).toBe(granteeId)
    expect(host.service.grantee.forget(grantorId)).toEqual({ offline: false })
    expect(host.service.store.relationship(grantorId)).toBeNull()
    await until(() => !editRig.service.store.relationship(granteeId))
    expect(editRig.service.store.grant(granteeId, projectId)).toBeNull()
    await until(() => host.service.store.removals().length === 0)
  })

  it('两台同名电脑各自连上主机，互相不可见，移除一台后另一台继续读', async () => {
    const third = makeSide('剪辑电脑', now)
    third.service.grantor.start()
    try {
      editRig.service.grantee.pluginVersions.shotlist = 2
      const { grantorId } = await connected()
      const other = await third.service.grantor.connect(address, host.service.grantee.invite().code)
      third.service.grantor.confirm(other.id)
      const incoming = host.service.grantee
        .peers()
        .find((peer) => peer.fingerprint === third.service.identity.fingerprint)
      if (!incoming) throw Error('missing peer')
      host.service.grantee.confirm(incoming.id)
      await until(() => host.service.grantee.peers().every((p) => p.online))
      expect(incoming.name).toBe(editRig.service.name())
      expect(incoming.fingerprint).not.toBe(editRig.service.identity.fingerprint)
      expect(editRig.service.grantee.peers().map((peer) => peer.name)).toEqual(['主机'])
      expect(third.service.grantee.peers().map((peer) => peer.name)).toEqual(['主机'])
      const otherDir = makeVideoRepo(third.data.dir, 'projects/third', 'root')
      const otherProject = third.projects.add(otherDir)
      grant(third, other.id, otherProject.id)
      await until(() => host.service.grantee.projects()[0]?.status === 'online')
      expect(editRig.service.grantee.projects()).toEqual([])
      expect(host.service.grantee.pluginIssues(grantorId)).toHaveLength(1)
      expect(host.service.grantee.projects()[0].pluginIssues).toEqual([])
      host.service.grantee.forget(grantorId)
      await expect(host.service.grantee.call(incoming.id, otherProject.id, 'files.list', {})).resolves.toBeTruthy()
    } finally {
      third.service.grantor.close()
      third.db.close()
      third.data.remove()
    }
  })

  function holdReplies(count = 1) {
    const original = globalThis.fetch
    const replies: { confirmed: boolean; epoch: string }[] = []
    const held = new Map<string, () => void>()
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (...args) => {
      const response = await original(...args)
      if (args[1]?.method === 'POST' && replies.length < count) {
        const reply = (await response.clone().json()) as (typeof replies)[number]
        replies.push(reply)
        await new Promise<void>((resolve) => held.set(reply.epoch, resolve))
      }
      return response
    })
    return {
      replies,
      deliver: (epoch: string) => held.get(epoch)?.(),
      release: () => {
        fetch.mockRestore()
        for (const resume of held.values()) resume()
      },
    }
  }

  function holdHostLists() {
    const original = WebSocket.prototype.send
    const held: (() => void)[] = []
    const fromHost = (socket: WebSocket) =>
      host.service.grantee.peers().some((peer) => {
        const relation = host.service.store.relationship(peer.id)
        return relation && host.service.grantee.links.link(relation.granteeId)?.socket === socket
      })
    const send = vi.spyOn(WebSocket.prototype, 'send').mockImplementation(function (this: WebSocket, ...args) {
      const [data] = args
      if (typeof data === 'string' && data.startsWith('{"t":"projects"') && fromHost(this)) {
        held.push(() => {
          if (this.readyState === WebSocket.OPEN) original.apply(this, args)
        })
        return
      }
      return original.apply(this, args)
    })
    return {
      release: () => {
        send.mockRestore()
        for (const resume of held.splice(0)) resume()
      },
    }
  }

  async function managedPair() {
    const other = serve(editRig)
    const target = await listen(other)
    host.service.grantor.start()
    const byKey = [host, editRig].sort((a, b) => (a.service.identity.publicKey < b.service.identity.publicKey ? -1 : 1))
    const [small, large] = byKey
    const mate = (side: Side) => (side === host ? editRig : host)
    const view = async (side: Side) => (await (await appFor(side)('/remote')).json()) as RemoteView
    const invite = async (side: Side) => {
      const response = await appFor(mate(side))('/remote/invites', { method: 'POST' })
      return ((await response.json()) as RemoteInviteResponse).code
    }
    const connect = async (side: Side, reusable?: string) => {
      const code = reusable ?? (await invite(side))
      const response = await appFor(side)('/remote/connect', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ address: side === host ? target : address, code }),
      })
      return (await response.json()) as RemoteConnectResponse
    }
    const relation = (side: Side) => {
      const row = side.service.store.peers('grantee')[0]
      const current = row && side.service.store.relationship(row.id)
      if (!current) throw Error('missing relationship')
      return current
    }
    const confirm = async (side: Side) => {
      const { grantors, grantor } = await view(side)
      const path = side === small ? `grantors/${grantors[0].id}` : `grantees/${grantor?.peers[0].id}`
      return appFor(side)(`/remote/${path}/confirm`, { method: 'POST' })
    }
    const verify = async () => {
      const epoch = relation(small).epoch
      const dir = makeVideoRepo(host.data.dir, 'projects/host', 'root')
      writeText(join(dir, 'index.html'), 'from host')
      const hostProject = host.projects.add(dir).id
      for (const side of byKey) {
        expect(relation(side).epoch).toBe(epoch)
        if (!relation(side).confirmed) expect((await confirm(side)).status).toBe(200)
        expect((await view(side)).grantor?.grants).toHaveLength(0)
        const grant = await appFor(side)(`/remote/grants/${relation(side).granteeId}`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            projectIds: [side === host ? hostProject : projectId],
            scopes: ['read'],
            expiresAt: clock + 86400_000,
          }),
        })
        expect(grant.status).toBe(200)
      }
      const read = async () => {
        await until(() => byKey.every((side) => side.service.grantee.projects()[0]?.status === 'online'))
        expect(byKey.map((side) => relation(side).epoch)).toEqual([epoch, epoch])
        await expect(
          host.service.grantee.call(relation(host).grantorId, projectId, 'files.read', { path: 'index.html' }),
        ).resolves.toMatchObject({ text: expect.stringContaining('m3') })
        await expect(
          editRig.service.grantee.call(relation(editRig).grantorId, hostProject, 'files.read', { path: 'index.html' }),
        ).resolves.toMatchObject({ text: 'from host' })
      }
      await read()
      for (const side of byKey) side.service.grantor.close()
      for (const side of byKey) {
        side.db.close()
        Object.assign(side, makeSide(side.service.name(), now, null, undefined, side.data))
        side.service.grantor.start()
      }
      await read()
      for (const side of byKey) expect(side.service.store.removals()).toHaveLength(0)
      const removed = await appFor(small)(`/remote/grantees/${relation(small).granteeId}`, { method: 'DELETE' })
      expect(removed.status).toBe(200)
      await until(() =>
        byKey.every((side) => !side.service.grantee.peers().length && !side.service.store.removals().length),
      )
      for (const side of byKey) expect((await view(side)).grantor?.grants).toHaveLength(0)
    }
    return {
      small,
      large,
      view,
      invite,
      connect,
      confirm,
      relation,
      verify,
      close: async () => {
        host.service.grantor.close()
        editRig.service.grantor.close()
        await closeServer(other)
      },
    }
  }

  it.each([
    ['小', true],
    ['大', true],
    ['小', false],
    ['大', false],
  ] as const)('公钥较%s的一方先添加，解除后反向新加不能被首次旧回复覆盖（对方已核对 %s）', async (order, checked) => {
    const pair = await managedPair()
    const held = holdReplies()
    const first = order === '小' ? pair.small : pair.large
    const second = order === '小' ? pair.large : pair.small
    try {
      const delayed = pair.connect(first)
      await until(() => held.replies.length)
      const old = pair.relation(second)
      const removed = await appFor(second)(`/remote/grantees/${old.granteeId}`, { method: 'DELETE' })
      expect(removed.status).toBe(200)
      expect(second.service.store.removals()[0].epoch).toBe(old.epoch)
      expect((await pair.connect(second)).ok).toBe(true)
      const fresh = pair.relation(first)
      expect(fresh.confirmed).toBe(false)
      expect(fresh.epoch).not.toBe(old.epoch)
      expect(fresh.epoch).toBe(pair.relation(second).epoch)
      if (checked) expect((await pair.confirm(second)).status).toBe(200)
      held.release()
      const result = await delayed
      expect(pair.relation(first)).toEqual(fresh)
      expect(result).toMatchObject({ ok: false, code: 'peer-unknown' })
      await pair.verify()
    } finally {
      held.release()
      await pair.close()
    }
  })

  it.each([
    ['同时', '小', '无'],
    ['同时', '大', '无'],
    ['同时', '双方', '无'],
    ['同时', '双方', '小'],
    ['同时', '双方', '大'],
    ['小', '双方', '无'],
    ['大', '双方', '无'],
  ])('交叉添加（%s先发、%s提前核对、%s已收回复）等待本机添加完成才允许核对', async (start, early, delivered) => {
    const pair = await managedPair()
    const held = holdReplies(2)
    try {
      const sides = [pair.small, pair.large]
      const pending = sides.map(async (side, i) => {
        if (start === (i ? '小' : '大')) await until(() => held.replies.length)
        return pair.connect(side)
      })
      await until(() => held.replies.length === 2)
      const first = delivered === '小' ? 0 : delivered === '大' ? 1 : -1
      if (first >= 0) {
        held.deliver(pair.relation(sides[1 - first]).epoch)
        expect((await pending[first]).ok).toBe(true)
      }
      for (const [i, side] of sides.entries()) {
        if (early === (i ? '小' : '大')) continue
        expect(!!(await pair.view(side)).grantor?.peers[0].adding).toBe(i !== first)
        const response = await pair.confirm(side)
        if (i === first) expect(response.status).toBe(200)
        else {
          expect.soft(response.status).toBe(409)
          expect.soft(await response.json()).toMatchObject({ code: 'handshake-pending', error: expect.any(String) })
          expect.soft(pair.relation(side).confirmed).toBe(false)
        }
      }
      held.release()
      const results = await Promise.all(pending)
      expect(results.map((result) => result.ok)).toEqual([true, true])
      for (const side of sides) expect((await pair.view(side)).grantor?.peers[0].adding).toBeUndefined()
      await pair.verify()
    } finally {
      held.release()
      await pair.close()
    }
  })

  it.each(['小', '大'])('公钥较%s的一方收到后先核对再反向添加，保留第一次核对', async (order) => {
    const pair = await managedPair()
    const held = holdReplies()
    const first = order === '小' ? pair.large : pair.small
    const second = order === '小' ? pair.small : pair.large
    try {
      const pending = pair.connect(first)
      await until(() => held.replies.length)
      expect((await pair.confirm(second)).status).toBe(200)
      const checked = pair.relation(second)
      expect(checked.confirmed).toBe(true)
      const code = await pair.invite(second)
      const reverse = await pair.connect(second, code)
      held.release()
      expect((await pending).ok).toBe(true)
      expect(pair.relation(first).epoch).toBe(checked.epoch)
      expect(pair.relation(second)).toEqual(checked)
      expect(reverse).toMatchObject({ ok: false, code: 'handshake-pending' })
      expect((await pair.connect(second, code)).ok).toBe(true)
      expect(pair.relation(second).confirmed).toBe(true)
      expect(pair.relation(first).confirmed).toBe(false)
      await pair.verify()
    } finally {
      held.release()
      await pair.close()
    }
  })

  it('反向添加失败后解除等待，仍需本人核对原请求', async () => {
    const pair = await managedPair()
    let held: ReturnType<typeof holdReplies> | undefined
    try {
      expect((await pair.connect(host)).ok).toBe(true)
      const before = pair.relation(editRig)
      held = holdReplies()
      const pending = pair.connect(editRig, 'invalid')
      await until(() => held?.replies.length)
      expect((await pair.view(editRig)).grantor?.peers[0].adding).toBe(true)
      const published = editRig.events
      held.release()
      expect(await pending).toMatchObject({ ok: false, code: 'code-unknown' })
      expect(editRig.events).toBeGreaterThan(published)
      expect((await pair.view(editRig)).grantor?.peers[0].adding).toBeUndefined()
      expect(pair.relation(editRig)).toEqual(before)
      expect((await pair.confirm(editRig)).status).toBe(200)
    } finally {
      held?.release()
      await pair.close()
    }
  })

  it('第三台电脑的添加还在等回复时，可以单独核对另一台发来的请求', async () => {
    const pair = await managedPair()
    const third = makeSide('主机', now)
    const listener = serve(third)
    const target = await listen(listener)
    const held = holdReplies()
    try {
      const pending = editRig.service.grantor.connect(target, third.service.grantee.invite().code)
      await until(() => held.replies.length)
      expect((await pair.connect(host)).ok).toBe(true)
      expect((await pair.confirm(editRig)).status).toBe(200)
      expect((await pair.confirm(host)).status).toBe(200)
      await until(() => host.service.grantee.peers()[0].online)
      held.release()
      expect((await pending).confirmedAt).toBeNull()
      expect(editRig.service.grantee.peers().filter((peer) => peer.online)).toHaveLength(1)
    } finally {
      held.release()
      await pair.close()
      third.service.grantee.close()
      await closeServer(listener)
      third.db.close()
      third.data.remove()
    }
  })

  it.each([true, false])('迟到的添加回复不能删除重建的关系和授权（对端已核对 %s）', async (confirmed) => {
    const first = await editRig.service.grantor.connect(address, host.service.grantee.invite().code)
    const before = editRig.service.store.relationship(first.id)
    const remote = host.service.grantee.peers()[0]
    if (confirmed) {
      editRig.service.grantor.confirm(first.id)
      host.service.grantee.confirm(remote.id)
      await until(() => host.service.grantee.online(remote.id))
    }
    const held = holdReplies()
    const delayed = editRig.service.grantor.connect(address, host.service.grantee.invite().code)
    try {
      await until(() => held.replies.length)
      expect(held.replies[0]).toMatchObject({ epoch: before?.epoch, confirmed })
      if (confirmed) host.service.grantee.forget(remote.id)
      else editRig.service.grantor.forget(first.id)
      await until(() => !editRig.service.store.relationship(first.id) && !host.service.store.relationship(remote.id))
      await until(() => !host.service.store.removals().length && !editRig.service.store.removals().length)
      const fresh = await connected()
      grant(editRig, fresh.granteeId, projectId)
      await until(() => host.service.grantee.projects()[0]?.status === 'online')
      const read = () => host.service.grantee.call(fresh.grantorId, projectId, 'files.read', { path: 'index.html' })
      await expect(read()).resolves.toMatchObject({ text: expect.stringContaining('m3') })
      held.release()
      await expect(delayed).rejects.toMatchObject({ code: 'peer-unknown' })
      expect(editRig.service.store.relationship(fresh.granteeId)?.confirmed).toBe(true)
      await expect(read()).resolves.toMatchObject({ text: expect.stringContaining('m3') })
    } finally {
      held.release()
    }
  })

  it('迟到的首次添加不能覆盖后来已完成的另一次添加', async () => {
    const held = holdReplies()
    const delayed = editRig.service.grantor.connect(address, host.service.grantee.invite().code)
    try {
      await until(() => held.replies.length)
      host.service.grantee.forget(host.service.grantee.peers()[0].id)
      const fresh = await connected()
      await until(() => host.service.grantee.online(fresh.grantorId))
      expect(editRig.service.store.relationship(fresh.granteeId)?.epoch).not.toBe(held.replies[0].epoch)
      held.release()
      await expect(delayed).rejects.toMatchObject({ code: 'peer-unknown' })
      expect(editRig.service.store.relationship(fresh.granteeId)?.confirmed).toBe(true)
    } finally {
      held.release()
    }
  })

  it('换代保存失败时原关系和授权一同保留', async () => {
    const { granteeId, grantorId } = await connected()
    grant(editRig, granteeId, projectId)
    await until(() => host.service.grantee.online(grantorId))
    editRig.service.grantor.close()
    await until(() => !host.service.grantee.online(grantorId))
    host.service.grantee.forget(grantorId)
    editRig.db.exec(`CREATE TRIGGER fail_insert BEFORE INSERT ON remote_peers WHEN new.role='grantor'
      BEGIN SELECT RAISE(ABORT, 'simulated write failure'); END`)
    await expect(editRig.service.grantor.connect(address, host.service.grantee.invite().code)).rejects.toThrow(
      'simulated write failure',
    )
    expect(editRig.service.store.relationship(granteeId)?.confirmed).toBe(true)
    expect(editRig.service.grantor.view().grants).toHaveLength(1)
  })

  it.each(['同时发起', '提前拨号', '先收到再发起'])(
    '双方首次交叉添加，采用同一代次并保留首次编号（%s）',
    async (order) => {
      const other = serve(editRig)
      const target = await listen(other)
      host.service.grantor.start()
      const held = holdReplies(2)
      const lists = holdHostLists()
      try {
        const first = editRig.service.identity.publicKey < host.service.identity.publicKey
        const dial = async (from: Side, to: Side, url: string) => {
          if (order === '先收到再发起' && from === (first ? editRig : host)) await until(() => held.replies.length)
          return from.service.grantor.connect(url, to.service.grantee.invite().code)
        }
        const left = dial(editRig, host, address)
        const right = dial(host, editRig, target)
        await until(() => held.replies.length === 2)
        const a = editRig.service.store.relationship(editRig.service.grantee.peers()[0].id)
        const b = host.service.store.relationship(host.service.grantee.peers()[0].id)
        if (!a || !b) throw Error('missing proposal')
        expect(a.epoch).not.toBe(b.epoch)
        if (order === '提前拨号') {
          const side = first ? editRig : host
          held.deliver(first ? b.epoch : a.epoch)
          const peer = await (first ? left : right)
          side.service.grantor.confirm(peer.id)
          await until(() => side.service.grantor.view().peers[0]?.problem)
          expect(side.service.store.relationship(peer.id)?.confirmed).toBe(true)
        }
        held.release()
        const [local, remote] = await Promise.all([left, right])
        expect(local.id).toBe(a.granteeId)
        expect(remote.id).toBe(b.granteeId)
        const epoch = editRig.service.store.relationship(local.id)?.epoch
        expect(epoch).toBe(host.service.store.relationship(remote.id)?.epoch)
        expect([a.epoch, b.epoch]).toContain(epoch)
        for (const side of [editRig, host]) {
          expect(side.service.store.peers('grantee')).toHaveLength(1)
          expect(side.service.store.peers('grantor')).toHaveLength(1)
        }
        const early = order === '提前拨号' ? (first ? editRig : host) : null
        const confirmed = (side: Side) =>
          side.service.store.relationship(side === editRig ? local.id : remote.id)?.confirmed
        expect(confirmed(editRig)).toBe(early === editRig)
        if (!confirmed(editRig)) editRig.service.grantor.confirm(local.id)
        expect(confirmed(host)).toBe(early === host)
        if (!confirmed(host)) host.service.grantor.confirm(remote.id)
        grant(editRig, local.id, projectId)
        await until(() => host.service.grantee.projects()[0]?.status === 'online')
        expect(editRig.service.grantee.online(a.grantorId)).toBe(false)
        lists.release()
        await until(() => editRig.service.grantee.online(a.grantorId))
        await expect(
          host.service.grantee.call(b.grantorId, projectId, 'files.read', { path: 'index.html' }),
        ).resolves.toMatchObject({
          text: expect.stringContaining('m3'),
        })
      } finally {
        held.release()
        lists.release()
        host.service.grantor.close()
        await closeServer(other)
      }
    },
  )

  it('接收端离线解除，拨号端再连时删双向关系，重新核对不恢复旧授权', async () => {
    const { granteeId, grantorId } = await connected()
    const epoch = editRig.service.store.relationship(granteeId)?.epoch
    grant(editRig, granteeId, projectId)
    await until(() => host.service.grantee.projects()[0]?.status === 'online')
    editRig.service.grantor.close()
    await until(() => !host.service.grantee.online(grantorId))
    expect(host.service.grantee.forget(grantorId)).toEqual({ offline: true })
    expect(host.service.store.removals()[0].epoch).toBe(epoch)
    editRig.service.grantor.start()
    await until(() => !editRig.service.store.relationship(granteeId))
    await until(() => host.service.store.removals().length === 0)
    const fresh = await connected()
    expect(fresh.granteeId).not.toBe(granteeId)
    expect(fresh.grantorId).not.toBe(grantorId)
    expect(editRig.service.store.relationship(fresh.granteeId)?.epoch).not.toBe(epoch)
    await until(() => host.service.grantee.online(fresh.grantorId))
    expect(editRig.service.grantor.view().grants).toEqual([])
    expect(host.service.grantee.projects()).toEqual([])
  })

  it('解除通知送达前重新添加，双方核对新关系后旧通知消失，旧授权不恢复', async () => {
    const { granteeId, grantorId } = await connected()
    grant(editRig, granteeId, projectId)
    await until(() => host.service.grantee.projects()[0]?.status === 'online')
    editRig.service.grantor.close()
    await until(() => !host.service.grantee.online(grantorId))
    host.service.grantee.forget(grantorId)
    const fresh = await connected()
    expect(fresh.granteeId).not.toBe(granteeId)
    expect(host.service.store.removals()).toHaveLength(1)
    editRig.service.grantor.start()
    await until(() => host.service.grantee.online(fresh.grantorId))
    expect(host.service.store.removals()).toHaveLength(0)
    expect(editRig.service.grantor.view().grants).toEqual([])
    expect(host.service.grantee.projects()).toEqual([])
  })

  it('拨号端离线解除，重新启动后只发解除通知，对方不恢复旧授权', async () => {
    const { granteeId, grantorId } = await connected()
    await until(() => host.service.grantee.online(grantorId))
    host.service.grantee.close()
    await until(() => !editRig.service.grantor.view().peers[0].online)
    editRig.service.grantor.close()
    expect(editRig.service.grantor.forget(granteeId)).toEqual({ offline: true })
    expect(editRig.service.store.removals()[0].address).toBe(address)
    host.service.grantor.start()
    try {
      editRig.service.grantor.start()
      await until(() => !host.service.store.relationship(grantorId))
      await until(() => editRig.service.store.removals().length === 0)
    } finally {
      host.service.grantor.close()
    }
  })

  async function moveHost() {
    const { granteeId, grantorId } = await connected()
    grant(editRig, granteeId, projectId)
    await until(() => host.service.grantee.projects()[0]?.status === 'online')
    host.service.grantee.close()
    await until(() => !editRig.service.grantor.view().peers[0].online)
    server.removeAllListeners('upgrade')
    server.on('upgrade', (_req, socket) => socket.destroy())
    editRig.service.grantor.forget(granteeId)
    const old = editRig.service.store.removals()[0]
    expect(old.address).toBe(address)
    host.service.grantor.start()
    const moved = serve(host)
    address = await listen(moved)
    return {
      old,
      grantorId,
      close: async () => {
        host.service.grantor.close()
        await closeServer(moved)
      },
    }
  }

  it('同公钥旧地址不可达不阻塞新代次解除，回执只清除对应代次', async () => {
    const moved = await moveHost()
    try {
      host.service.grantee.forget(moved.grantorId)
      const peer = await editRig.service.grantor.connect(address, host.service.grantee.invite().code)
      const partner = host.service.grantee.peers()[0]
      host.service.grantee.confirm(partner.id)
      expect(peer.confirmedAt).toBeNull()
      expect(editRig.service.grantor.forget(peer.id)).toEqual({ offline: true })
      expect(editRig.service.store.removals()).toHaveLength(2)
      await until(
        () => !host.service.store.relationship(partner.id) && editRig.service.store.removals().length === 1,
        2000,
      )
      expect(editRig.service.store.removals()).toEqual([moved.old])
    } finally {
      await moved.close()
    }
  })

  it('待发通知限制并发，腾出位置后继续后面的代次', async () => {
    editRig.service.grantor.close()
    const insert = editRig.db.prepare('INSERT INTO remote_removals (public_key, epoch, address) VALUES (?, ?, ?)')
    for (let i = 0; i < 7; i++) insert.run(host.service.identity.publicKey, nonce(), address)
    const waiting: (() => void)[] = []
    server.removeAllListeners('upgrade')
    server.on('upgrade', (_req, socket) => waiting.push(() => socket.destroy()))
    try {
      editRig.service.grantor.start()
      await until(() => waiting.length >= 4, 2000)
      for (let i = 0; i < 3; i++) {
        expect(waiting).toHaveLength(4)
        waiting.shift()?.()
        await until(() => waiting.length >= 4, 2000)
      }
      expect(waiting).toHaveLength(4)
      expect(editRig.service.store.removals()).toHaveLength(7)
    } finally {
      editRig.service.grantor.close()
      for (const destroy of waiting) destroy()
    }
  })

  it('解除已送达但回执验签失败，不能结清本机待发通知', async () => {
    const peer = await editRig.service.grantor.connect(address, host.service.grantee.invite().code)
    let closed = false
    server.once('upgrade', (_req, socket) => {
      socket.once('close', () => {
        closed = true
      })
    })
    const sign = vi.spyOn(host.service.identity, 'sign').mockReturnValueOnce('invalid')
    try {
      editRig.service.grantor.forget(peer.id)
      await until(() => closed && !host.service.grantee.peers().length)
      expect(sign).toHaveBeenCalledOnce()
      expect(editRig.service.store.removals()).toHaveLength(1)
    } finally {
      sign.mockRestore()
    }
  })

  it('离线解除后在新地址验签，旧代次只用于送达解除，再次添加须重新核对', async () => {
    const moved = await moveHost()
    try {
      const { old, grantorId } = moved
      await expect(editRig.service.grantor.connect(address, host.service.grantee.invite().code)).rejects.toMatchObject({
        code: 'peer-unknown',
      })
      expect(editRig.service.grantor.view().peers).toEqual([])
      expect(editRig.service.grantor.view().grants).toEqual([])
      await until(() => !host.service.store.relationship(grantorId) && !editRig.service.store.removals().length, 2000)
      const fresh = await editRig.service.grantor.connect(address, host.service.grantee.invite().code)
      expect(fresh.confirmedAt).toBeNull()
      expect(editRig.service.store.relationship(fresh.id)?.epoch).not.toBe(old.epoch)
      expect(host.service.grantee.peers()[0].confirmed).toBe(false)
      expect(host.service.grantee.projects()).toEqual([])
    } finally {
      await moved.close()
    }
  })

  it('识别对方的签名无效时不发送连接码', async () => {
    const { code } = host.service.grantee.invite()
    const sign = vi.spyOn(host.service.identity, 'sign').mockReturnValueOnce('invalid')
    try {
      await expect(editRig.service.grantor.connect(address, code)).rejects.toMatchObject({ code: 'bad-signature' })
      expect(host.service.grantee.peers()).toHaveLength(0)
      const peer = await editRig.service.grantor.connect(address, code)
      expect(peer.confirmedAt).toBeNull()
    } finally {
      sign.mockRestore()
    }
  })

  it('对方不能证明身份时不发送连接码', async () => {
    const original = globalThis.fetch
    const methods: unknown[] = []
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (...args) => {
      methods.push(args[1]?.method)
      return args[1]?.method === 'HEAD' ? new Response(null, { status: 405 }) : original(...args)
    })
    try {
      const { code } = host.service.grantee.invite()
      await expect(editRig.service.grantor.connect(address, code)).rejects.toMatchObject({ code: 'bad-signature' })
      expect(methods).toEqual(['HEAD'])
      expect(host.service.grantee.peers()).toEqual([])
    } finally {
      fetch.mockRestore()
    }
  })

  it('识别与回复必须由同一身份签出', async () => {
    const previous = host.service
    const replacement = makeSide('主机', now)
    const original = globalThis.fetch
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (...args) => {
      const res = await original(...args)
      if (args[1]?.method === 'HEAD') host.service = replacement.service
      return res
    })
    try {
      const { code } = replacement.service.grantee.invite()
      await expect(editRig.service.grantor.connect(address, code)).rejects.toMatchObject({ code: 'bad-signature' })
      expect(editRig.service.grantee.peers()).toEqual([])
    } finally {
      fetch.mockRestore()
      host.service = previous
      replacement.service.grantee.close()
      replacement.db.close()
      replacement.data.remove()
    }
  })

  it('新地址签名不符不能改写待发通知的旧地址', async () => {
    const moved = await moveHost()
    const { sign: realSign } = host.service.identity
    const sign = vi
      .spyOn(host.service.identity, 'sign')
      .mockImplementation((message) => (message.includes('"accept"') ? 'invalid' : realSign(message)))
    try {
      await expect(editRig.service.grantor.connect(address, host.service.grantee.invite().code)).rejects.toMatchObject({
        code: 'bad-signature',
      })
      expect(editRig.service.store.removals()).toEqual([moved.old])
      expect(host.service.store.relationship(moved.grantorId)?.confirmed).toBe(true)
    } finally {
      sign.mockRestore()
      await moved.close()
    }
  })

  it.each([0, 60_000])('未核对的单向添加解除后过 %d 毫秒换代，不当作交叉添加', async (interval) => {
    const other = serve(editRig)
    const target = await listen(other)
    host.service.grantor.start()
    try {
      const first = editRig.service.identity.publicKey < host.service.identity.publicKey
      const passive = first ? editRig : host
      const dialer = first ? host : editRig
      const peer = await dialer.service.grantor.connect(first ? target : address, passive.service.grantee.invite().code)
      const old = passive.service.grantee.peers()[0]
      dialer.service.grantor.close()
      dialer.service.grantor.forget(peer.id)
      clock += interval
      if (interval === 0) {
        const responder = dialer.service.grantee
        const handshake = responder.handshake.bind(responder)
        vi.spyOn(responder, 'handshake').mockImplementationOnce((body) => {
          const result = handshake(body)
          return result.ok ? { ...result, pending: [dialer.service.identity.sign('unrelated')] } : result
        })
      }
      const fresh = await passive.service.grantor.connect(
        first ? address : target,
        dialer.service.grantee.invite().code,
      )
      expect(passive.service.store.relationship(old.id)).toBeNull()
      expect(fresh.confirmedAt).toBeNull()
      const partner = dialer.service.grantee.peers()[0]
      expect(passive.service.store.relationship(fresh.id)?.epoch).toBe(
        dialer.service.store.relationship(partner.id)?.epoch,
      )
    } finally {
      host.service.grantor.close()
      await closeServer(other)
    }
  })

  it('同地址换公钥时拒绝重连和旧授权，新身份单独确认', async () => {
    const { granteeId, grantorId } = await connected()
    grant(editRig, granteeId, projectId)
    await until(() => host.service.grantee.online(grantorId))
    const previous = host.service
    const replacement = makeSide('主机', now)
    try {
      previous.grantee.close()
      host.service = replacement.service
      editRig.service.grantor.confirm(granteeId)
      await until(() => editRig.service.grantor.view().peers[0]?.problem?.includes('无法验证对方身份'))
      const fresh = await editRig.service.grantor.connect(address, replacement.service.grantee.invite().code)
      expect(fresh.id).not.toBe(granteeId)
      expect(fresh.confirmedAt).toBeNull()
      editRig.service.grantor.confirm(fresh.id)
      replacement.service.grantee.confirm(replacement.service.grantee.peers()[0].id)
      await until(() => replacement.service.grantee.peers()[0]?.online)
      expect(replacement.service.grantee.projects()).toEqual([])
      expect(editRig.service.store.grant(fresh.id, projectId)).toBeNull()
    } finally {
      host.service = previous
      replacement.service.grantee.close()
      replacement.db.close()
      replacement.data.remove()
    }
  })

  it('伪造签名、浏览器请求和内网明文均不能建立关系', async () => {
    const invite = host.service.grantee.invite()
    const bad = {
      protocol: REMOTE_PROTOCOL,
      publicKey: editRig.service.identity.publicKey,
      name: 'x',
      nonce: nonce(),
      code: invite.code,
      signature: 'bad',
    }
    expect(host.service.grantee.handshake(bad)).toMatchObject({ ok: false, code: 'bad-signature' })
    expect(host.service.grantee.peers()).toEqual([])
    const url = new URL(REMOTE_HANDSHAKE_PATH, address)
    expect((await fetch(url, { method: 'HEAD' })).status).toBe(400)
    expect(
      (await fetch(url, { method: 'HEAD', headers: { origin: address, 'x-dfs-challenge': nonce() } })).status,
    ).toBe(403)
    const res = await fetch(url, {
      method: 'POST',
      body: JSON.stringify(bad),
      headers: { origin: address },
    })
    expect(res.status).toBe(403)
    expect(await host.service.grantee.links.trusted('192.168.0.1')).toBe(false)
    expect(await host.service.grantee.links.trusted('10.10.0.1')).toBe(false)
    expect(await trustedSource('100.64.0.2', async () => 'unknown')).toBe(false)
    expect(await trustedSource('100.64.0.2', async () => null)).toBe(true)
    await expect(editRig.service.grantor.connect(address, invite.code)).resolves.toMatchObject({ confirmedAt: null })
  })
})

describe('配对和授权（0205）', () => {
  it('两边核对指纹后连上；授权的项目带机器名出现在主机上，同 ID 的本机项目不受影响', async () => {
    const { granteeId, grantorId } = await connected()
    const views = editRig.service.grantor.view()
    expect(views.peers[0]).toMatchObject({
      name: '主机',
      confirmed: true,
      fingerprint: host.service.identity.fingerprint,
    })
    expect(host.service.grantee.peers()[0].fingerprint).toBe(editRig.service.identity.fingerprint)
    await until(() => editRig.service.grantor.view().peers[0].online)
    expect(host.service.grantee.projects()).toEqual([])
    editRig.service.grantor.setGrant(granteeId, {
      projectIds: [projectId],
      scopes: ['read'],
      expiresAt: clock + 30 * 86400_000,
    })
    const listed = await until(() => host.service.grantee.projects()[0])
    expect(listed).toMatchObject({
      peerId: grantorId,
      peerName: '剪辑电脑',
      projectId,
      name: '新品演示 (1)',
      scopes: ['read'],
      status: 'online',
    })
  })

  it('主机还没核对指纹时剪辑电脑连不上，写明在等对方核对', async () => {
    const invite = host.service.grantee.invite()
    const peer = await editRig.service.grantor.connect(address, invite.code)
    editRig.service.grantor.confirm(peer.id)
    const problem = await until(() => editRig.service.grantor.view().peers[0].problem)
    expect(problem).toContain('等待对方核对指纹')
    expect(host.service.grantee.online(host.service.grantee.peers()[0].id)).toBe(false)
  })

  it('只连加密或本机的地址：明文的内网地址拒绝，https、Tailscale 和本机放行', () => {
    for (const address of ['http://192.168.1.5:9010', 'http://example.com', 'http://10.0.0.2:9010'])
      expect(() => normalizeAddress(address)).toThrow(expect.objectContaining({ code: 'plain-address' }))
    for (const address of [
      'https://example.com',
      'http://100.101.2.3:9010',
      'http://box.tail1234.ts.net:9010',
      'http://127.0.0.1:9010',
      'http://[::1]:9010',
      'http://[fd7a:115c:a1e0::1]:9010',
    ])
      expect(normalizeAddress(address)).toBeTruthy()
  })

  it('明文的 Tailscale 地址要 tailscale whois 认得才连，认不出、没装、不在 Tailscale 网段都拒绝并写明', async () => {
    const asked: string[][] = []
    const runner = (reply: { code: number; stdout: string; stderr: string } | Error) => async (args: string[]) => {
      asked.push(args)
      if (reply instanceof Error) throw reply
      return reply
    }
    const known = tailnetCheck(runner({ code: 0, stdout: '{"Node":{"ID":1}}', stderr: '' }))
    await expect(known('100.80.1.2')).resolves.toBeNull()
    expect(asked.at(-1)).toEqual(['whois', '--json', '100.80.1.2'])
    await expect(
      tailnetCheck(runner({ code: 1, stdout: '', stderr: 'peer not found' }))('100.64.0.7'),
    ).resolves.toContain('peer not found')
    await expect(tailnetCheck(runner(new Error('spawn tailscale ENOENT')))('100.64.0.7')).resolves.toContain(
      '无法确认 100.64.0.7 属于 Tailscale 网络',
    )
    asked.length = 0
    await expect(known('192.168.1.2')).resolves.toContain('无法确认')
    expect(asked).toEqual([])
    expect(needsTailnetCheck(new URL('http://127.0.0.1:9010'))).toBe(false)
    expect(needsTailnetCheck(new URL('https://box.example.com'))).toBe(false)
    expect(needsTailnetCheck(new URL('http://box.tail1234.ts.net'))).toBe(true)
    await expect(verifiedAddress('http://100.70.1.2:9010', async (host) => `不认得 ${host}`)).rejects.toMatchObject({
      code: 'not-tailnet',
      message: '不认得 100.70.1.2',
    })
  })

  it('连接码只能用一次，过期、不认识的各自写明', async () => {
    const invite = host.service.grantee.invite()
    await editRig.service.grantor.connect(address, invite.code)
    await expect(editRig.service.grantor.connect(address, invite.code)).rejects.toThrow('连接码已使用')
    await expect(editRig.service.grantor.connect(address, 'ZZZZ-ZZZZ-ZZZZ')).rejects.toThrow('连接码不存在')
    const late = host.service.grantee.invite()
    clock += 11 * 60_000
    await expect(editRig.service.grantor.connect(address, late.code)).rejects.toThrow('过期')
  })

  it('对方的语言不同时按本机语言写原因；版本号从本机看，认不出的原因照原文', async () => {
    const refusal = {
      ok: false as const,
      protocol: REMOTE_PROTOCOL,
      code: 'code-used',
      error: 'This code was already used',
    }
    const handshake = vi.spyOn(host.service.grantee, 'handshake').mockImplementation(() => refusal)
    const failure = () => expect(editRig.service.grantor.connect(address, 'ZZZZ-ZZZZ-ZZZZ')).rejects
    try {
      await failure().toThrow('连接码已使用')
      Object.assign(refusal, { code: 'future', error: 'Something new' })
      await failure().toThrow('Something new')
      Object.assign(refusal, { code: 'version', protocol: REMOTE_PROTOCOL + 1 })
      await failure().toThrow(`本机 ${REMOTE_PROTOCOL}，对方 ${REMOTE_PROTOCOL + 1}`)
    } finally {
      handshake.mockRestore()
    }
  })

  it('收回后新的请求被拒，主机上显示已收回；重新授权代次加一，旧代次的请求被拒', async () => {
    const { granteeId, grantorId } = await granted(['read'])
    editRig.service.grantor.revoke(granteeId)
    await until(() => host.service.grantee.projects()[0]?.status === 'revoked')
    await expect(host.service.grantee.call(grantorId, projectId, 'files.list', {})).rejects.toThrow('已收回')
    editRig.service.grantor.setGrant(granteeId, {
      projectIds: [projectId],
      scopes: ['read'],
      expiresAt: clock + 86400_000,
    })
    expect(editRig.service.store.grant(granteeId, projectId)?.generation).toBe(2)
    await until(() => host.service.grantee.projects()[0]?.status === 'online')
    await expect(host.service.grantee.call(grantorId, projectId, 'files.list', {})).resolves.toBeTruthy()
    host.db.prepare('UPDATE remote_projects SET generation = 1').run()
    await expect(host.service.grantee.call(grantorId, projectId, 'files.list', {})).rejects.toMatchObject({
      code: 'stale-generation',
    })
  })

  it('部分调整不封旧会话，撤销再授权和离线跨过到期后旧会话只能看历史', async () => {
    const { granteeId, grantorId } = await connected()
    const set = (edit: boolean) =>
      editRig.service.grantor.setGrant(granteeId, {
        projectIds: [projectId],
        scopes: edit ? ['read', 'edit'] : ['read'],
        expiresAt: clock + 60000,
      })
    const grantee = host.service.grantee
    const project = remoteProjectId(grantorId, projectId)
    const save = host.db.prepare(
      `INSERT INTO threads (id,project_id,provider,model,permission_mode,title,created_at,updated_at) VALUES (?,?,'codex','local','default','history',0,0)`,
    )
    set(true)
    await until(() => grantee.projects()[0]?.generation === 1)
    save.run('old', project)
    save.run('other', 'prj_local')
    expect(grantee.direct(grantorId)?.origins).toHaveLength(1)
    set(false)
    await until(() => grantee.projects()[0]?.generation === 2)
    expect(grantee.direct(grantorId)?.origins).toEqual([])
    expect(grantee.closedThread('old')).toBe(false)
    await editRig.service.grantor.revoke(granteeId, { projectId })
    set(true)
    await until(() => grantee.projects()[0]?.generation === 3)
    expect(grantee.closedThread('old')).toBe(true)
    expect(grantee.closedThread('other')).toBe(false)
    expect(host.db.prepare('SELECT title FROM threads WHERE id=?').get('old')).toMatchObject({ title: 'history' })
    save.run('next', project)
    clock += 60001
    expect(grantee.direct(grantorId)?.origins).toEqual([])
    set(true)
    await until(() => grantee.projects()[0]?.generation === 4)
    expect(grantee.closedThread('next')).toBe(true)
    const call = (id: string) => grantee.call(grantorId, projectId, 'files.list', {}, id)
    await expect(call('old')).rejects.toMatchObject({ code: 'revoked' })
    await expect(call('next')).rejects.toMatchObject({ code: 'revoked' })
    await expect(call('new')).resolves.toBeTruthy()
    expect(editRig.service.store.auditLog().map((row) => row.session)).toEqual(['new'])
    await editRig.service.grantor.revoke(granteeId, { projectId })
    await until(() => grantee.projects()[0]?.status === 'revoked')
    expect(grantee.direct(grantorId)?.origins).toEqual([])
  })

  it('按原操作复查结果权限，只有改权限也可核对自己的写入，另一项目的改权限不能换直传票', async () => {
    const { granteeId, grantorId } = await connected()
    const other = editRig.projects.add(makeVideoRepo(editRig.data.dir, 'other/copy', 'root')).id
    editRig.service.grantor.setGrant(granteeId, { projectIds: [projectId], scopes: ['edit'], expiresAt: clock + 60000 })
    editRig.service.grantor.setGrant(granteeId, { projectIds: [other], scopes: ['read'], expiresAt: clock + 60000 })
    const grantee = host.service.grantee
    await until(() => grantee.projects().length === 2)
    expect(grantee.direct(grantorId)?.origins).toHaveLength(1)
    await expect(grantee.call(grantorId, other, 'assets.ticket', {})).rejects.toMatchObject({ code: 'scope' })
    const opId = 'op-editonly'
    await grantee.call(
      grantorId,
      projectId,
      'files.write',
      { turn: 't', opId, path: 'own', content: 'ok', expect: ABSENT },
      'mine',
    )
    const lookup = () => grantee.call(grantorId, projectId, 'ops.result', { turn: 't', opId }, 'mine')
    await expect(lookup()).resolves.toMatchObject({ state: 'done', ok: true })
    editRig.db.prepare('UPDATE remote_grants SET scopes=? WHERE project_id=?').run('["read"]', projectId)
    await expect(lookup()).rejects.toMatchObject({ code: 'scope' })
  })

  it('到期、没授权的项目、没授权的类别都被拒，每次都记进操作记录', async () => {
    const { granteeId, grantorId } = await connected()
    editRig.service.grantor.setGrant(granteeId, {
      projectIds: [projectId],
      scopes: ['edit'],
      expiresAt: clock + 60_000,
    })
    await until(() => host.service.grantee.projects()[0])
    await expect(
      host.service.grantee.call(grantorId, projectId, 'files.read', { path: 'index.html' }, '对话 1'),
    ).rejects.toThrow('未获“读”权限')
    host.db
      .prepare(
        "INSERT INTO remote_projects (peer_id, project_id, name, scopes, expires_at, generation, updated_at) VALUES (?, 'prj_other', 'x', '[]', ?, 1, 0)",
      )
      .run(grantorId, clock + 60_000)
    await expect(host.service.grantee.call(grantorId, 'prj_other', 'files.list', {})).rejects.toMatchObject({
      code: 'project-not-granted',
    })
    host.db
      .prepare('UPDATE remote_projects SET expires_at=? WHERE peer_id=? AND project_id=?')
      .run(clock + 180_000, grantorId, projectId)
    clock += 120_000
    await expect(host.service.grantee.call(grantorId, projectId, 'files.list', {})).rejects.toMatchObject({
      code: 'expired',
    })
    const log = editRig.service.store.auditLog()
    expect(log).toHaveLength(3)
    expect(log.every((entry) => !entry.ok && entry.peerName === '主机')).toBe(true)
    expect(log[2]).toMatchObject({ session: '对话 1', kind: 'files.read', target: 'index.html' })
  })

  it('连不上剪辑电脑时请求马上失败，写明连不上谁', async () => {
    const { grantorId } = await granted(['read'])
    editRig.service.grantor.close()
    await until(() => host.service.grantee.projects()[0]?.status === 'offline')
    await expect(host.service.grantee.call(grantorId, projectId, 'files.list', {})).rejects.toThrow('无法连接 剪辑电脑')
  })
})

describe('读剪辑电脑的工程（0207 的读）', () => {
  let grantorId: string
  beforeEach(async () => {
    grantorId = (await granted(['read'])).grantorId
  })

  const call = (op: Parameters<RemoteGrantee['call']>[2], args: Record<string, unknown>) =>
    host.service.grantee.call(grantorId, projectId, op, args, 'thr_1')

  it('列目录、分段读（带哈希）、按名字和内容搜', async () => {
    const list = (await call('files.list', { path: '' })) as { entries: { name: string; kind: string }[] }
    expect(list.entries.map((entry) => entry.name)).toEqual(expect.arrayContaining(['src', 'index.html', '.dfs']))
    const read = (await call('files.read', { path: 'index.html', offset: 2, limit: 1 })) as Record<string, unknown>
    expect(read).toMatchObject({
      binary: false,
      offset: 2,
      text: '<script>tl.to(".card", {x: 1}, 2.5)</script>',
      totalLines: 3,
    })
    expect(read.sha256).toMatch(/^[0-9a-f]{64}$/)
    const byName = (await call('files.search', { query: 'A.JS' })) as { hits: { path: string }[] }
    expect(byName.hits).toEqual([{ path: 'src/a.js' }])
    const byContent = (await call('files.search', { query: 'card', mode: 'content' })) as { hits: unknown[] }
    expect(byContent.hits).toEqual(
      expect.arrayContaining([{ path: 'index.html', line: 2, text: '<script>tl.to(".card", {x: 1}, 2.5)</script>' }]),
    )
  })

  it('二进制只回大小和哈希', async () => {
    writeText(join(projectDir, 'a.bin'), Buffer.from([1, 0, 2, 3]))
    expect(await call('files.read', { path: 'a.bin' })).toMatchObject({ binary: true, size: 4 })
  })

  it('绝对路径、..、盘符、反斜杠、指到项目外的符号链接一律拒绝', async () => {
    const outside = join(editRig.data.dir, 'secret')
    mkdirSync(outside, { recursive: true })
    writeText(join(outside, 'x.txt'), 'secret')
    symlinkSync(outside, join(projectDir, 'escape'))
    for (const path of ['/etc/passwd', '../secret/x.txt', 'C:/x', 'src\\a.js', '~/x', 'src/../../secret/x.txt'])
      await expect(call('files.read', { path })).rejects.toMatchObject({ code: 'bad-path' })
    await expect(call('files.read', { path: 'escape/x.txt' })).rejects.toMatchObject({ code: 'outside' })
    await expect(call('files.list', { path: 'escape' })).rejects.toMatchObject({ code: 'outside' })
    await expect(call('files.read', { path: 'nope.txt' })).rejects.toMatchObject({ code: 'not-found' })
  })

  it('插件只给分镜表、镜头表的只读工具，渲染关键帧的不算读', async () => {
    const tools = (await call('plugin.tools', { plugin: 'shotlist' })) as { tools: { name: string }[] }
    expect(tools.tools.map((tool) => tool.name)).toEqual(['get_shots'])
    await expect(
      call('plugin.call', { plugin: 'shotlist', tool: 'get_shots', arguments: { ids: ['m3'] } }),
    ).resolves.toEqual({
      content: [{ type: 'text', text: 'shotlist:{"name":"get_shots","arguments":{"ids":["m3"]}}' }],
    })
    await expect(call('plugin.call', { plugin: 'shotlist', tool: 'update_shot', arguments: {} })).rejects.toMatchObject(
      {
        code: 'plugin-tool',
      },
    )
    await expect(
      call('plugin.call', { plugin: 'shotlist', tool: 'look_at_keyframes', arguments: {} }),
    ).rejects.toMatchObject({
      code: 'plugin-tool',
    })
    await expect(call('plugin.tools', { plugin: 'styles' })).rejects.toMatchObject({ code: 'plugin-not-readable' })
    expect(editRig.service.store.auditLog()[0]).toMatchObject({ kind: 'plugin.tools', target: 'styles', ok: false })
    expect((await call('plugin.tools', { plugin: 'editor' })) as { tools: unknown[] }).toEqual({ tools: [] })
  })

  it('操作记录写明会话、类别、目标和结果，能导出', async () => {
    await call('files.read', { path: 'index.html' })
    await call('files.read', { path: '../x' }).catch(() => {})
    const [failed, ok] = editRig.service.store.auditLog()
    expect(ok).toMatchObject({
      ok: true,
      kind: 'files.read',
      target: 'index.html',
      session: 'thr_1',
      projectId,
      generation: 1,
    })
    expect(failed).toMatchObject({ ok: false, target: '../x' })
  })
})

describe('在剪辑电脑上检查、截帧、出片（0208）', () => {
  let grantorId: string
  let granteeId: string
  beforeEach(async () => {
    ;({ grantorId, granteeId } = await granted(['read', 'check']))
  })

  const editorCall = (tool: string, args: Record<string, unknown> = {}, opId?: string) =>
    host.service.grantee.call(
      grantorId,
      projectId,
      'plugin.call',
      { plugin: 'editor', tool, arguments: args, turn: 'turn_1', ...(opId ? { opId } : {}) },
      'thr_1',
    )

  it('只授权了检查的只列检查的工具；出片要"出片"的授权；同一个操作 ID 不重跑', async () => {
    const listed = (await host.service.grantee.call(
      grantorId,
      projectId,
      'plugin.tools',
      { plugin: 'editor' },
      'thr_1',
    )) as {
      tools: { name: string; scope: string }[]
    }
    expect(listed.tools.map((tool) => [tool.name, tool.scope])).toEqual([
      ['check_video', 'check'],
      ['grab_frames', 'check'],
    ])
    await editorCall('grab_frames', { at: [1, 2] }, 'op_frames_0001')
    await editorCall('grab_frames', { at: [1, 2] }, 'op_frames_0001')
    expect(pluginCalls).toHaveLength(1)
    await expect(
      host.service.grantee.call(
        grantorId,
        projectId,
        'ops.result',
        { opId: 'op_frames_0001', turn: 'turn_1' },
        'thr_1',
      ),
    ).resolves.toMatchObject({ state: 'done', ok: true })
    await expect(editorCall('render', {}, 'op_render_0001')).rejects.toMatchObject({ code: 'plugin-tool' })
    await expect(editorCall('add_asset', {}, 'op_add_0001')).rejects.toMatchObject({ code: 'plugin-tool' })
    editRig.service.grantor.setGrant(granteeId, {
      projectIds: [projectId],
      scopes: ['read', 'render'],
      expiresAt: clock + 86400_000,
    })
    await until(() => host.service.grantee.projects()[0]?.scopes.includes('render') === true)
    await editorCall('render', { name: '样片' }, 'op_render_0002')
    await editorCall('render', { name: '样片' }, 'op_render_0002')
    expect(pluginCalls.filter((call) => (call.params as { name: string }).name === 'render')).toHaveLength(1)
    expect(pluginCalls.find((call) => (call.params as { name: string }).name === 'render')?.turn).toMatchObject({
      machine: '剪辑电脑',
    })
    await editorCall('render_status', { wait_seconds: 50 })
    expect(pluginCalls.at(-1)?.params).toEqual({ name: 'render_status', arguments: { wait_seconds: 15 } })
    await expect(editorCall('grab_frames', {}, 'op_frames_0002')).rejects.toMatchObject({ code: 'plugin-tool' })
  })
})

describe('主机上的远程出片页（0208）', () => {
  let grantorId: string
  let granteeId: string
  const grant = (scopes: ('read' | 'check' | 'render')[]) =>
    editRig.service.grantor.setGrant(granteeId, { projectIds: [projectId], scopes, expiresAt: clock + 86400_000 })
  beforeEach(async () => {
    const ids = await connected()
    grantorId = ids.grantorId
    granteeId = ids.granteeId
  })

  it('没授权出片：主机不给入口，剪辑电脑也拒绝出片页的每一步', async () => {
    grant(['read', 'check'])
    await until(() => host.service.grantee.projects()[0]?.status === 'online')
    const page = new RemoteRendersPage(host.service.grantee)
    const id = remoteProjectId(grantorId, projectId)
    expect(page.machineOf(id)).toBeNull()
    await expect(page.call(id, { action: 'state' })).resolves.toMatchObject({ ok: false, code: 'no-render' })
    await expect(
      host.service.grantee.call(grantorId, projectId, 'renders.page', { action: 'state' }, 'page'),
    ).rejects.toMatchObject({ code: 'scope' })
    expect(pageCalls).toEqual([])
  })

  it('出片页的开始和停止走操作 ID 和账本，同一个操作只做一次；状态、日志只读；只转出片这几样', async () => {
    grant(['read', 'render'])
    await until(() => host.service.grantee.projects()[0]?.scopes.includes('render') === true)
    const page = new RemoteRendersPage(host.service.grantee)
    const id = remoteProjectId(grantorId, projectId)
    expect(page.machineOf(id)).toBe('剪辑电脑')
    const request = { engine: 'hyperframes', dir: '.', composition: 'index', name: '样片' }
    await expect(page.call(id, { action: 'start', request })).resolves.toEqual({
      ok: true,
      value: { ok: true, id: 'rnd_1' },
    })
    expect(pageCalls[0]).toEqual({
      projectId,
      call: { action: 'start', request, id: undefined, engine: undefined, dir: undefined },
      turn: { thread: `remote:${granteeId}:page`, turn: '', machine: '剪辑电脑' },
    })
    const start = { action: 'start', request, opId: 'op_page_start_01' }
    await host.service.grantee.call(grantorId, projectId, 'renders.page', start, 'page')
    await host.service.grantee.call(grantorId, projectId, 'renders.page', start, 'page')
    expect(pageCalls.filter((call) => (call.call as { action: string }).action === 'start')).toHaveLength(2)
    const query = (turn?: string) =>
      host.service.grantee.call(grantorId, projectId, 'ops.result', { opId: start.opId, turn }, 'page')
    await expect(query()).resolves.toMatchObject({ state: 'done', ok: true })
    await expect(query('t1')).resolves.toBeNull()
    await expect(
      host.service.grantee.call(grantorId, projectId, 'renders.page', { action: 'start', request }, 'page'),
    ).rejects.toMatchObject({ code: 'bad-op-id' })
    await expect(page.call(id, { action: 'state' })).resolves.toEqual({
      ok: true,
      value: { renders: { records: [{ out: 'video/out/a.mp4', log: '~/.cache/x' }] }, engines: null },
    })
    expect(pathScrubber('/w/p', '/w')({ a: ['/w/p/x', '/w/p', '/w/q'], data: '/w/p/raw' })).toEqual({
      a: ['x', '.', '~/q'],
      data: '/w/p/raw',
    })
    await expect(
      host.service.grantee.call(grantorId, projectId, 'renders.page', { action: 'store', id: 'rnd_1' }, 'page'),
    ).rejects.toMatchObject({ code: 'bad-args' })
    const audit = editRig.service.store.auditLog().map((entry) => entry.target)
    expect(audit).toContain('renders/start')
    expect(audit).not.toContain('renders/state')
  })

  it('断线时已打开的出片页不补发新出片，停止写明未确认', async () => {
    grant(['read', 'render'])
    await until(() => host.service.grantee.projects()[0]?.scopes.includes('render') === true)
    const page = new RemoteRendersPage(host.service.grantee)
    const id = remoteProjectId(grantorId, projectId)
    editRig.service.grantor.close()
    await until(() => host.service.grantee.projects()[0]?.status === 'offline')
    expect(page.machineOf(id)).toBe('剪辑电脑')
    const start = page.call(id, {
      action: 'start',
      request: { engine: 'hyperframes', dir: '.', composition: 'index', name: '样片' },
    })
    const cancel = page.call(id, { action: 'cancel' })
    editRig.service.grantor.start()
    await until(() => host.service.grantee.projects()[0]?.status === 'online')
    await expect(start).resolves.toMatchObject({
      ok: false,
      code: 'offline',
      error: expect.stringContaining('无法连接 剪辑电脑'),
    })
    await expect(cancel).resolves.toMatchObject({
      ok: false,
      code: 'offline',
      error: expect.stringContaining('停止未确认'),
    })
    expect(pageCalls).toEqual([])
    expect(editRig.db.prepare('SELECT 1 FROM remote_ops').get()).toBeUndefined()
  })
})

describe('收回时在跑的出片（0211）', () => {
  it('默认让原片做完，重授不能追停，续期和撤权按同一授权期停片', async () => {
    const { granteeId, grantorId } = await granted(['read', 'render'])
    const page = new RemoteRendersPage(host.service.grantee)
    const id = remoteProjectId(grantorId, projectId)
    await page.call(id, { action: 'start', request: {} })
    await editRig.service.grantor.revoke(granteeId)
    expect(pluginCalls).toEqual([])
    const grant = async (days: number) => {
      const next = editRig.service.grantor.setGrant(granteeId, {
        projectIds: [projectId],
        scopes: ['read', 'render'],
        expiresAt: clock + days * 86400_000,
      })
      await until(() => host.service.grantee.projects()[0]?.generation === next.generation)
    }
    await grant(2)
    await page.call(id, { action: 'cancel' })
    await grant(3)
    await page.call(id, { action: 'start', request: {} })
    expect(pageCalls.map(({ turn }) => turn)).toMatchObject([
      { thread: `remote:${granteeId}:page` },
      { thread: `remote:${granteeId}~2:page` },
      { thread: `remote:${granteeId}~2:page` },
    ])
    await editRig.service.grantor.revoke(granteeId, { stopRenders: true })
    expect(pluginCalls).toEqual([
      { params: { name: 'cancel_render', arguments: {} }, turn: { thread: `remote:${granteeId}~2:revoke`, turn: '' } },
    ])
    await grant(1)
    clock += 86400_000
    await grant(1)
    await host.service.grantee.call(
      grantorId,
      projectId,
      'plugin.call',
      { plugin: 'editor', tool: 'cancel_render', turn: 'turn_1', opId: 'op_after_expiry' },
      'thr_1',
    )
    expect(pluginCalls.at(-1)?.turn).toMatchObject({ thread: expect.stringMatching(`^remote:${granteeId}~5:`) })
  })
})

describe('改剪辑电脑的工程（0207 的写）', () => {
  let grantorId: string
  beforeEach(async () => {
    grantorId = (await granted(['read', 'edit'])).grantorId
  })

  const read = async (path: string) =>
    (await host.service.grantee.call(grantorId, projectId, 'files.read', { path }, 'thr_1')) as {
      sha256: string
      text: string
    }
  const once = (op: Parameters<RemoteGrantee['call']>[2], args: Record<string, unknown>, turn = 'turn_1') =>
    host.service.grantee.callOnce(grantorId, projectId, op, { ...args, turn }, 'thr_1', { waitMs: 3000 })
  const disk = (path: string) => readFileSync(join(projectDir, path), 'utf8')

  it('按读到的哈希改；文件在剪辑电脑上被改过就拒绝并给出新哈希，重读后再改', async () => {
    const first = await read('index.html')
    await expect(
      once('files.patch', {
        path: 'index.html',
        edits: [{ old_text: '2.5)', new_text: '2)' }],
        expect: first.sha256,
      }),
    ).resolves.toMatchObject({ path: 'index.html' })
    expect(disk('index.html')).toContain('{x: 1}, 2)')
    writeText(join(projectDir, 'index.html'), `${disk('index.html')}<!-- 负责人改的 -->\n`)
    const stale = once('files.patch', {
      path: 'index.html',
      edits: [{ old_text: '{x: 1}', new_text: '{x: 0.8}' }],
      expect: first.sha256,
    })
    await expect(stale).rejects.toMatchObject({ code: 'changed' })
    await expect(stale).rejects.toThrow('在 剪辑电脑 上被改过')
    const again = await read('index.html')
    await expect(stale).rejects.toThrow(again.sha256)
    await once('files.patch', {
      path: 'index.html',
      edits: [{ old_text: '{x: 1}', new_text: '{x: 0.8}' }],
      expect: again.sha256,
    })
    expect(disk('index.html')).toContain('{x: 0.8}, 2)')
    expect(disk('index.html')).toContain('负责人改的')
  })

  it('新建文件带 absent；已经有了就拒绝；.dfs、.git、项目外和符号链接不给写；原文不唯一要多带上下文', async () => {
    await once('files.write', { path: 'src/new/b.js', content: 'export {}\n', expect: ABSENT })
    expect(disk('src/new/b.js')).toBe('export {}\n')
    await expect(once('files.write', { path: 'src/new/b.js', content: 'x', expect: ABSENT })).rejects.toMatchObject({
      code: 'changed',
    })
    await expect(once('files.write', { path: 'src/c.js', content: 'x' })).rejects.toMatchObject({ code: 'no-hash' })
    for (const path of ['.dfs/project.json', '.git/config', '../x.js', '/etc/passwd'])
      await expect(once('files.write', { path, content: 'x', expect: ABSENT })).rejects.toMatchObject({
        code: expect.stringMatching(/locked-path|bad-path/),
      })
    const outside = tempDir('dfs-remote-outside-')
    symlinkSync(outside.dir, join(projectDir, 'out-link'))
    symlinkSync(join(outside.dir, 'f.txt'), join(projectDir, 'file-link'))
    await expect(once('files.write', { path: 'out-link/f.txt', content: 'x', expect: ABSENT })).rejects.toMatchObject({
      code: 'outside',
    })
    await expect(once('files.write', { path: 'file-link', content: 'x', expect: ABSENT })).rejects.toMatchObject({
      code: 'outside',
    })
    expect(existsSync(join(outside.dir, 'f.txt'))).toBe(false)
    outside.remove()
    writeText(join(projectDir, 'src', 'twice.js'), 'a\na\n')
    const twice = await read('src/twice.js')
    await expect(
      once('files.patch', { path: 'src/twice.js', edits: [{ old_text: 'a', new_text: 'b' }], expect: twice.sha256 }),
    ).rejects.toMatchObject({ code: 'patch-mismatch' })
  })

  it('依赖、仓库、编辑器和运行配置不给写：各层的 node_modules、大小写不同的 .git、借链接写进 .git 都拒绝；包清单、锁文件和助手说明照样能写', async () => {
    mkdirSync(join(projectDir, 'node_modules', 'hyperframes', 'dist'), { recursive: true })
    mkdirSync(join(projectDir, '.git', 'hooks'), { recursive: true })
    for (const path of [
      'node_modules/hyperframes/dist/cli.js',
      'video/node_modules/x/index.js',
      '.GIT/hooks/post-checkout',
      '.Dfs/project.json',
      'sub/.git/config',
      '.npmrc',
      'video/.envrc',
      'remotion.config.ts',
      '.vscode/tasks.json',
      '.claude/settings.json',
      '.Codex/config.toml',
    ])
      await expect(once('files.write', { path, content: 'x', expect: ABSENT })).rejects.toMatchObject({
        code: 'locked-path',
      })
    await expect(once('files.write', { path: '.envrc', content: 'x', expect: ABSENT })).rejects.toThrow(
      '这个文件在 剪辑电脑 上只能本机改',
    )
    for (const path of [
      'video/package.json',
      'video/pnpm-lock.yaml',
      'yarn.lock',
      'AGENTS.md',
      'docs/CLAUDE.md',
      'video/.claude/settings.json',
      'sub/.codex/config.toml',
      '.github/workflows/ci.yml',
    ])
      await expect(once('files.write', { path, content: 'x', expect: ABSENT })).resolves.toMatchObject({
        created: true,
      })
    symlinkSync('.git', join(projectDir, 'repo-link'))
    await expect(
      once('files.write', { path: 'repo-link/hooks/pre-commit', content: 'x', expect: ABSENT }),
    ).rejects.toMatchObject({ code: 'locked-path' })
    expect(existsSync(join(projectDir, '.git', 'hooks', 'pre-commit'))).toBe(false)
    expect(lockedPart(['.git.'], 'win32')).toBe('.git.')
    expect(lockedPart(['GIT~1', 'config'], 'win32')).toBe('GIT~1')
    expect(lockedPart(['a.js:stream'], 'win32')).toBe('a.js:stream')
    expect(lockedPart(['con.txt'], 'win32')).toBe('con.txt')
    expect(lockedPart(['node_moduleſ', 'x.js'], 'darwin')).toBe('node_moduleſ')
    expect(lockedPart(['.HUſKY', 'pre-commit'], 'darwin')).toBe('.HUſKY')
    expect(lockedPart(['src', 'package.json'], 'linux')).toBeNull()
    expect(lockedPart(['src', '.claude', 'settings.json'], 'linux')).toBeNull()
  })

  it('撤销过的一轮不再写进来', async () => {
    await once('files.write', { path: 'src/u.js', content: 'u\n', expect: ABSENT }, 'turn_u')
    await host.service.grantee.call(grantorId, projectId, 'turn.undo', { turn: 'turn_u' }, 'thr_1')
    await expect(
      once('files.write', { path: 'src/u2.js', content: 'u\n', expect: ABSENT }, 'turn_u'),
    ).rejects.toMatchObject({ code: 'turn-undone' })
    expect(existsSync(join(projectDir, 'src', 'u2.js'))).toBe(false)
  })

  it.each([true, false])(
    '断线后的结果查询才确认未执行，重发前核对轮次是否仍在 %s',
    async (stillRunning) => {
      const granteeId = editRig.service.store.peers('grantee')[0].id
      const grantee = host.service.grantee
      const links = editRig.service.grantee.links
      const handler = links.host
      if (!handler) throw new Error('host')
      const answer = handler.answer
      const seen: string[] = []
      let running = true
      editRig.busy = '本机正在改'
      handler.answer = async (id, req, signal) => {
        seen.push(req.op)
        const reply = await answer(id, req, signal)
        if (
          req.op === 'ops.result' &&
          reply.t === 'res' &&
          reply.ok &&
          (reply.result as { state: string }).state === 'not-started'
        ) {
          running = stillRunning
          editRig.busy = null
        }
        return reply
      }
      const result = grantee
        .callOnce(
          grantorId,
          projectId,
          'files.write',
          { turn: 't1', path: 'delayed', expect: ABSENT, content: 'ok' },
          'mine',
          { still: () => running, waitMs: 6000 },
        )
        .catch((error) => error)
      await until(() => editRig.db.prepare("SELECT 1 FROM remote_ops WHERE state='running'").get())
      links.link(granteeId)?.socket.terminate()
      const response = await result
      expect(existsSync(join(projectDir, 'delayed'))).toBe(stillRunning)
      expect(seen).toEqual(stillRunning ? ['files.write', 'ops.result', 'files.write'] : ['files.write', 'ops.result'])
      expect(response).toMatchObject(stillRunning ? { created: true } : { code: 'turn-over' })
    },
    10000,
  )

  it.each([true, false])('撤权阻止回传时审计和导出区分插件是否已成功执行 %s', async (executed) => {
    const granteeId = editRig.service.store.peers('grantee')[0].id
    const opId = 'op_plugin_delayed'
    let release = () => {}
    editRig.pluginReply = new Promise<void>((resolve) => {
      release = resolve
    })
    if (!executed) editRig.busy = '请等待'
    const result = host.service.grantee
      .call(grantorId, projectId, 'plugin.call', { plugin: 'shotlist', tool: 'update_shot', turn: 't1', opId }, 'mine')
      .catch((error) => error)
    await until(() => (executed ? pluginCalls.length > 0 : editRig.writes.lookup(granteeId, opId)?.state === 'running'))
    await editRig.service.grantor.revoke(granteeId, { projectId })
    release()
    expect(await result).toMatchObject({ code: 'revoked' })
    expect(pluginCalls).toHaveLength(executed ? 1 : 0)
    expect(editRig.writes.lookup(granteeId, opId)).toMatchObject({ state: 'done', ok: executed })
    const [entry] = editRig.service.store.auditLog()
    expect(entry.ok).toBe(executed)
    expect(entry.detail).toContain('收回')
    expect(entry.detail?.includes('结果未送达')).toBe(executed)
    const app = new Hono<AppEnv>().basePath('/api')
    mountRemoteRoutes(app, editRig.service)
    const csv = await (
      await app.fetch(new Request('http://x/api/remote/audit?format=csv'), { device: null, onHost: true })
    ).text()
    expect(csv).toContain(`,${executed},${entry.detail}`)
  })

  it('直连查询必须带原轮次和会话，同一操作号也不能串用', async () => {
    const opId = 'op_direct_t1'
    const args = { turn: 't1', path: 'one', content: 'ok', expect: ABSENT, opId }
    await host.service.grantee.call(grantorId, projectId, 'files.write', args, 'mine')
    const lookup = (turn?: string, session = 'mine') =>
      host.service.grantee.call(grantorId, projectId, 'ops.result', { opId, turn }, session)
    await expect(lookup('t1')).resolves.toMatchObject({ state: 'done', ok: true })
    editRig.service.grantor.close()
    await until(() => !host.service.grantee.online(grantorId))
    editRig.service.grantor.start()
    await until(() => host.service.grantee.online(grantorId))
    await expect(lookup('t1')).resolves.toMatchObject({ state: 'done', ok: true })
    await expect(lookup('t2')).resolves.toBeNull()
    await expect(lookup()).resolves.toBeNull()
    await expect(lookup('t1', 'other')).resolves.toBeNull()
    await expect(
      host.service.grantee.call(grantorId, projectId, 'files.write', { ...args, turn: 't2' }, 'mine'),
    ).rejects.toMatchObject({ code: 'op-reused' })
  })

  it('同一个操作 ID 只做一次：再来回原结果，参数不同就拒绝；超时后先查结果再决定要不要重发', async () => {
    const first = await read('src/a.js')
    const args = {
      path: 'src/a.js',
      edits: [{ old_text: '1', new_text: '1 + 1' }],
      expect: first.sha256,
      turn: 'turn_1',
    }
    const done = await host.service.grantee.call(
      grantorId,
      projectId,
      'files.patch',
      { ...args, opId: 'op_fixed_0001' },
      'thr_1',
    )
    const repeat = await host.service.grantee.call(
      grantorId,
      projectId,
      'files.patch',
      { ...args, opId: 'op_fixed_0001' },
      'thr_1',
    )
    expect(repeat).toEqual(done)
    expect(disk('src/a.js')).toBe('const card = 1 + 1\n')
    await expect(
      host.service.grantee.call(
        grantorId,
        projectId,
        'files.patch',
        { ...args, path: 'index.html', opId: 'op_fixed_0001' },
        'thr_1',
      ),
    ).rejects.toMatchObject({ code: 'op-reused' })
    const second = await read('src/a.js')
    editRig.busy = '本机改动'
    setTimeout(() => {
      editRig.busy = null
    }, 800).unref()
    const slow = host.service.grantee.callOnce(
      grantorId,
      projectId,
      'files.patch',
      {
        path: 'src/a.js',
        edits: [{ old_text: '1 + 1', new_text: '1 + 1 + 1' }],
        expect: second.sha256,
        turn: 'turn_1',
      },
      'thr_1',
      { waitMs: 5000 },
    )
    await new Promise((resolve) => setTimeout(resolve, 200))
    editRig.service.grantor.confirm(editRig.service.store.peers('grantee')[0].id)
    await expect(slow).resolves.toMatchObject({ path: 'src/a.js' })
    expect(disk('src/a.js')).toBe('const card = 1 + 1 + 1\n')
    const log = editRig.service.store.auditLog()
    expect(log.filter((entry) => entry.kind === 'ops.result').length).toBeGreaterThanOrEqual(1)
    expect(log.filter((entry) => entry.kind === 'files.patch' && entry.ok).length).toBe(3)
  })

  it('剪辑电脑本机的会话在改这个项目时排队，等太久就写明在等谁', async () => {
    editRig.busy = '调整开场'
    const first = await read('src/a.js')
    await expect(
      once('files.patch', { path: 'src/a.js', edits: [{ old_text: '1', new_text: '2' }], expect: first.sha256 }),
    ).rejects.toThrow('本机的会话「调整开场」正在修改项目')
    expect(disk('src/a.js')).toBe('const card = 1\n')
    editRig.busy = null
    await once('files.patch', {
      path: 'src/a.js',
      edits: [{ old_text: '1', new_text: '2' }],
      expect: first.sha256,
    }).catch((error) => expect(error).toMatchObject({ code: 'changed' }))
  })

  it('断线时剪辑电脑上排队还没开始的改动不做、明确记为未执行；接上后同一个操作 ID 照常执行（0211）', async () => {
    const granteeId = editRig.service.store.peers('grantee')[0].id
    const first = await read('src/a.js')
    editRig.busy = '调整开场'
    const args = {
      path: 'src/a.js',
      edits: [{ old_text: '1', new_text: '2' }],
      expect: first.sha256,
      turn: 'turn_1',
      opId: 'op-queued-01',
    }
    const queued = host.service.grantee.call(grantorId, projectId, 'files.patch', args, 'thr_1')
    await until(
      () => editRig.writes.holder(projectId) === null && editRig.writes.lookup(granteeId, 'op-queued-01') !== null,
    )
    editRig.service.grantor.close()
    await expect(queued).rejects.toThrow('无法连接 剪辑电脑')
    await until(() => editRig.writes.lookup(granteeId, 'op-queued-01')?.state === 'not-started')
    editRig.busy = null
    await new Promise((resolve) => setTimeout(resolve, 600))
    expect(disk('src/a.js')).toBe('const card = 1\n')
    editRig.service.grantor.start()
    await until(() => host.service.grantee.projects()[0]?.status === 'online')
    await expect(host.service.grantee.call(grantorId, projectId, 'files.patch', args, 'thr_1')).resolves.toMatchObject({
      path: 'src/a.js',
    })
    expect(disk('src/a.js')).toBe('const card = 2\n')
  })

  it('一轮的改动记在剪辑电脑上；只能撤最近一轮，之后有人动过的文件留着并列出来', async () => {
    const a = await read('src/a.js')
    await once('files.patch', { path: 'src/a.js', edits: [{ old_text: '1', new_text: '2' }], expect: a.sha256 })
    const html = await read('index.html')
    await once('files.patch', {
      path: 'index.html',
      edits: [{ old_text: '2.5)', new_text: '2)' }],
      expect: html.sha256,
    })
    await once('files.write', { path: 'notes.md', content: '一\n二\n', expect: ABSENT })
    const changes = (await host.service.grantee.call(
      grantorId,
      projectId,
      'turn.changes',
      { turn: 'turn_1' },
      'thr_1',
    )) as {
      files: { path: string; status: string; additions: number; deletions: number }[]
    }
    expect(changes.files).toEqual([
      { path: 'src/a.js', previousPath: null, status: 'modified', additions: 1, deletions: 1 },
      { path: 'index.html', previousPath: null, status: 'modified', additions: 1, deletions: 1 },
      { path: 'notes.md', previousPath: null, status: 'added', additions: 2, deletions: 0 },
    ])
    const patch = (await host.service.grantee.call(
      grantorId,
      projectId,
      'turn.patch',
      { turn: 'turn_1', path: 'src/a.js' },
      'thr_1',
    )) as { patch: string }
    expect(patch.patch).toContain('-const card = 1')
    expect(patch.patch).toContain('+const card = 2')
    const later = await read('src/a.js')
    await once(
      'files.patch',
      { path: 'src/a.js', edits: [{ old_text: '2', new_text: '3' }], expect: later.sha256 },
      'turn_2',
    )
    await expect(
      host.service.grantee.call(grantorId, projectId, 'turn.undo', { turn: 'turn_1' }, 'thr_1'),
    ).resolves.toMatchObject({ ok: false, error: expect.stringContaining('最近一轮') })
    writeText(join(projectDir, 'index.html'), `${disk('index.html')}<!-- 负责人后来改的 -->\n`)
    const two = await host.service.grantee.call(grantorId, projectId, 'turn.undo', { turn: 'turn_2' }, 'thr_1')
    expect(two).toMatchObject({ ok: true, paths: ['src/a.js'], kept: [] })
    const one = await host.service.grantee.call(grantorId, projectId, 'turn.undo', { turn: 'turn_1' }, 'thr_1')
    expect(one).toMatchObject({ ok: true, paths: ['src/a.js', 'notes.md'], kept: ['index.html'] })
    expect(disk('src/a.js')).toBe('const card = 1\n')
    expect(existsSync(join(projectDir, 'notes.md'))).toBe(false)
    expect(disk('index.html')).toContain('负责人后来改的')
    await expect(
      host.service.grantee.call(grantorId, projectId, 'turn.undo', { turn: 'turn_1' }, 'thr_1'),
    ).resolves.toMatchObject({ ok: false, error: expect.stringContaining('本轮已撤销') })
  })

  it('一轮中间剪辑电脑本机插进来的改动，撤销这一轮时留着', async () => {
    writeText(join(projectDir, 'src', 'long.js'), ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', ''].join('\n'))
    const first = await read('src/long.js')
    await once('files.patch', {
      path: 'src/long.js',
      edits: [{ old_text: 'b\n', new_text: 'B 远程\n' }],
      expect: first.sha256,
    })
    writeText(join(projectDir, 'src', 'long.js'), disk('src/long.js').replace('f\n', 'F 本机\n'))
    const second = await read('src/long.js')
    await once('files.patch', {
      path: 'src/long.js',
      edits: [{ old_text: 'j\n', new_text: 'J 远程\n' }],
      expect: second.sha256,
    })
    const changes = (await host.service.grantee.call(
      grantorId,
      projectId,
      'turn.changes',
      { turn: 'turn_1' },
      'thr_1',
    )) as {
      files: { additions: number; deletions: number }[]
    }
    expect(changes.files[0]).toMatchObject({ additions: 2, deletions: 2 })
    const patch = (await host.service.grantee.call(
      grantorId,
      projectId,
      'turn.patch',
      { turn: 'turn_1', path: 'src/long.js' },
      'thr_1',
    )) as { patch: string }
    expect(patch.patch).not.toContain('+F 本机')
    await expect(
      host.service.grantee.call(grantorId, projectId, 'turn.undo', { turn: 'turn_1' }, 'thr_1'),
    ).resolves.toMatchObject({ ok: true, paths: ['src/long.js'], kept: [] })
    expect(disk('src/long.js')).toBe(['a', 'b', 'c', 'd', 'e', 'F 本机', 'g', 'h', 'i', 'j', ''].join('\n'))
  })

  it('插件的写工具要"改"的授权，经剪辑电脑的插件执行，带会话和这一轮，操作 ID 去重', async () => {
    const tools = (await host.service.grantee.call(
      grantorId,
      projectId,
      'plugin.tools',
      { plugin: 'shotlist' },
      'thr_1',
    )) as {
      tools: { name: string; readOnly: boolean }[]
    }
    expect(tools.tools.map((tool) => [tool.name, tool.readOnly])).toEqual([
      ['get_shots', true],
      ['update_shot', false],
    ])
    const request = { plugin: 'shotlist', tool: 'update_shot', arguments: { shot: 'm3', version: 2 }, turn: 'turn_1' }
    await host.service.grantee.call(
      grantorId,
      projectId,
      'plugin.call',
      { ...request, opId: 'op_plugin_0001' },
      'thr_1',
    )
    await host.service.grantee.call(
      grantorId,
      projectId,
      'plugin.call',
      { ...request, opId: 'op_plugin_0001' },
      'thr_1',
    )
    expect(pluginCalls).toHaveLength(1)
    expect(pluginCalls[0].turn).toMatchObject({ thread: expect.stringContaining('thr_1'), turn: 'turn_1' })
    await expect(
      host.service.grantee.call(grantorId, projectId, 'plugin.call', request, 'thr_1'),
    ).rejects.toMatchObject({ code: 'bad-op-id' })
  })

  it('轮次结束后还在跑的子代理经桥接写不进去：不记成没有轮次的改动，撤销之后也不会把文件写回来', async () => {
    const bridge = new RemoteBridge(host.service.grantee)
    const key = { peerId: grantorId, projectId }
    const writeNotes = () =>
      bridge.call(
        key,
        'thr_1',
        'write_file',
        { path: 'notes.md', content: '子代理写的\n', expected_sha256: ABSENT },
        'zh',
      )
    bridge.turnOf = () => null
    const refused = await writeNotes()
    expect(refused).toMatchObject({ isError: true, content: [{ text: remoteBridgeText.zh.turnOver }] })
    const plugin = await bridge.call(key, 'thr_1', 'shotlist_update_shot', { shot: 'm3', version: 2 }, 'zh')
    expect(plugin).toMatchObject({ isError: true, content: [{ text: remoteBridgeText.zh.turnOver }] })
    expect(existsSync(join(projectDir, 'notes.md'))).toBe(false)
    expect(pluginCalls).toHaveLength(0)
    bridge.turnOf = () => 'turn_1'
    expect((await writeNotes()).isError).toBeFalsy()
    expect(disk('notes.md')).toBe('子代理写的\n')
  })

  it('只授权了读的，写文件和插件的写工具都拒绝', async () => {
    const granteeId = editRig.service.store.peers('grantee')[0].id
    editRig.service.grantor.setGrant(granteeId, {
      projectIds: [projectId],
      scopes: ['read'],
      expiresAt: clock + 86400_000,
    })
    await until(() => host.service.grantee.projects()[0]?.scopes.length === 1)
    await expect(once('files.write', { path: 'x.md', content: 'x', expect: ABSENT })).rejects.toMatchObject({
      code: expect.stringMatching(/scope|stale-generation/),
    })
    expect(existsSync(join(projectDir, 'x.md'))).toBe(false)
  })
})

describe('拖进远程项目的素材进剪辑电脑的库（0210）', () => {
  let ids: { granteeId: string; grantorId: string }
  const grant = (scopes: ('read' | 'edit')[]) =>
    editRig.service.grantor.setGrant(ids.granteeId, { projectIds: [projectId], scopes, expiresAt: clock + 86400_000 })
  const upload = (args: Record<string, unknown>) =>
    host.service.grantee.call(ids.grantorId, projectId, 'assets.upload', args, 'thr_1')

  beforeEach(async () => {
    ids = await granted(['read', 'edit'])
  })

  it.each([true, false])('浏览器中转单次请求分块时仍用初始授权，首块返回前撤权重授 %s', async (replace) => {
    const app = new Hono<AppEnv>().basePath('/api')
    mountAssetsRelayRoutes(app, host.service.grantee)
    const handler = editRig.service.grantee.links.host
    if (!handler) throw new Error('host')
    const answer = handler.answer
    const seen: unknown[] = []
    handler.answer = async (id, request, signal) => {
      const result = await answer(id, request, signal)
      if (request.op === 'assets.upload') {
        seen.push([request.args.offset, request.generation])
        if (replace && seen.length === 1) {
          await editRig.service.grantor.revoke(ids.granteeId, { projectId })
          grant(['read', 'edit'])
          await until(() => host.service.grantee.projects()[0].generation === 2)
        }
      }
      return result
    }
    const size = 4 * 1024 * 1024
    const url =
      'http://x/api/remote/projects/' +
      encodeURIComponent(remoteProjectId(ids.grantorId, projectId)) +
      '/assets/api/uploads/upl_1'
    const request = new Request(url, {
      method: 'PATCH',
      headers: { [UPLOAD_OFFSET_HEADER]: '0', [UPLOAD_GRANT_HEADER]: '1' },
      body: Buffer.alloc(size + 1),
    })
    const res = await app.fetch(request, { device: null, onHost: true })
    expect(seen).toEqual(
      replace
        ? [[0, 1]]
        : [
            [0, 1],
            [size, 1],
          ],
    )
    expect(await res.json()).toMatchObject(
      replace ? { refused: true, code: 'stale-generation' } : { ok: true, session: { offset: size + 1 } },
    )
  })
  it('中转读完请求体后重新核对代次，重授只能明确新建上传', async () => {
    const app = new Hono<AppEnv>().basePath('/api')
    mountAssetsRelayRoutes(app, host.service.grantee)
    const url =
      'http://x/api/remote/projects/' +
      encodeURIComponent(remoteProjectId(ids.grantorId, projectId)) +
      '/assets/api/upload-batches'
    const create = (grantGeneration: number) =>
      new Request(url, {
        method: 'POST',
        body: JSON.stringify({ target: { kind: 'thread', threadKey: 't', grantGeneration } }),
      })
    const post = async (req: Request) => (await app.fetch(req, { device: null, onHost: true })).json()
    const forwarded = vi.spyOn(host.service.grantee, 'call')
    const first = create(1)
    const read = first.text.bind(first)
    vi.spyOn(first, 'text').mockImplementationOnce(async () => {
      await editRig.service.grantor.revoke(ids.granteeId, { projectId })
      grant(['read', 'edit'])
      await until(() => host.service.grantee.projects()[0].generation === 2)
      return read()
    })
    await expect(post(first)).resolves.toMatchObject({ refused: true, code: 'stale-generation' })
    expect(host.service.grantee.projects()[0].generation).toBe(2)
    await expect(
      post(new Request(url, { method: 'POST', body: JSON.stringify({ target: { kind: 'thread' } }) })),
    ).resolves.toMatchObject({ refused: true, code: 'stale-generation' })
    await expect(post(create(1))).resolves.toMatchObject({ refused: true, code: 'stale-generation' })
    expect(forwarded).not.toHaveBeenCalled()
    await expect(
      upload({ method: 'POST', path: 'api/upload-batches', json: { target: { kind: 'thread', grantGeneration: 1 } } }),
    ).rejects.toMatchObject({ code: 'stale-generation' })
    expect(relayCalls).toHaveLength(0)
    await expect(post(create(2))).resolves.toMatchObject({ ok: true })
    expect(relayCalls).toHaveLength(1)
  })
  it('直传转中转及断线续传只能取回同一授权的批次和文件', async () => {
    const { grantee } = host.service
    const ticket = async () =>
      (await grantee.call(ids.grantorId, projectId, 'assets.ticket', { device: 'phone' })) as { token: string }
    const server = serve(editRig)
    const origin = await listen(server)
    const direct = (token: string, path: string, init?: RequestInit) =>
      fetch(`${origin}/api/remote/direct/${token}/${path}`, init)
    const resume = () => upload({ method: 'POST', path: 'api/uploads/upl_1/resume', device: 'phone' })
    const lastScope = () => peerScopeOf((relayCalls.at(-1)?.context as { device: string } | undefined)?.device)
    try {
      const old = await ticket()
      await direct(old.token, 'api/upload-batches/ba_1/resume', {
        method: 'POST',
        headers: { [UPLOAD_GRANT_HEADER]: '1' },
      })
      const scope = lastScope()
      expect(scope).toBeTruthy()
      await resume()
      expect(lastScope()).toBe(scope)
      editRig.service.grantor.close()
      await until(() => !grantee.online(ids.grantorId))
      editRig.service.grantor.start()
      await until(() => grantee.online(ids.grantorId))
      await resume()
      expect(lastScope()).toBe(scope)
      await editRig.service.grantor.revoke(ids.granteeId, { projectId })
      grant(['read', 'edit'])
      await until(() => grantee.projects()[0].generation === 2)
      const oldResponse = await direct(old.token, 'api/health')
      expect(await oldResponse.json()).toMatchObject({ unreachable: true })
      await resume()
      expect(lastScope()).not.toBe(scope)
      const renewed = lastScope()
      const fresh = await ticket()
      const delayed = await direct(fresh.token, 'api/upload-batches', {
        method: 'POST',
        body: JSON.stringify({ target: { kind: 'thread', grantGeneration: 1 } }),
      })
      expect(delayed.status).toBe(400)
      await direct(fresh.token, 'api/upload-batches/ba_2/resume', {
        method: 'POST',
        headers: { [UPLOAD_GRANT_HEADER]: '2' },
      })
      expect(lastScope()).toBe(renewed)
    } finally {
      await closeServer(server)
    }
  })

  it('经连接中转时按主机的设备记；只有"改"的授权能传，只读的拒绝', async () => {
    await upload({ method: 'GET', path: 'api/upload-batches', device: 'tab#1' })
    expect(relayCalls[0]?.context).toEqual({
      projectId,
      peerId: ids.granteeId,
      peerName: '主机',
      device: `peer:${ids.granteeId}~${projectId}~1:tab#1`,
    })
    grant(['read'])
    await until(() => host.service.grantee.projects()[0]?.scopes.length === 1)
    await expect(upload({ method: 'GET', path: 'api/upload-batches' })).rejects.toMatchObject({ code: 'scope' })
    expect(relayCalls).toHaveLength(1)
  })

  it('直传：票据只能经连接拿到；剪辑电脑每次都核对授权，少了"改"就拒绝，收回后旧票据作废', async () => {
    expect(host.service.grantee.direct(ids.grantorId)?.origins).toEqual(['http://127.0.0.1:1'])
    const ticket = (await host.service.grantee.call(ids.grantorId, projectId, 'assets.ticket', {
      device: 'phone',
    })) as {
      token: string
    }
    const directServer = serve(editRig)
    const base = `${await listen(directServer)}/api/remote/direct/${ticket.token}/`
    try {
      const health = await fetch(`${base}api/health`)
      expect(await health.json()).toEqual({ ok: true, fingerprint: editRig.service.identity.fingerprint })
      expect((await fetch(`${base}api/assets`)).status).toBe(404)
      const sent = await fetch(`${base}api/uploads/upl_1`, {
        method: 'PATCH',
        headers: { [UPLOAD_GRANT_HEADER]: '1' },
        body: Buffer.alloc(10),
      })
      expect(sent.status).toBe(200)
      expect(relayCalls.at(-1)).toMatchObject({
        context: { device: `peer:${ids.granteeId}~${projectId}~1:phone`, projectId },
        input: { path: 'api/uploads/upl_1', bytes: 10 },
      })
      const probe = (url: string) => fetch(url).then((res) => res.json())
      expect(await probe(`${base.replace(ticket.token, 'forged')}api/health`)).toMatchObject({
        code: 'no-grant',
        unreachable: true,
      })
      grant(['read'])
      expect(await probe(`${base}api/health`)).toMatchObject({ code: 'scope', unreachable: true })
      grant(['read', 'edit'])
      expect(await probe(`${base}api/health`)).toMatchObject({ code: 'stale-generation', unreachable: true })
      editRig.service.grantor.revoke(ids.granteeId)
      expect(await probe(`${base}api/health`)).toMatchObject({ code: 'no-grant' })
      grant(['read', 'edit'])
      expect(await probe(`${base}api/health`)).toMatchObject({ code: 'no-grant' })
    } finally {
      await closeServer(directServer)
    }
  })
})

describe('远程会话用上主机库里的素材（0210）', () => {
  const LOCAL = 'ast_01ARZ3NDEKTSV4RRFFQ69G5FAV'
  const THERE = 'ast_01BX5ZZKBKACTAV9WEVGEMMVRZ'
  const SHIPPED = 'ast_01DX5ZZKBKACTAV9WEVGEMMVRZ'
  let grantorId: string
  let bridge: RemoteBridge
  let ships: string[]
  let shipAnswer: Awaited<ReturnType<AssetShipper['ship']>>
  const localCalls: { tool: string; args: unknown }[] = []

  beforeEach(async () => {
    grantorId = (await granted(['read', 'edit'])).grantorId
    ships = []
    localCalls.length = 0
    shipAnswer = { ok: true, id: SHIPPED }
    bridge = new RemoteBridge(host.service.grantee)
    bridge.turnOf = () => 'turn_1'
    bridge.assets = {
      attached: (threadId, id) => threadId === 'thr_1' && id === LOCAL,
      here: () => '主机',
      local: {
        file: async () => ({
          name: 'audio.mp3',
          size: 42,
          hash: 'hash',
          mimeType: 'audio/mpeg',
          path: '/private/test/audio.mp3',
        }),
        tools: async () => [],
        call: async (tool, args) => {
          localCalls.push({ tool, args })
          return { content: [{ type: 'text', text: 'local' }] }
        },
      },
      shipper: {
        isLocal: async (id: string) => id === LOCAL,
        ship: async (_key: unknown, _thread: string, id: string) => {
          ships.push(id)
          return shipAnswer
        },
      } as unknown as AssetShipper,
    }
  })

  const key = () => ({ peerId: grantorId, projectId })
  const text = (result: { content?: unknown }) => (result.content as { text: string }[])[0]?.text

  it('远程附件只给本会话按 ID 取内容，不开放整库、第三台或原件路径', async () => {
    const get = async (threadId: string, tool: string, args: Record<string, unknown>) =>
      bridge.call(key(), threadId, `assets_${tool}`, args, 'zh')
    const metadata = await get('thr_1', 'get_asset', { id: LOCAL })
    expect(JSON.parse(text(metadata))).toEqual({
      id: LOCAL,
      name: 'audio.mp3',
      size: 42,
      hash: 'hash',
      mimeType: 'audio/mpeg',
    })
    expect((await get('thr_1', 'find_assets', {})).isError).toBe(true)
    expect((await get('thr_2', 'get_asset', { id: LOCAL })).isError).toBe(true)
    expect((await get('thr_1', 'look_at_asset', { asset_ids: [LOCAL, THERE] })).isError).toBe(true)
    expect((await get('thr_1', 'transcribe_asset', { asset_id: `remote~third~${THERE}` })).isError).toBe(true)
    expect((await get('thr_1', 'get_asset_file', { asset_id: 'unknown' })).isError).toBe(true)
    expect(localCalls).toEqual([])
    await get('thr_1', 'transcribe_asset', { asset_id: LOCAL })
    expect(localCalls).toEqual([{ tool: 'transcribe_asset', args: { asset_id: LOCAL } }])
  })

  describe('剪口播（0235）', () => {
    const segments = [{ start: 0, end: 1.5, text: '开头' }]
    const cut = (asset_id: string, thread = 'thr_1') =>
      bridge.call(key(), thread, 'assets_cut_voiceover', { asset_id, segments, gap: 0.2 }, 'zh')
    const setScopes = async (scopes: RemoteScope[]) => {
      const peer = editRig.service.store.peers('grantee')[0]
      const before = host.service.grantee.projects()[0].generation
      editRig.service.grantor.setGrant(peer.id, { projectIds: [projectId], scopes, expiresAt: clock + 90000 })
      await until(() => host.service.grantee.projects()[0].generation > before)
    }
    const cutTool = { name: 'cut_voiceover', description: '剪', inputSchema: { type: 'object' as const } }

    beforeEach(() => {
      editRig.visible = (projects, id) => projects.includes(projectId) && [THERE, SHIPPED].includes(id)
      if (bridge.assets) bridge.assets.local.tools = async () => [cutTool]
    })

    it('项目那台的录音就地剪，新录音的 ID 写明在那台', async () => {
      const result = await cut(`remote~${grantorId}~${THERE}`)
      expect(result.isError).toBeFalsy()
      expect(text(result)).toBe(`剪好了 remote~${grantorId}~${CUT_MADE}`)
      expect(ships).toEqual([])
      expect(localCalls).toEqual([])
      expect(cutCalls).toHaveLength(1)
      expect(cutCalls[0]).toMatchObject({ projectId, args: { asset_id: THERE, segments, gap: 0.2 } })
      expect(cutCalls[0].threadId).not.toBe('thr_1')
      expect(editRig.service.store.auditLog()[0]).toMatchObject({
        kind: 'assets.cut',
        ok: true,
        target: 'assets/cut_voiceover',
      })
    })

    it('交给会话的本机录音先传到项目那台再剪，没传完不剪', async () => {
      shipAnswer = { ok: false, kind: 'pending', name: 'a.wav', bytes: 25, total: 100 }
      expect((await cut(LOCAL)).isError).toBe(true)
      expect(cutCalls).toEqual([])
      shipAnswer = { ok: true, id: SHIPPED }
      expect((await cut(LOCAL)).isError).toBeFalsy()
      expect(cutCalls[0]).toMatchObject({ args: { asset_id: SHIPPED } })
      expect(localCalls).toEqual([])
    })

    it('没交给会话的、第三台的、项目那台没共享的录音都不剪', async () => {
      expect((await cut(LOCAL, 'thr_2')).isError).toBe(true)
      expect((await cut(`remote~third~${THERE}`)).isError).toBe(true)
      expect((await cut(`remote~${grantorId}~ast_01HX5ZZKBKACTAV9WEVGEMMVRZ`)).isError).toBe(true)
      expect(ships).toEqual([])
      expect(cutCalls).toEqual([])
    })

    it('只授权读时不列也不能剪，绕过助手端直接发也被项目那台拒绝', async () => {
      expect((await bridge.tools(key(), 'thr_1', 'zh')).map((tool) => tool.name)).toContain('assets_cut_voiceover')
      await setScopes(['read'])
      expect((await bridge.tools(key(), 'thr_1', 'zh')).map((tool) => tool.name)).not.toContain('assets_cut_voiceover')
      expect(text(await cut(`remote~${grantorId}~${THERE}`))).toBe(remoteBridgeText.zh.cutNotGranted('剪辑电脑'))
      await expect(
        host.service.grantee.call(
          grantorId,
          projectId,
          'assets.cut',
          { arguments: { asset_id: THERE, segments }, turn: 'turn_1', opId: 'op_cut_0001' },
          'thr_1',
        ),
      ).rejects.toMatchObject({ code: 'scope' })
      expect(cutCalls).toEqual([])
    })

    it('等素材插件时授权被收回，不剪', async () => {
      let release = () => {}
      editRig.pluginReply = new Promise<void>((resolve) => {
        release = resolve
      })
      const pending = cut(`remote~${grantorId}~${THERE}`)
      await until(() => remoteReads.length > 0)
      await setScopes(['read'])
      release()
      expect((await pending).isError).toBe(true)
      expect(cutCalls).toEqual([])
    })

    it('那台的工作台没有这个操作时写明要升级', async () => {
      const call = host.service.grantee.callOnce.bind(host.service.grantee)
      vi.spyOn(host.service.grantee, 'callOnce').mockImplementation((peer, project, op, ...rest) =>
        op === 'assets.cut'
          ? Promise.reject(new RemoteError('unknown-op', '未知操作'))
          : call(peer, project, op, ...rest),
      )
      expect(text(await cut(`remote~${grantorId}~${THERE}`))).toBe(remoteBridgeText.zh.cutUnsupported('剪辑电脑'))
    })
  })

  it('跨机的 get_asset_file 照 0209 故事的说法：原件在哪台，用上时会传到项目那台；项目那台的直接用', async () => {
    const here = await bridge.call(key(), 'thr_1', 'assets_get_asset_file', { asset_id: LOCAL }, 'zh')
    expect(here.isError).toBe(true)
    expect(text(here)).toBe(remoteBridgeText.zh.originHere('主机', '剪辑电脑'))
    expect(text(here)).toContain('原件在 主机')
    expect(text(here)).toContain('需要时用上它')
    expect(text(here)).toContain('会传到项目那台 剪辑电脑')
    const there = await bridge.call(
      key(),
      'thr_1',
      'assets_get_asset_file',
      { asset_id: `remote~${grantorId}~${THERE}` },
      'en',
    )
    expect(text(there)).toBe(remoteBridgeText.en.originProject('剪辑电脑'))
    expect(localCalls).toEqual([])
  })

  it.each(['轮次结束', '更新授权', '到期', '授权不变'])(
    '等待素材准备后首次发送插件写入前核对原轮次和授权：%s',
    async (change) => {
      const shipper = bridge.assets?.shipper
      if (!shipper) throw new Error('shipper')
      let release = () => {}
      let waiting = false
      shipper.ship = async () => {
        waiting = true
        await new Promise<void>((resolve) => {
          release = resolve
        })
        return shipAnswer
      }
      const request = bridge.call(key(), 'thr_1', 'shotlist_update_shot', { asset: LOCAL }, 'zh')
      await until(() => waiting)
      if (change === '到期') clock += 86400_001
      if (change === '轮次结束') bridge.turnOf = () => null
      if (change === '更新授权') {
        const peer = editRig.service.store.peers('grantee')[0]
        editRig.service.grantor.setGrant(peer.id, {
          projectIds: [projectId],
          scopes: ['read', 'edit'],
          expiresAt: clock + 90000,
        })
        await until(() => host.service.grantee.projects()[0].generation === 2)
      }
      release()
      const result = await request
      expect(pluginCalls).toHaveLength(change === '授权不变' ? 1 : 0)
      expect(Boolean(result.isError)).toBe(change !== '授权不变')
    },
  )

  it('判断素材来源时轮次已结束，不启动传输', async () => {
    const shipper = bridge.assets?.shipper
    if (!shipper) throw new Error('shipper')
    shipper.isLocal = async () => {
      bridge.turnOf = () => null
      return true
    }
    const result = await bridge.call(key(), 'thr_1', 'shotlist_update_shot', { asset: LOCAL }, 'zh')
    expect(result.isError).toBe(true)
    expect(ships).toEqual([])
    expect(pluginCalls).toHaveLength(0)
  })

  it('只读的工具不传；写入先把主机的素材传过去，换成那台的 ID 再写，项目那台自己的去掉前缀', async () => {
    await bridge.call(key(), 'thr_1', 'shotlist_get_shots', { asset: LOCAL }, 'zh')
    expect(ships).toEqual([])
    await bridge.call(
      key(),
      'thr_1',
      'shotlist_update_shot',
      { shot: 'm3', asset: LOCAL, also: `remote~${grantorId}~${THERE}` },
      'zh',
    )
    expect(ships).toEqual([LOCAL])
    expect(pluginCalls.at(-1)?.params).toMatchObject({
      name: 'update_shot',
      arguments: { shot: 'm3', asset: SHIPPED, also: THERE },
    })
  })

  it('还没传完、传不成、或者用了第三台的素材：这次不写，写明原因', async () => {
    shipAnswer = { ok: false, kind: 'pending', name: 'a.mp4', bytes: 25, total: 100 }
    const pending = await bridge.call(key(), 'thr_1', 'shotlist_update_shot', { asset: LOCAL }, 'zh')
    expect(text(pending)).toBe(remoteBridgeText.zh.shipPending('a.mp4', '剪辑电脑', '25%'))
    shipAnswer = { ok: false, kind: 'failed', name: 'a.mp4', error: '核对不上' }
    expect(text(await bridge.call(key(), 'thr_1', 'shotlist_update_shot', { asset: LOCAL }, 'zh'))).toBe('核对不上')
    const elsewhere = await bridge.call(
      key(),
      'thr_1',
      'shotlist_update_shot',
      { asset: `remote~peer9~${THERE}` },
      'zh',
    )
    expect(text(elsewhere)).toBe(remoteBridgeText.zh.elsewhereAsset(`remote~peer9~${THERE}`))
    expect(pluginCalls.filter((call) => (call.params as { name?: string }).name === 'update_shot')).toEqual([])
  })
})

describe('剪辑电脑重启后结果不明的操作（0211）', () => {
  it('先核对文件哈希：已写成的回原结果并补记这一轮，没写的标记未执行让同一个操作 ID 能重发，对不上的和插件的标需要确认', async () => {
    const db = editRig.db
    const dir = join(editRig.data.dir, 'home', 'remote', 'writes')
    const root = projectDir
    const peer = 'peer-a'
    const key = { peerId: peer, projectId, session: 's1', turn: 't1' }
    const file = { kind: 'file', root, projectId, session: key.session, turn: key.turn } as const
    const hang = () => new Promise<never>(() => {})
    const before = editRig.writes
    const interrupt = (opId: string, path: string) => {
      const args = { path, content: 'A\n', expect: ABSENT, opId }
      void before.once(
        peer,
        opId,
        opId,
        () => {
          before.write(root, key, args)
          return hang()
        },
        file,
      )
    }
    interrupt('op-written-1', 'a.txt')
    interrupt('op-changed-1', 'b.txt')
    interrupt('op-planned-1', 'planned')
    interrupt('op-restored', 'restored')
    void before.once(peer, 'op-not-run-1', 'd2', hang, file)
    void before.once(peer, 'op-render-1', 'd4', hang, { kind: 'plugin', plugin: 'editor', tool: 'render' })
    await until(() => existsSync(join(root, 'restored')))
    db.prepare("DELETE FROM remote_turn_writes WHERE path IN ('a.txt', 'planned')").run()
    const staged = db
      .prepare("SELECT check_info ->> '$.plan.staged' AS name FROM remote_ops WHERE op_id = 'op-planned-1'")
      .get()
    renameSync(join(root, 'planned'), join(root, String(staged?.name)))
    writeText(join(root, 'b.txt'), 'someone else\n')
    rmSync(join(root, 'restored'))

    const after = new RemoteWrites({ db, dir, name: () => '剪辑电脑' })
    expect(after.lookup(peer, 'op-written-1')).toMatchObject({
      state: 'done',
      ok: true,
      result: { path: 'a.txt', created: true },
    })
    expect(after.lookup(peer, 'op-restored')).toMatchObject({ state: 'done', ok: false, code: 'needs-confirm' })
    expect((await after.changes(key)).files.map((row) => row.path)).toContain('a.txt')
    expect(after.lookup(peer, 'op-planned-1')).toMatchObject({ state: 'not-started' })
    expect(existsSync(join(root, String(staged?.name)))).toBe(false)
    expect(after.lookup(peer, 'op-not-run-1')).toMatchObject({ state: 'not-started' })
    expect(await after.once(peer, 'op-not-run-1', 'd2', async () => 'ran again', file)).toBe('ran again')
    expect(after.lookup(peer, 'op-changed-1')).toMatchObject({ state: 'done', ok: false, code: 'needs-confirm' })
    expect(after.lookup(peer, 'op-changed-1')?.error).toContain('b.txt')
    expect(after.lookup(peer, 'op-render-1')).toMatchObject({ state: 'done', ok: false, code: 'needs-confirm' })
    expect(after.lookup(peer, 'op-render-1')?.error).toContain('render_status')
    await expect(after.once(peer, 'op-changed-1', 'op-changed-1', async () => 'again')).rejects.toMatchObject({
      code: 'needs-confirm',
    })
  })

  it('同一轮写回先前内容，重启只补缺的那一笔，撤销保留后来被改过的文件', async () => {
    const { db, writes } = editRig
    const key = { peerId: 'peer-a', projectId, session: 's1', turn: 't1' }
    const file = { kind: 'file', root: projectDir, projectId, session: key.session, turn: key.turn } as const
    const write = (path: string, from: string, to: string, opId: string, interrupt = false) => {
      const args = { path, content: to, expect: fileHash(Buffer.from(from)), opId }
      return writes.once(
        key.peerId,
        opId,
        opId,
        async () => {
          const result = writes.write(projectDir, key, args)
          return interrupt ? new Promise<never>(() => {}) : result
        },
        file,
      )
    }
    for (const path of ['repeat', 'same', 'legacy', 'saved', 'recorded']) {
      writeText(join(projectDir, path), 'A\n')
      await write(path, 'A\n', 'B\n', `${path}-first`)
      const repeated = path === 'repeat' || path === 'saved'
      if (repeated) await write(path, 'B\n', 'C\n', `${path}-second`)
      else writeText(join(projectDir, path), 'A\n')
      void write(path, repeated ? 'C\n' : 'A\n', 'B\n', `${path}-last`, true)
    }
    await until(() => readFileSync(join(projectDir, 'recorded'), 'utf8') === 'B\n')
    db.prepare("DELETE FROM remote_ops WHERE op_id = 'same-first'").run()
    db.prepare(
      "UPDATE remote_ops SET check_info = json_remove(check_info, '$.plan.lastWriteId', '$.plan.staged', '$.plan.original') WHERE op_id LIKE 'legacy-%'",
    ).run()
    writeText(join(projectDir, 'saved'), 'C\n')
    for (const path of ['repeat', 'same', 'legacy', 'saved'])
      db.prepare(
        'DELETE FROM remote_turn_writes WHERE id = (SELECT max(id) FROM remote_turn_writes WHERE path = ?)',
      ).run(path)

    const restart = (now = Date.now) =>
      new RemoteWrites({ db, now, dir: join(editRig.data.dir, 'home', 'remote', 'writes'), name: () => '剪辑电脑' })
    expect(restart().lookup(key.peerId, 'repeat-last')).toMatchObject({ state: 'done', ok: true })
    const reopened = restart()
    expect(reopened.lookup(key.peerId, 'saved-last')).toMatchObject({ state: 'done', code: 'needs-confirm' })
    expect((await reopened.changes(key)).files).toMatchObject([
      { path: 'repeat', additions: 3, deletions: 3 },
      { path: 'same', additions: 2, deletions: 2 },
      { path: 'legacy', additions: 2, deletions: 2 },
      { path: 'saved', additions: 2, deletions: 2 },
      { path: 'recorded', additions: 2, deletions: 2 },
    ])
    expect(reopened.patchOf(key, 'repeat').patch).toContain('-C\n+B')
    writeText(join(projectDir, 'same'), 'later\n')
    const expired = restart(() => Date.now() + OP_KEEP_MS + 1)
    expect(expired.lookup(key.peerId, 'saved-last')).toBeNull()
    expect(await expired.undo(projectDir, key, false)).toMatchObject({
      paths: ['repeat', 'legacy', 'recorded'],
      kept: ['same', 'saved'],
    })
    expect(readFileSync(join(projectDir, 'repeat'), 'utf8')).toBe('A\n')
    expect(readFileSync(join(projectDir, 'saved'), 'utf8')).toBe('C\n')
    expect(readFileSync(join(projectDir, 'same'), 'utf8')).toBe('later\n')
  })
})

describe('远程操作算进有活在跑（0211、0195）', () => {
  it('剪辑电脑上远程操作做着的时候算在写，做完、失败都放开', async () => {
    let writing = 0
    const writes = new RemoteWrites({
      db: editRig.db,
      dir: join(editRig.data.dir, 'home', 'remote', 'writes'),
      name: () => '剪辑电脑',
      activity: () => {
        writing++
        return () => {
          writing--
        }
      },
    })
    let finish = () => {}
    const running = writes.once(
      'peer-a',
      'op-activity-1',
      'd1',
      () => new Promise<void>((resolve) => (finish = resolve)),
    )
    await until(() => writing === 1)
    finish()
    await running
    expect(writing).toBe(0)
    await expect(
      writes.once('peer-a', 'op-activity-2', 'd2', async () => {
        throw new Error('坏了')
      }),
    ).rejects.toThrow('坏了')
    expect(writing).toBe(0)
  })
})

describe('版本对不上（0211）', () => {
  it('重连查到同号镜头写入未执行，接口已变就不补发，分镜和出片结果仍可读', async () => {
    const { grantorId, granteeId } = await granted(['read', 'edit', 'render'])
    const { grantee } = host.service
    const { grantor, store } = editRig.service
    editRig.busy = '本机正在改'
    const pending = grantee.callOnce(
      grantorId,
      projectId,
      'plugin.call',
      { plugin: 'shotlist', tool: 'update_shot', turn: 't1', arguments: { frame_html: 'D', seconds: 4 } },
      'mine',
    )
    const op = await until(() => editRig.db.prepare("SELECT op_id FROM remote_ops WHERE state='running'").get())
    const opId = String(op.op_id)
    grantor.close()
    await until(() => editRig.writes.lookup(granteeId, opId)?.state === 'not-started')
    editRig.service.grantee.pluginVersions.shotlist = 2
    editRig.busy = null
    grantor.start()
    await expect(pending).rejects.toMatchObject({ code: 'plugin-version' })
    const audit = store.auditLog()
    expect(audit[0]).toMatchObject({ kind: 'ops.result', target: opId })
    expect(audit.filter((entry) => entry.kind === 'plugin.call')).toHaveLength(1)
    expect(pluginCalls).toHaveLength(0)
    for (const [plugin, tool] of [
      ['storyboard', 'get_shots'],
      ['editor', 'render_status'],
    ])
      await expect(grantee.call(grantorId, projectId, 'plugin.call', { plugin, tool }, 'mine')).resolves.toMatchObject({
        content: expect.any(Array),
      })
    expect(pluginCalls).toHaveLength(2)
  })

  it('同名镜头工具换版后旧参数不发送，旧端漏报也不执行，其他工具与结果可读', async () => {
    const { grantorId, granteeId } = await granted(['read', 'edit', 'check', 'render'])
    const { grantee } = host.service
    const { grantor } = editRig.service
    const bridge = new RemoteBridge(grantee)
    bridge.turnOf = () => 't1'
    const key = { peerId: grantorId, projectId }
    const names = async () => (await bridge.tools(key, 'thr', 'zh')).map((tool) => tool.name)
    const call = (tool: string) =>
      bridge.call(key, 'thr', tool, { shot: 's3', version: 3, frame_html: 'D', seconds: 4 }, 'zh')
    const reconnect = async (version: number) => {
      grantor.close()
      await until(() => !grantee.online(grantorId))
      Object.assign(editRig.service.grantee.pluginVersions, { shotlist: version, editor: version })
      grantor.start()
      await until(() => grantee.online(grantorId))
    }
    expect(await names()).toContain('shotlist_update_shot')
    await reconnect(2)
    const before = editRig.service.store.auditLog().length
    expect((await call('shotlist_update_shot')).content[0]).toMatchObject({
      text: expect.stringMatching(/镜头表.*助手端 1.*项目端 2.*升级助手端/),
    })
    for (const name of ['editor_check_video', 'editor_render', 'editor_cancel_render'])
      expect((await call(name)).isError).toBe(true)
    const page = new RemoteRendersPage(grantee)
    const id = remoteProjectId(grantorId, projectId)
    expect(page.machineOf(id)).toBeNull()
    for (const action of ['start', 'cancel'] as const)
      expect(await page.call(id, { action })).toMatchObject({ code: 'plugin-version' })
    expect(editRig.service.store.auditLog()).toHaveLength(before)
    const legacy = (args: Record<string, unknown>, op = 'plugin.call') =>
      editRig.service.grantee.links.host?.answer(
        granteeId,
        {
          t: 'req',
          id: 'old',
          op,
          projectId,
          generation: 1,
          session: 'thr',
          args: { opId: 'legacy_001', turn: 't1', ...args },
        },
        new AbortController().signal,
      )
    const rejected = { ok: false, code: 'plugin-version' }
    await expect(legacy({ plugin: 'shotlist', tool: 'update_shot' })).resolves.toMatchObject(rejected)
    await expect(legacy({ plugin: 'storyboard', tool: 'update_shot', pluginVersion: null })).resolves.toMatchObject(
      rejected,
    )
    await expect(legacy({ action: 'cancel' }, 'renders.page')).resolves.toMatchObject(rejected)
    expect(pageCalls).toHaveLength(0)
    expect(pluginCalls).toHaveLength(0)
    const listed = await names()
    expect(listed.filter((name) => name.startsWith('shotlist_') || name.startsWith('editor_'))).toEqual([
      'editor_render_status',
    ])
    expect(listed).toEqual(expect.arrayContaining(['storyboard_get_shots', 'write_file']))
    expect((await call('editor_render_status')).isError).toBeFalsy()
    await reconnect(1)
    expect(grantee.projects()[0].pluginIssues).toEqual([])
    expect((await call('shotlist_update_shot')).isError).toBeFalsy()
    expect(pluginCalls).toHaveLength(2)
    await expect(legacy({ plugin: 'storyboard', tool: 'get_shots' })).resolves.toMatchObject({ ok: true })
  })

  it('剪辑电脑的远程写协议更新时，主机只能读和看出片结果，写明哪边要升到什么版本', async () => {
    editRig.service.grantor.close()
    editRig.db.close()
    editRig.data.remove()
    editRig = makeSide('剪辑电脑', now, fakeRpc, 2)
    projectDir = makeVideoRepo(editRig.data.dir, 'projects/新品演示 (1)', 'root')
    writeText(join(projectDir, 'index.html'), '<div>m3</div>\n')
    projectId = editRig.projects.add(projectDir).id
    editRig.service.grantor.start()
    const { granteeId, grantorId } = await connected()
    editRig.service.grantor.setGrant(granteeId, {
      projectIds: [projectId],
      scopes: ['read', 'edit', 'check', 'render'],
      expiresAt: clock + 86400_000,
    })
    const view = await until(() => host.service.grantee.projects().find((project) => project.status === 'online'))
    expect(view.scopes).toEqual(['read'])
    expect(view.limited).toContain('主机')
    expect(view.limited).toContain('0.9.0')
    await expect(
      host.service.grantee.call(grantorId, projectId, 'files.read', { path: 'index.html' }, 'thr_1'),
    ).resolves.toMatchObject({ text: '<div>m3</div>\n' })
    await expect(
      host.service.grantee.call(
        grantorId,
        projectId,
        'files.write',
        { path: 'x.md', content: 'x', expect: ABSENT, turn: 't1', opId: 'op_version_0001' },
        'thr_1',
      ),
    ).rejects.toMatchObject({ code: 'version', message: expect.stringContaining('升级到 0.9.0') })
    const tools = (await host.service.grantee.call(
      grantorId,
      projectId,
      'plugin.tools',
      { plugin: 'editor' },
      'thr_1',
    )) as {
      tools: unknown[]
    }
    expect(tools.tools).toEqual([])
    await expect(
      host.service.grantee.call(
        grantorId,
        projectId,
        'plugin.call',
        { plugin: 'editor', tool: 'render', arguments: {}, turn: 't1', opId: 'op_version_0002' },
        'thr_1',
      ),
    ).rejects.toMatchObject({ code: 'version' })
    await host.service.grantee.call(
      grantorId,
      projectId,
      'plugin.call',
      { plugin: 'editor', tool: 'render_status', arguments: {} },
      'thr_1',
    )
    expect(pluginCalls.map((call) => (call.params as { name: string }).name)).toEqual(['render_status'])
    expect(existsSync(join(projectDir, 'x.md'))).toBe(false)
  })
})

describe('按机器读全局插件（0209）', () => {
  it('只交给授权了读的项目；连不上的机器照列、标连不上；没授权读就不列这台', async () => {
    const { granteeId, grantorId } = await granted(['read'])
    const machines = new MachinesRead(host.service.grantee)
    const reply = await machines.read('assets', { machine: null, request: { op: 'find', query: '开箱' } })
    expect(reply.machines).toEqual([
      {
        machine: grantorId,
        name: '剪辑电脑',
        fingerprint: host.service.grantee.projects()[0]?.fingerprint,
        sameName: false,
        scope: [{ project: projectId, key: expect.stringMatching(/^[0-9a-f]{32}$/) }],
        online: true,
        ok: true,
        result: { echoed: { op: 'find', query: '开箱' }, projects: [projectId], machine: '剪辑电脑' },
        error: null,
      },
    ])
    expect(remoteReads[0]).toMatchObject({ pluginId: 'assets' })
    expect(editRig.service.store.auditLog()[0]).toMatchObject({
      kind: 'plugin.remoteRead',
      target: 'assets/find',
      projectId: null,
      ok: true,
    })
    editRig.service.grantor.close()
    await until(() => host.service.grantee.projects()[0]?.status === 'offline')
    expect((await machines.read('assets', { machine: grantorId, request: {} })).machines[0]).toMatchObject({
      online: false,
      ok: false,
      error: '无法连接 剪辑电脑',
    })
    editRig.service.grantor.start()
    editRig.service.grantor.setGrant(granteeId, {
      projectIds: [projectId],
      scopes: ['edit'],
      expiresAt: clock + 86400_000,
    })
    await until(() => host.service.grantee.projects()[0]?.scopes.join() === 'edit')
    expect(machines.machines()).toEqual([])
  })
})

describe('原机插件读了但没给内容（0205 第 8 项、0209）', () => {
  it('送达后插件拒绝、预览转不出、工具报错都记失败并写明已送达和插件的原因，页面和 CSV 一样；在转和读到的照旧记成功', async () => {
    const { grantorId } = await granted(['read'])
    const answers: Record<string, unknown> = {
      refused: { error: 'not shared with this computer', code: 'not-shared' },
      failed: { preview: { state: 'failed', reason: 'no ffmpeg', code: 'no-ffmpeg' } },
      toolError: { result: { isError: true, content: [{ type: 'text', text: 'cannot transcribe' }] } },
      making: { preview: { state: 'making' } },
      ready: { preview: { state: 'ready', offset: 0, data: '' } },
      pending: { pending: true },
    }
    editRig.readAnswer = (request) => answers[(request as { id: string }).id]
    const machines = new MachinesRead(host.service.grantee)
    for (const id of Object.keys(answers)) {
      const reply = await machines.read('assets', { machine: grantorId, request: { op: 'preview', id } })
      expect(reply.machines[0]).toMatchObject({ ok: true, result: answers[id] })
    }
    const rows = editRig.service.store
      .auditLog()
      .filter((row) => row.kind === 'plugin.remoteRead')
      .map((row) => [row.target, row.ok, row.detail])
    expect(rows.toReversed()).toEqual([
      ['assets/preview refused', false, '已送达插件，插件拒绝：not shared with this computer'],
      ['assets/preview failed', false, '已送达插件，没有读出内容：no ffmpeg'],
      ['assets/preview toolError', false, '已送达插件，没有读出内容：cannot transcribe'],
      ['assets/preview making', true, null],
      ['assets/preview ready', true, null],
      ['assets/preview pending', true, null],
    ])
    const app = new Hono<AppEnv>().basePath('/api')
    mountRemoteRoutes(app, editRig.service)
    const listed = (await (
      await app.fetch(new Request('http://x/api/remote/audit'), { device: null, onHost: true })
    ).json()) as { target: string; ok: boolean; detail: string | null }[]
    const csv = await (
      await app.fetch(new Request('http://x/api/remote/audit?format=csv'), { device: null, onHost: true })
    ).text()
    for (const [target, ok, detail] of rows) {
      expect(listed.find((row) => row.target === target)).toMatchObject({ ok, detail })
      expect(csv.split(/\r?\n/)).toContainEqual(
        expect.stringMatching(new RegExp(`,plugin\\.remoteRead,,${target},${ok},${detail ?? ''}$`)),
      )
    }
  })
})

describe('按机器读时带上这台已知的读授权范围（0205、0209）', () => {
  it('同权续期、加别的类别不换；收回再授权、到期再授权、去掉读再加回都换新的；只问一台和连不上时也带', async () => {
    const { granteeId, grantorId } = await connected()
    const second = editRig.projects.add(makeVideoRepo(editRig.data.dir, 'projects/第二个', 'root')).id
    const grant = (ids: string[], scopes: ('read' | 'edit')[] = ['read'], days = 30) =>
      editRig.service.grantor.setGrant(granteeId, { projectIds: ids, scopes, expiresAt: clock + days * 86400_000 })
    const row = (id: string) => host.service.grantee.projects().find((project) => project.projectId === id)
    const settled = async (id: string, generation: number) => {
      await until(() => row(id)?.generation === generation)
    }
    const machines = new MachinesRead(host.service.grantee)
    const scope = async () => {
      const reply = await machines.read('assets', { machine: grantorId, request: { op: 'find' } })
      return Object.fromEntries((reply.machines[0]?.scope ?? []).map((entry) => [entry.project, entry.key]))
    }
    grant([projectId, second])
    await settled(second, 1)
    await until(() => row(projectId)?.status === 'online')
    const first = await scope()
    expect(Object.keys(first).sort()).toEqual([projectId, second].sort())
    expect(first[projectId]).toMatch(/^[0-9a-f]{32}$/)
    expect(first[projectId]).not.toBe(first[second])
    expect(JSON.stringify(first)).not.toContain(granteeId)

    grant([projectId], ['read'], 40)
    await settled(projectId, 2)
    grant([projectId], ['read', 'edit'], 40)
    await settled(projectId, 3)
    expect(await scope()).toEqual(first)

    await editRig.service.grantor.revoke(granteeId, { projectId })
    await until(() => row(projectId)?.status === 'revoked')
    expect(await scope()).toEqual({ [second]: first[second] })
    grant([projectId])
    await until(() => row(projectId)?.status === 'online')
    const regranted = await scope()
    expect(regranted[projectId]).toBeDefined()
    expect(regranted[projectId]).not.toBe(first[projectId])
    expect(regranted[second]).toBe(first[second])

    grant([second], ['edit'])
    await settled(second, 2)
    expect(Object.keys(await scope())).toEqual([projectId])
    grant([second])
    await settled(second, 3)
    const readAgain = (await scope())[second]
    expect(readAgain).not.toBe(first[second])

    editRig.service.grantor.setGrant(granteeId, { projectIds: [second], scopes: ['read'], expiresAt: clock + 1000 })
    await settled(second, 4)
    expect((await scope())[second]).toBe(readAgain)
    clock += 2000
    expect(row(second)?.status).toBe('expired')
    expect(Object.keys(await scope())).toEqual([projectId])
    grant([second])
    await settled(second, 5)
    const renewedAfterExpiry = (await scope())[second]
    expect(renewedAfterExpiry).toBeDefined()
    expect(renewedAfterExpiry).not.toBe(readAgain)

    const all = await machines.read('assets', { machine: null, request: { op: 'find' } })
    expect(all.machines[0]?.scope?.length).toBe(2)
    editRig.service.grantor.close()
    await until(() => row(projectId)?.status === 'offline')
    const offline = await machines.read('assets', { machine: grantorId, request: {} })
    expect(offline.machines[0]).toMatchObject({ online: false, ok: false })
    expect(Object.fromEntries((offline.machines[0]?.scope ?? []).map((entry) => [entry.project, entry.key]))).toEqual({
      [projectId]: regranted[projectId],
      [second]: renewedAfterExpiry,
    })
  })
})

describe('接口', () => {
  it('从别的设备打开看不到授权一节，授权、收回、连接、操作记录的接口都不答', async () => {
    const api = appFor(editRig)
    const view = (await (await api('/remote', {}, false)).json()) as RemoteView
    expect(view.grantor).toBeNull()
    expect(view.identity.fingerprint).toBe(editRig.service.identity.fingerprint)
    const json = { method: 'POST', headers: { 'content-type': 'application/json' } }
    expect(
      (await api('/remote/connect', { ...json, body: JSON.stringify({ address, code: 'x' }) }, false)).status,
    ).toBe(403)
    expect((await api('/remote/grants/peer_x', { ...json, method: 'PUT', body: '{}' }, false)).status).toBe(403)
    expect((await api('/remote/grants/peer_x/revoke', json, false)).status).toBe(403)
    expect((await api('/remote/audit', {}, false)).status).toBe(403)
    expect((await api('/remote/invites', json, false)).status).toBe(403)
    expect((await api('/remote/grantors/peer_x/confirm', json, false)).status).toBe(403)
    expect((await api('/remote/grantors/peer_x', { method: 'DELETE' }, false)).status).toBe(403)
    expect((await api('/remote/grantees/peer_x', { method: 'DELETE' }, false)).status).toBe(403)
    expect((await api('/remote/grantees/peer_x/confirm', json, false)).status).toBe(403)
  })

  it('本机打开时能连、授权、导出 CSV', async () => {
    const api = appFor(editRig)
    const invite = (await (await appFor(host)('/remote/invites', { method: 'POST' })).json()) as RemoteInviteResponse
    expect(invite.identity.fingerprint).toBe(host.service.identity.fingerprint)
    const connected = (await (
      await api('/remote/connect', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ address, code: invite.code }),
      })
    ).json()) as RemoteConnectResponse
    expect(connected).toMatchObject({
      ok: true,
      peer: { name: '主机', confirmed: false, fingerprint: fingerprintOf(host.service.identity.publicKey) },
    })
    const peerId = connected.peer?.id as string
    const bad = await api(`/remote/grants/${peerId}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ projectIds: [], scopes: ['read'], expiresAt: clock + 1000 }),
    })
    expect(await bad.json()).toMatchObject({ error: '至少选一个项目' })
    const pending = await api(`/remote/grants/${peerId}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ projectIds: [projectId], scopes: ['read'], expiresAt: clock + 1000 }),
    })
    expect(await pending.json()).toMatchObject({ code: 'unconfirmed' })
    editRig.service.grantor.confirm(peerId)
    const good = await api(`/remote/grants/${peerId}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ projectIds: [projectId], scopes: ['read'], expiresAt: clock + 1000 }),
    })
    expect(await good.json()).toMatchObject({ generation: 1, scopes: ['read'] })
    editRig.service.store.audit({
      peerId,
      peerName: '主机, "1"',
      generation: 1,
      at: clock,
      session: null,
      kind: 'files.read',
      projectId,
      target: 'a,b',
      ok: true,
      detail: null,
    })
    const csv = await (await api('/remote/audit?format=csv')).text()
    expect(csv.split('\n')[1]).toContain('"主机, ""1"""')
    expect(csv.split('\n')[1]).toContain('"a,b"')
  })

  it('剪辑电脑没出过的路径也认不出相对路径以外的写法', () => {
    expect(relativeParts('')).toEqual([])
    expect(relativeParts('./src//a.js')).toEqual(['src', 'a.js'])
    expect(() => relativeParts(3)).toThrow(RemoteError)
  })
})

describe('身份', () => {
  it('同一个数据目录重启后指纹不变', () => {
    const data = tempDir()
    try {
      const a = loadIdentity(new SecretStore(join(data.dir, 's'), plainSecrets))
      const b = loadIdentity(new SecretStore(join(data.dir, 's'), plainSecrets))
      expect(a.fingerprint).toBe(b.fingerprint)
      expect(a.fingerprint).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/)
    } finally {
      data.remove()
    }
  })
})

describe('分机操作的项目权限（0205，真实直连，模拟已核实的任务和助手调用权）', () => {
  let third: Side
  let otherServer: Server
  let a: string
  let b: string
  let hostProject: string
  let thirdProject: string
  const grant = (id: string, edit: boolean, expiresAt = clock + 60000) =>
    editRig.service.grantor.setGrant(id, {
      projectIds: [projectId],
      scopes: edit ? ['read', 'edit'] : ['read'],
      expiresAt,
    })
  const party = (id: string) => {
    const store = editRig.service.store
    const relation = store.relationship(id)
    if (!relation) throw new Error('missing relationship')
    return {
      peerId: id,
      publicKey: relation.publicKey,
      epoch: relation.epoch,
      generation: store.grant(id, projectId)?.generation ?? 0,
    }
  }
  const bind = (id: string, assets?: string[]) => {
    const task = { id, projectId, assets, session: 'shared', turn: 't1', initiator: party(a), agent: party(b) }
    editRig.tasks.set(id, task)
    return task
  }
  const args = (path: string) => ({ opId: `op_0205_${path}`, turn: 't1', path, content: 'ok', expect: ABSENT })
  const write = (taskId: string | undefined, path: string) =>
    third.service.grantee.call(thirdProject, projectId, 'files.write', args(path), 'shared', undefined, taskId)

  beforeEach(async () => {
    const ids = await connected()
    a = ids.granteeId
    hostProject = ids.grantorId
    third = makeSide('主机', now)
    otherServer = serve(third)
    const peer = await editRig.service.grantor.connect(await listen(otherServer), third.service.grantee.invite().code)
    b = peer.id
    editRig.service.grantor.confirm(b)
    thirdProject = third.service.grantee.peers()[0].id
    third.service.grantee.confirm(thirdProject)
    grant(a, true)
    grant(b, true)
    await until(
      () =>
        third.service.grantee.projects()[0]?.status === 'online' &&
        host.service.grantee.projects()[0]?.status === 'online',
    )
    editRig.agentAllowed = third.agentAllowed = true
  })

  afterEach(async () => {
    editRig.service.grantor.close()
    third.service.grantee.close()
    await closeServer(otherServer)
    third.db.close()
    third.data.remove()
  })

  const clip = 'ast_01JBQ7Z8J3X6V2M4N5P6Q7R8S9'
  const otherClip = 'ast_01JBQ7Z8J3X6V2M4N5P6Q7R8SA'
  const reference = (id: string, taskId?: string, asset = clip) =>
    third.service.grantee.call(
      thirdProject,
      projectId,
      'plugin.call',
      {
        plugin: 'editor',
        tool: 'add_asset',
        arguments: { asset_id: asset },
        turn: 't1',
        opId: `op_reference_${id}`,
      },
      taskId ? 'shared' : 'direct',
      undefined,
      taskId,
    )
  const share = (peer: string, id: string) =>
    editRig.service.grantor.setGrant(peer, { projectIds: [id], scopes: ['read'], expiresAt: clock + 60000 })

  const expectReads = (id: string, ...scopes: string[][]) => {
    expect(
      remoteReads.splice(0).map(({ pluginId, body }) => [pluginId, body.request, body.projects.toSorted()]),
    ).toEqual(scopes.map((projects) => ['assets', { op: 'get', id }, projects.toSorted()]))
  }
  const waitForStep = async (pending: Promise<unknown>, step: string, ready: () => boolean) => {
    let ended: string | undefined
    void pending.then(
      () => {
        ended = '提前成功'
      },
      (error) => {
        ended = error instanceof RemoteError ? error.code : String(error)
      },
    )
    const result = await until(() => ended ?? ready(), 1500).catch((error) => String(error))
    if (result !== true)
      throw new Error(
        `未到达${step}（${result}），素材读取 ${remoteReads.length} 次，插件调用 ${pluginCalls.length} 次`,
      )
  }

  it('普通直连按实际对端获读的项目判断，能跨项目选用，不能借用另一端或整库', async () => {
    const source = editRig.projects.add(makeVideoRepo(editRig.data.dir, 'extra/video', 'root')).id
    editRig.visible = (projects, id) => id === clip && projects.includes(source)
    share(a, source)
    await expect(reference('onlyA')).rejects.toMatchObject({ code: 'asset-not-shared' })
    expectReads(clip, [projectId])
    expect(editRig.service.store.auditLog()[0]).toMatchObject({
      ok: false,
      initiatorId: b,
      peerId: b,
      target: 'editor/add_asset',
    })
    expect(pluginCalls).toHaveLength(0)
    share(b, source)
    await expect(reference('own')).resolves.toHaveProperty('content')
    expectReads(clip, [projectId, source])
    await expect(reference('other', undefined, otherClip)).rejects.toMatchObject({ code: 'asset-not-shared' })
    expectReads(otherClip, [projectId, source])
    expect(pluginCalls).toHaveLength(1)
  })

  it('委托缺清单或编号不在本轮时不查库，两端获读其他项目也不能替代目标项目可见性', async () => {
    const source = editRig.projects.add(makeVideoRepo(editRig.data.dir, 'extra/video', 'root')).id
    for (const peer of [a, b]) share(peer, source)
    const linked = new Set<string>([source])
    editRig.visible = (projects, id) =>
      id === otherClip ? projects.includes(projectId) : id === clip && projects.some((p) => linked.has(p))
    bind('missing')
    await expect(reference('missing', 'missing')).rejects.toMatchObject({ code: 'unverified-task' })
    expect(remoteReads).toHaveLength(0)
    bind('assets', [clip])
    await expect(reference('unlisted', 'assets', otherClip)).rejects.toMatchObject({ code: 'unverified-task' })
    expect(remoteReads).toHaveLength(0)
    await expect(reference('notHere', 'assets')).rejects.toMatchObject({ code: 'unverified-task' })
    expectReads(clip, [projectId])
    expect(pluginCalls).toHaveLength(0)
    linked.add(projectId)
    await expect(reference('here', 'assets')).resolves.toHaveProperty('content')
    expectReads(clip, [projectId], [projectId, source], [projectId, source])
    expect(pluginCalls).toHaveLength(1)
  })

  it('委托排队期间目标移出素材，执行前仍须两端分别可见，不能只核对一方', async () => {
    const first = editRig.projects.add(makeVideoRepo(editRig.data.dir, 'a/video', 'root')).id
    const second = editRig.projects.add(makeVideoRepo(editRig.data.dir, 'b/video', 'root')).id
    bind('assets', [clip, otherClip])
    const inTarget = new Set<string>()
    editRig.visible = (projects, id) =>
      (projects.includes(projectId) && inTarget.has(id)) ||
      (id === clip && (projects.includes(first) || projects.includes(second)))
    const rejectAfterRemoval = async (id: string, asset = clip) => {
      inTarget.add(asset)
      editRig.busy = '本机移出素材'
      const pending = reference(id, 'assets', asset)
      try {
        await waitForStep(
          pending,
          '目标核对后的写队列',
          () => editRig.writes.lookup(b, `op_reference_${id}`)?.state === 'running',
        )
        expectReads(asset, [projectId])
        inTarget.delete(asset)
      } finally {
        editRig.busy = null
      }
      await expect(pending).rejects.toMatchObject({ code: 'asset-not-shared' })
      expect(pluginCalls).toHaveLength(0)
      expect(editRig.service.store.auditLog()[0]).toMatchObject({
        ok: false,
        initiatorId: a,
        peerId: b,
        target: 'editor/add_asset',
      })
    }
    share(a, first)
    await rejectAfterRemoval('onlyA')
    expectReads(clip, [projectId, first], [projectId])
    await editRig.service.grantor.revoke(a, { projectId: first })
    share(b, second)
    await rejectAfterRemoval('onlyB')
    expectReads(clip, [projectId])
    share(a, first)
    await rejectAfterRemoval('other', otherClip)
    expectReads(otherClip, [projectId, first])
    inTarget.add(clip)
    await expect(reference('both', 'assets')).resolves.toHaveProperty('content')
    expectReads(clip, [projectId], [projectId, first], [projectId, second])
    expect(pluginCalls).toHaveLength(1)
  })

  it.each(['source', 'target', 'task'] as const)('查素材期间 %s 更换，旧操作不写，新任务重查', async (change) => {
    const source = editRig.projects.add(makeVideoRepo(editRig.data.dir, 'extra/video', 'root')).id
    for (const peer of [a, b]) share(peer, source)
    bind('assets', [clip])
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    let checkingSource = false
    editRig.visible = async (projects, id) => {
      if (projects.includes(source)) {
        checkingSource = true
        await gate
      }
      return id === clip && projects.includes(projectId)
    }
    const pending = reference('pending', 'assets')
    try {
      await waitForStep(pending, '目标核对后的发起端素材查询', () => checkingSource)
      expectReads(clip, [projectId], [projectId, source])
      if (change === 'task') editRig.agentAllowed = false
      else if (change === 'target') {
        await editRig.service.grantor.revoke(a, { projectId })
        grant(a, true)
      } else {
        await editRig.service.grantor.revoke(a, { projectId: source })
        share(a, source)
      }
    } finally {
      release()
    }
    await expect(pending).rejects.toMatchObject({ code: change === 'task' ? 'unverified-task' : 'stale-generation' })
    expect(remoteReads).toHaveLength(0)
    expect(pluginCalls).toHaveLength(0)
    editRig.agentAllowed = true
    bind('next', [clip])
    await expect(reference('next', 'next')).resolves.toHaveProperty('content')
    expectReads(clip, [projectId], [projectId, source], [projectId, source])
    expect(pluginCalls).toHaveLength(1)
  })

  it('分镜和镜头的新增引用按调用、插件、项目、会话核对，批次中有越界项不交给剪辑', async () => {
    bind('assets', [clip])
    const first = editRig.projects.add(makeVideoRepo(editRig.data.dir, 'a/video', 'root')).id
    const second = editRig.projects.add(makeVideoRepo(editRig.data.dir, 'b/video', 'root')).id
    share(a, first)
    share(b, second)
    const linked = new Set<string>([projectId, first, second])
    editRig.visible = (projects, id) => id === clip && projects.some((p) => linked.has(p))
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    editRig.pluginReply = gate
    const pending = third.service.grantee.call(
      thirdProject,
      projectId,
      'plugin.call',
      {
        plugin: 'shotlist',
        tool: 'update_shot',
        arguments: { shot: 's1', version: 1, html: `<img src="asset:${clip}">` },
        turn: 't1',
        opId: 'op_adopt_assets',
      },
      'shared',
      undefined,
      'assets',
    )
    try {
      await waitForStep(pending, '镜头工具调用', () => pluginCalls.length === 1)
      expectReads(clip, [projectId])
      const { thread, adoption } = pluginCalls[0].turn as { thread: string; adoption: string }
      const caller = { pluginId: 'shotlist', projectId }
      const check = editRig.service.grantor.remoteAdoption
      for (const wrong of [
        { ...caller, pluginId: 'storyboard' },
        { ...caller, projectId: 'another' },
      ])
        await expect(check(wrong, adoption, thread, [clip])).rejects.toMatchObject({ code: 'unverified-task' })
      await expect(check(caller, adoption, 'other', [clip])).rejects.toMatchObject({ code: 'unverified-task' })
      await expect(check(caller, 'old', thread, [clip])).rejects.toMatchObject({ code: 'unverified-task' })
      expect(remoteReads).toHaveLength(0)
      await expect(check(caller, adoption, thread, [clip, otherClip])).rejects.toMatchObject({
        code: 'asset-not-shared',
      })
      expect(remoteReads.map(({ body }) => body.request)).toEqual([
        { op: 'get', id: clip },
        { op: 'get', id: otherClip },
      ])
      remoteReads.length = 0
      const recheck = await check(caller, adoption, thread, [clip])
      recheck()
      expectReads(clip, [projectId, first], [projectId, second])
      linked.delete(projectId)
      const viaSeparateProjects = await check(caller, adoption, thread, [clip])
      viaSeparateProjects()
      expectReads(clip, [projectId, first], [projectId, second])
      linked.add(projectId)
      release()
      await pending
      expect(recheck).toThrow()
      expect(viaSeparateProjects).toThrow()
      await expect(check(caller, adoption, thread, [clip])).rejects.toMatchObject({ code: 'unverified-task' })
    } finally {
      release()
    }
  })

  it('双方独立，不能换任务、换会话、删掉任务关联或用另一端的权限写入', async () => {
    grant(a, false)
    const task = bind('one')
    await expect(write('one', 'no')).rejects.toMatchObject({ code: 'scope' })
    expect(editRig.service.store.auditLog()[0]).toMatchObject({
      initiatorId: a,
      peerId: b,
      projectId,
      session: 'shared',
      kind: 'files.write',
      target: 'no',
      ok: false,
    })
    await expect(write(undefined, 'direct')).rejects.toMatchObject({ code: 'unverified-task' })
    expect(editRig.service.store.auditLog()[0].initiatorId).toBeNull()
    await expect(write('fake', 'fake')).rejects.toMatchObject({ code: 'unverified-task' })
    await expect(
      third.service.grantee.call(thirdProject, projectId, 'files.write', args('wrong'), 'other', undefined, 'one'),
    ).rejects.toMatchObject({ code: 'unverified-task' })
    grant(a, true)
    await expect(write('one', 'old')).rejects.toMatchObject({ code: 'stale-generation' })
    grant(b, false)
    await until(() => third.service.grantee.projects()[0]?.scopes.length === 1)
    bind('two')
    await expect(write('two', 'other')).rejects.toMatchObject({ code: 'scope' })
    grant(b, true)
    await until(() => third.service.grantee.projects()[0]?.scopes.includes('edit'))
    const replaced = bind('three')
    editRig.tasks.set('replacement', { ...replaced, id: 'replacement', initiator: null })
    await expect(write('three', 'replaced')).rejects.toMatchObject({ code: 'unverified-task' })
    await expect(write('replacement', 'from-here')).resolves.toMatchObject({ created: true })
    editRig.tasks.delete('replacement')
    third.agentAllowed = false
    await expect(write('three', 'blocked')).rejects.toMatchObject({ code: 'unverified-task' })
    third.agentAllowed = true
    editRig.agentAllowed = false
    await expect(write('three', 'denied')).rejects.toMatchObject({ code: 'unverified-task' })
    editRig.agentAllowed = true
    editRig.tasks.set('local', { ...task, id: 'local', agent: null, initiator: party(a) })
    const local = {
      t: 'req' as const,
      id: 'r',
      taskId: 'local',
      session: 'shared',
      generation: 0,
      projectId,
      op: 'files.write',
      args: args('same'),
    }
    await expect(editRig.service.grantor.localAgent(local, new AbortController().signal)).resolves.toMatchObject({
      ok: true,
    })
    grant(a, false)
    editRig.tasks.set('local2', { ...task, id: 'local2', agent: null, initiator: party(a) })
    await expect(
      editRig.service.grantor.localAgent(
        { ...local, taskId: 'local2', args: args('nopriv') },
        new AbortController().signal,
      ),
    ).resolves.toMatchObject({ ok: false, code: 'scope' })
    for (const path of ['no', 'replaced', 'direct', 'fake', 'wrong', 'old', 'other', 'blocked', 'denied', 'nopriv'])
      expect(existsSync(join(projectDir, path))).toBe(false)
    expect(readFileSync(join(projectDir, 'same'), 'utf8')).toBe('ok')
  })

  it('只断开发起端继续，移除再加不能用原任务，主体相同也不能借别的会话或项目读旧结果', async () => {
    bind('offline')
    host.service.grantee.close()
    await until(() => !editRig.service.grantor.view().peers.find((p) => p.id === a)?.online)
    await expect(write('offline', 'written')).resolves.toMatchObject({ created: true })
    const opId = args('written').opId
    const result = (session: string, project: string, taskId?: string) =>
      third.service.grantee.call(thirdProject, project, 'ops.result', { opId, turn: 't1' }, session, undefined, taskId)
    await expect(result('shared', projectId, 'offline')).resolves.toMatchObject({ state: 'done' })
    await expect(result('other', projectId)).resolves.toBeNull()
    const another = editRig.projects.add(makeVideoRepo(editRig.data.dir, 'other/video', 'root')).id
    editRig.service.grantor.setGrant(b, { projectIds: [another], scopes: ['read'], expiresAt: clock + 90000 })
    await until(() => third.service.grantee.projects().length === 2)
    await expect(result('other', another)).resolves.toBeNull()
    const old = party(a)
    editRig.service.grantor.forget(a)
    const next = editRig.service.store.saveRelationship({
      name: '主机',
      publicKey: old.publicKey,
      epoch: 'reconnected',
      address: null,
    })
    editRig.service.store.confirmRelationship(next.id)
    grant(next.id, true)
    expect(next.id).not.toBe(old.peerId)
    await expect(write('offline', 'removed')).rejects.toMatchObject({ code: 'no-grant' })
    await editRig.service.grantor.revoke(b, { projectId: another })
    await until(() => third.service.grantee.projects().find((p) => p.projectId === another)?.status === 'revoked')
    expect(editRig.service.store.grant(b, projectId)).toMatchObject({
      generation: 1,
      scopes: ['read', 'edit'],
      revokedAt: null,
    })
    await expect(
      third.service.grantee.call(thirdProject, projectId, 'files.write', args('independent'), 'mine'),
    ).resolves.toMatchObject({ created: true })
  })

  it.each(['recover', 'revoke', 'unknown', 'plugin-upgrade'])(
    '写入后回执丢失，重连只查同一任务的结果，不重放 %s',
    async (mode) => {
      bind('lost')
      const op = mode === 'plugin-upgrade' ? 'plugin.call' : 'files.write'
      const data = op === 'plugin.call' ? { plugin: 'shotlist', tool: 'update_shot', turn: 't1' } : args('receipt')
      const links = editRig.service.grantee.links
      const handler = links.host
      if (!handler) throw new Error('host')
      const answer = handler.answer
      const seen: { taskId?: string; op: string; turn: unknown }[] = []
      handler.answer = async (id, request, signal) => {
        const reply = await answer(id, request, signal)
        if (id !== b) return reply
        seen.push({ taskId: request.taskId, op: request.op, turn: request.args.turn })
        if (request.op === op && seen.length === 1) {
          links.link(b)?.socket.terminate()
          if (mode === 'plugin-upgrade') editRig.service.grantee.pluginVersions.shotlist = 2
          if (mode === 'revoke') grant(a, false)
          if (mode === 'unknown') editRig.db.prepare('DELETE FROM remote_ops WHERE peer_id=?').run(b)
        }
        return reply
      }
      const first = third.service.grantee.callOnce(thirdProject, projectId, op, data, 'shared', {
        taskId: 'lost',
        waitMs: 6000,
      })
      if (mode === 'plugin-upgrade') await expect(first).resolves.toMatchObject({ content: expect.any(Array) })
      else if (mode === 'recover') await expect(first).resolves.toMatchObject({ created: true })
      else await expect(first).rejects.toMatchObject({ code: mode === 'revoke' ? 'stale-generation' : 'op-unfinished' })
      expect(seen).toEqual([
        { taskId: 'lost', op, turn: 't1' },
        { taskId: 'lost', op: 'ops.result', turn: 't1' },
      ])
      if (mode === 'plugin-upgrade') {
        expect(pluginCalls).toHaveLength(1)
        return
      }
      expect(readFileSync(join(projectDir, 'receipt'), 'utf8')).toBe('ok')
      expect(editRig.db.prepare('SELECT * FROM remote_turn_writes WHERE peer_id=?').all(b)).toHaveLength(1)
    },
    10000,
  )

  it.each(['initiator', 'agent', 'expiry', 'call', 'undo'])(
    '等待时取消受影响的任务 %s，另一个获准请求照常完成',
    async (mode) => {
      bind('queued')
      const store = editRig.service.store
      if (mode === 'undo') await write('queued', 'first')
      editRig.busy = 'local'
      const pending =
        mode === 'undo'
          ? third.service.grantee.call(
              thirdProject,
              projectId,
              'turn.undo',
              { turn: 't1' },
              'shared',
              undefined,
              'queued',
            )
          : write('queued', 'queue')
      const denied = expect(pending).rejects.toMatchObject({
        code: expect.stringMatching(/stale-generation|expired|unverified-task|revoked/),
      })
      if (mode === 'undo') await new Promise((resolve) => setTimeout(resolve, 80))
      else await until(() => editRig.writes.lookup(b, args('queue').opId)?.state === 'running')
      if (mode === 'expiry') clock += 61000
      else if (mode === 'call') editRig.agentAllowed = false
      else if (mode === 'undo') await editRig.service.grantor.revoke(a, { projectId })
      else {
        const id = mode === 'agent' ? b : a
        grant(id, false)
        grant(id, true)
      }
      await denied
      expect(existsSync(join(projectDir, 'queue'))).toBe(false)
      if (mode === 'undo') expect(readFileSync(join(projectDir, 'first'), 'utf8')).toBe('ok')
      editRig.busy = null
      if (mode === 'expiry' || mode === 'undo') grant(a, true)
      await until(
        () => host.service.store.grantedProjects(hostProject)[0]?.generation === store.grant(a, projectId)?.generation,
      )
      await expect(
        host.service.grantee.call(hostProject, projectId, 'files.write', args('otherjob'), 'mine'),
      ).resolves.toMatchObject({ created: true })
    },
  )
})

describe('远程项目的会话与授权同步', () => {
  let granteeId: string
  let grantorId: string
  let rid: string
  let bridge: RemoteBridge
  let remote: RemoteThreads
  let conversations: Conversations
  let provider: FakeProvider
  let thread: string
  const grant = () =>
    editRig.service.grantor.setGrant(granteeId, {
      projectIds: [projectId],
      scopes: ['read', 'edit'],
      expiresAt: clock + 90000,
    })
  const save = () =>
    conversations.store.create({
      projectId: rid,
      provider: 'codex',
      model: 'mock',
      permissionMode: 'full-access',
      traits: DEFAULT_MODEL_TRAITS,
      title: '旧会话',
      providerSessionId: null,
      now: clock,
    }).id
  beforeEach(async () => {
    const ids = await connected()
    granteeId = ids.granteeId
    grantorId = ids.grantorId
    grant()
    await until(() => host.service.grantee.projects()[0]?.status === 'online')
    rid = remoteProjectId(grantorId, projectId)
    bridge = new RemoteBridge(host.service.grantee)
    provider = new FakeProvider()
    Object.defineProperty(provider, 'id', { value: 'codex' })
    remote = new RemoteThreads({
      dir: join(host.data.dir, 'remote'),
      bridge,
      servers: () => [],
      codex: { config: () => provider.config(), codexTestLogin: false, remoteLoginProblem: () => null },
    })
    remote.ready = async () => remote.blocked(rid)
    conversations = new Conversations({
      db: host.db,
      hub: host.hub,
      providers: [provider],
      projects: host.projects,
      remote,
      now,
      retryDelays: [5],
    })
    thread = save()
  })
  afterEach(async () => {
    await conversations?.shutdown()
  })
  it.each(['重试', '整理改动'])('解除时仍在等待%s，回来后不再发起请求或追加事件', async (action) => {
    await conversations.send(thread, '开始')
    const session = provider.sessions[0]
    const calls = vi.spyOn(host.service.grantee, 'call')
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const ready = vi.spyOn(remote, 'ready').mockImplementation(async () => {
      await gate
      return null
    })
    const changes = vi.spyOn(remote, 'turnChanges').mockImplementation(async () => {
      await gate
      throw Error('迟到的错误')
    })
    try {
      session.ctx.sink.turnEnded(
        action === '重试'
          ? {
              status: 'failed',
              error: '{"error":{"message":"Bad Request","type":null,"code":null,"param":null},"status":400}',
            }
          : { status: 'completed' },
      )
      await until(() => (action === '重试' ? ready : changes).mock.calls.length)
      const before = conversations.store.eventsAfter(thread, 0)
      host.service.grantee.forget(grantorId)
      release()
      await until(() => !editRig.service.store.relationship(granteeId))
      expect(session.closed).toBe(true)
      expect(session.turns).toHaveLength(1)
      expect(conversations.store.eventsAfter(thread, 0)).toEqual(before)
      expect(calls).not.toHaveBeenCalled()
    } finally {
      release()
    }
  })

  it.each([true, false])(
    '解除两端只剩各自保存的历史，重启、同公钥重加再授权都不复用旧会话，离线 %s',
    async (offline) => {
      const local = makeVideoRepo(host.data.dir, 'projects/新品演示 (1)', 'root')
      writeText(join(local, '.dfs/project.json'), readFileSync(join(projectDir, '.dfs/project.json')))
      expect(host.projects.add(local).id).toBe(projectId)
      const relationship = host.service.store.relationship(grantorId)
      if (!relationship) throw Error('missing relationship')
      host.service.grantor.setGrant(relationship.granteeId, {
        projectIds: [projectId],
        scopes: ['read'],
        expiresAt: clock + 90000,
      })
      const reverse = await until(() => editRig.service.grantee.projects().find((p) => p.status === 'online'))
      const back = new ThreadStore(editRig.db, editRig.service.store)
      const other = back.create({
        projectId: remoteProjectId(reverse.peerId, reverse.projectId),
        title: '反向会话',
        now: clock,
        provider: 'codex',
        model: 'mock',
        permissionMode: 'supervised',
        providerSessionId: null,
        traits: DEFAULT_MODEL_TRAITS,
      })
      back.append(
        other.id,
        {
          kind: 'item',
          itemId: 'reply',
          turnId: 't',
          data: { type: 'assistant', text: '只在剪辑电脑', streaming: false },
        },
        clock,
      )
      await conversations.send(thread, '首轮')
      const session = provider.sessions[0]
      const sink = session.ctx.sink
      const turn = session.turns[0].turnId
      sink.item('reply', { type: 'assistant', text: '只在主机', streaming: false })
      await conversations.send(thread, '不要补发', { steer: true })
      await until(() => session.steers.length)
      expect(conversations.queue(thread, '排队', { threadId: 'local', title: 'local' })).toBe('queued')
      const approval = sink.approval(null, { kind: 'tool', name: 'mock', input: 'test', reason: null })
      const approvalId = conversations.pendingApprovals(thread)[0].approvalId
      const before = conversations.store.eventsAfter(thread, 0)
      const calls = vi.spyOn(host.service.grantee, 'call')
      const otherCalls = vi.spyOn(editRig.service.grantee, 'call')
      if (offline) {
        editRig.service.grantor.close()
        await until(() => !host.service.grantee.online(grantorId))
        expect(session.closed).toBe(false)
        expect(host.service.store.closedThread(thread)).toBe(false)
      }
      expect(host.service.grantee.forget(grantorId)).toEqual({ offline })
      expect(session.closed).toBe(true)
      expect(await approval).toMatchObject({ decision: 'cancel' })
      expect(() => conversations.respond(approvalId, { decision: 'accept', feedback: null })).toThrow()
      session.steers[0].settle('missed')
      sink.item('late', { type: 'assistant', text: '解除后迟到的结果', streaming: false })
      sink.turnEnded({ status: 'completed' })
      expect(conversations.queuedCount()).toBe(0)
      expect(conversations.currentTurn(thread)).toBeNull()
      expect(host.service.store.closedThread(thread)).toBe(true)
      expect(conversations.listAll(new Set(), true).map((t) => t.id)).toEqual([thread])
      if (offline) {
        expect(editRig.service.store.closedThread(other.id)).toBe(false)
        editRig.service.grantor.start()
      }
      await until(() => !editRig.service.store.relationship(granteeId))
      await until(() => !host.service.store.removals().length)
      for (const [side, id, reply, absent] of [
        [host, thread, '只在主机', other.id],
        [editRig, other.id, '只在剪辑电脑', thread],
      ] as const) {
        const db = openDataDir(join(side.data.dir, 'home'))
        const restored = new Conversations({ db, hub: new EventHub(), projects: side.projects, providers: [] })
        try {
          restored.recover()
          expect(restored.listAll(new Set(), true).map((t) => t.id)).toEqual([id])
          expect(restored.store.lastReply(id)).toBe(reply)
          const send = vi.fn()
          restored.follow(id, 0, send)()
          expect(send).toHaveBeenCalledOnce()
          expect(JSON.stringify(send.mock.calls)).toContain(reply)
          expect(restored.store.get(absent)).toBeUndefined()
          expect(() => restored.follow(absent, 0, send)).toThrow()
        } finally {
          await restored.shutdown()
          db.close()
        }
      }
      const fresh = await connected()
      granteeId = fresh.granteeId
      grant()
      await until(() => host.service.grantee.projects()[0]?.status === 'online')
      const next = remoteProjectId(fresh.grantorId, projectId)
      expect(next).not.toBe(rid)
      expect(conversations.listForBrowser(next)).toEqual([])
      expect(conversations.listForBrowser(rid)).toMatchObject([{ id: thread }])
      expect(conversations.listForBrowser(projectId)).toEqual([])
      await expect(conversations.send(thread, '继续')).rejects.toThrow()
      expect(() => conversations.queue(thread, '继续', { threadId: 'x', title: 'x' })).toThrow()
      await expect(conversations.undo(turn)).rejects.toThrow()
      await expect(conversations.turnChanges(turn)).rejects.toThrow()
      await expect(conversations.turnPatch(turn, 'index.html')).rejects.toThrow()
      const key = { peerId: fresh.grantorId, projectId }
      expect(await bridge.tools(key, thread, 'zh')).toEqual([])
      expect((await bridge.call(key, thread, 'read_file', { path: 'index.html' }, 'zh')).isError).toBe(true)
      expect((await bridge.call(key, thread, 'write_file', { path: 'unexpected', content: 'no' }, 'zh')).isError).toBe(
        true,
      )
      expect(existsSync(join(projectDir, 'unexpected'))).toBe(false)
      expect(session.turns).toHaveLength(1)
      expect(provider.sessions).toHaveLength(1)
      expect(conversations.store.eventsAfter(thread, 0)).toEqual(before)
      expect(calls).not.toHaveBeenCalled()
      expect(otherCalls).not.toHaveBeenCalled()
      expect(host.service.store.auditLog()).toEqual([])
      expect(editRig.service.store.auditLog()).toEqual([])
      rid = next
      const freshThread = save()
      await conversations.send(freshThread, '新的授权')
      expect(provider.sessions).toHaveLength(2)
      expect(provider.sessions[1].turns).toHaveLength(1)
      expect(conversations.listForBrowser(next)).toMatchObject([{ id: freshThread }])
    },
  )

  it.each([true, false])('重连先等当前连接的授权清单，离线时撤销重授 %s', async (replace) => {
    const { grantor } = editRig.service
    const { grantee } = host.service
    const handler = editRig.service.grantee.links.host
    if (!handler) throw new Error('host')
    const push = handler.push
    grantor.close()
    await until(() => !grantee.links.socket(grantorId))
    if (replace) {
      await grantor.revoke(granteeId, { projectId })
      grant()
    }
    handler.push = () => {}
    grantor.start()
    await until(() => grantee.links.socket(grantorId) && editRig.service.grantee.links.link(granteeId))
    const client = grantee.links.socket(grantorId)
    const server = editRig.service.grantee.links.link(granteeId)?.socket
    if (!client || !server) throw new Error('link')
    const invalid = new Promise<void>((resolve) => client.once('message', () => resolve()))
    server.send(JSON.stringify({ t: 'projects', projects: [{ projectId, generation: 0 }] }))
    await invalid
    await expect(grantee.call(grantorId, projectId, 'project.info', {})).rejects.toMatchObject({ code: 'offline' })
    const delivery = await conversations.send(thread, '清单还没回来').then(
      (r) => r.delivery,
      () => null,
    )
    const tools = await bridge.tools({ peerId: grantorId, projectId }, thread, 'zh')
    const during = grantee.projects()[0].status
    const before = provider.sessions.length
    const queued = () => conversations.queue(thread, '排队', { threadId: 'other', title: '其他' })
    expect.soft(queued).toThrow()
    handler.push = push
    push(granteeId)
    await until(
      () => grantee.projects()[0].status === 'online' && grantee.projects()[0].generation === (replace ? 2 : 1),
    )
    expect({ delivery, before, during, tools: tools.length }).toEqual({
      delivery: null,
      before: 0,
      during: 'offline',
      tools: 0,
    })
    expect(grantee.closedThread(thread)).toBe(replace)
    if (replace) await expect(conversations.send(thread, '旧会话')).rejects.toThrow('收回')
    expect((await conversations.send(replace ? save() : thread, '正常')).delivery).toBe('turn')
    expect(provider.sessions[0].turns).toHaveLength(1)
  })
  it.each([1, 2])('重放第 %i 代清单不能恢复已明确收回的第二代', async (generation) => {
    const { grantee } = host.service
    clock += 1
    grant()
    await until(() => grantee.projects()[0].generation === 2)
    const snapshot = { ...grantee.projects()[0], generation, firstGeneration: 1 }
    await editRig.service.grantor.revoke(granteeId, { projectId })
    await until(() => grantee.projects()[0].status === 'revoked')
    const client = grantee.links.socket(grantorId)
    const server = editRig.service.grantee.links.link(granteeId)?.socket
    if (!client || !server) throw new Error('link')
    const arrived = new Promise<void>((resolve) => client.once('message', () => resolve()))
    server.send(JSON.stringify({ t: 'projects', projects: [snapshot], direct: ['http://127.0.0.1:1'] }))
    await arrived
    expect(grantee.projects()[0]).toMatchObject({ generation: 2, status: 'revoked' })
    expect(remote.blocked(rid)).toBeTruthy()
    expect(grantee.direct(grantorId)?.origins).toEqual([])
    expect(grantee.closedThread(thread)).toBe(true)
    grant()
    await until(() => grantee.projects()[0].generation === 3)
    expect(remote.blocked(rid)).toBeNull()
  })
  it('重建接收端后仍保留各项目最高代次，可信清单的缺项才封存，同代不能恢复', () => {
    const store = new RemoteStore(host.db, now)
    const second = 'prj_other'
    const snapshot = { ...host.service.grantee.projects()[0], firstGeneration: 1, generation: 3 }
    const other = { ...snapshot, projectId: second }
    store.replaceGrantedProjects(grantorId, [snapshot, other], clock)
    const db = openDataDir(join(host.data.dir, 'home'))
    try {
      const reopened = new RemoteStore(db, now)
      expect(reopened.replaceGrantedProjects(grantorId, [{ ...other, generation: 1 }], clock)).toBe(false)
      expect(reopened.closedThread(thread)).toBe(false)
      expect(reopened.replaceGrantedProjects(grantorId, [other], clock)).toBe(true)
      expect(reopened.closedThread(thread)).toBe(true)
      reopened.replaceGrantedProjects(grantorId, [snapshot, other], clock)
      expect(reopened.grantedProjects(grantorId).find((p) => p.projectId === projectId)).toMatchObject({
        generation: 3,
        revokedAt: clock,
      })
      expect(reopened.grantedProjects(grantorId).find((p) => p.projectId === second)).toMatchObject({
        generation: 3,
        revokedAt: null,
      })
    } finally {
      db.close()
    }
  })
  const latest = () =>
    conversations.store
      .eventsAfter(thread, 0)
      .filter((event) => event.kind === 'item' && event.itemId.startsWith('user:steer_'))
      .at(-1)?.data as { steer?: string } | undefined
  it.each(['已封存', '授权不变', '等待补发时封存'])('插话等首轮开始，交给助手和补发前均核对封存：%s', async (state) => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const open = provider.open.bind(provider)
    provider.open = (ctx) => {
      const session = open(ctx)
      const start = session.startTurn.bind(session)
      session.startTurn = async (request) => {
        await start(request)
        await gate
      }
      return session
    }
    const starting = conversations.send(thread, '首轮')
    await until(() => provider.sessions[0]?.turns.length === 1)
    const session = provider.sessions[0]
    expect((await conversations.send(thread, '追加', { steer: true })).delivery).toBe('steer')
    expect(session.steers).toHaveLength(0)
    const close = async () => {
      await editRig.service.grantor.revoke(granteeId, { projectId })
      grant()
      await until(() => host.service.grantee.projects()[0].generation === 2)
      expect(remote.blocked(rid, thread)).toBeTruthy()
    }
    if (state === '已封存') await close()
    release()
    await starting
    await until(() => session.steers.length > 0 || latest()?.steer === 'dropped')
    expect(session.steers).toHaveLength(state === '已封存' ? 0 : 1)
    if (state !== '已封存') {
      session.steers[0].settle(state === '授权不变' ? 'delivered' : 'missed')
      if (state === '等待补发时封存') {
        await until(() => latest()?.steer === 'resent')
        await close()
      }
    }
    session.ctx.sink.turnEnded({ status: 'completed' })
    await until(() => conversations.state(thread) === 'idle' && latest()?.steer !== 'pending')
    expect(latest()?.steer).toBe(state === '授权不变' ? 'delivered' : 'dropped')
    expect(session.turns).toHaveLength(1)
  })
  it.each(['插话', '补发', '首轮'])('提供方内部等待期间封存，%s 不发到模型', async (kind) => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    let waiting = false
    const delivered: string[] = []
    const delay = async (check?: () => void) => {
      waiting = true
      await gate
      check?.()
    }
    const open = provider.open.bind(provider)
    provider.open = (ctx) => {
      const session = open(ctx)
      session.startTurn = async (request) => {
        if (kind === '首轮' || request.steerId) await delay(request.beforeSend)
        delivered.push(request.text)
      }
      session.steer = async (request) => {
        if (kind === '补发') return 'missed'
        await delay(request.beforeSend)
        delivered.push(request.text)
        return 'delivered'
      }
      return session
    }
    const first = conversations.send(thread, '第一条')
    if (kind !== '首轮') {
      await first
      await conversations.send(thread, '追加', { steer: true })
      if (kind === '补发') {
        await until(() => latest()?.steer === 'resent')
        provider.sessions[0].ctx.sink.turnEnded({ status: 'completed' })
      }
    }
    await until(() => waiting)
    await editRig.service.grantor.revoke(granteeId, { projectId })
    grant()
    await until(() => host.service.grantee.projects()[0].generation === 2)
    release()
    await first
    if (kind === '插话') await until(() => latest()?.steer !== 'pending')
    else await until(() => conversations.state(thread) === 'idle')
    expect(delivered).toEqual(kind === '首轮' ? [] : ['第一条'])
    if (kind !== '首轮') expect(latest()?.steer).toBe('dropped')
  })
})
