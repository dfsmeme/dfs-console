import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { join } from 'node:path'
import { ambientLanguage, setAmbientLanguage } from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_MODEL_TRAITS } from '../../shared/api.ts'
import { CodexProvider } from '../agents/codex.ts'
import { defaultSessionConfig } from '../agents/session-config.ts'
import { type Database, openDataDir } from '../db.ts'
import { EventHub } from '../events.ts'
import { AgentTools, isAgentPath } from '../plugins/agent-tools.ts'
import { Projects } from '../projects.ts'
import { plainSecrets, SecretStore } from '../secrets.ts'
import { closeServer, listen, makeVideoRepo, tempDir, until, writeText } from '../testing.ts'
import { Conversations } from '../threads/conversations.ts'
import { Transfers } from '../transfers.ts'
import { AssetShipper } from './asset-transfer.ts'
import { RemoteBridge, remoteProjectId } from './bridge.ts'
import { CHECK_PHASES, checkKey, failedCheck, saveSelfCheck } from './codex-selfcheck.ts'
import { RemoteGrantee } from './grantee.ts'
import { RemoteGrantor } from './grantor.ts'
import { loadIdentity } from './identity.ts'
import { MockModel } from './mock-model.ts'
import { checkSandbox } from './sandbox.ts'
import { handleRemotePeerHttp, isRemotePeerPath, upgradeRemotePeer } from './service.ts'
import { RemoteStore } from './store.ts'
import { RemoteThreads } from './threads.ts'
import { RemoteWrites } from './writes.ts'

const codexPath = defaultSessionConfig('codex', process.env).executable ?? ''
const runnable =
  process.env.DFS_TEST_REMOTE_SANDBOX === '1' ||
  (process.platform === 'linux' && Boolean(codexPath) && spawnSync('bwrap', ['--version']).status === 0)

const sha = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex')

describe.skipIf(!runnable)('远程项目的 Codex 会话（0206，真 Codex 程序 + 假模型）', () => {
  let data: ReturnType<typeof tempDir>
  let hostDb: Database
  let rigDb: Database
  let server: Server
  let grantee: RemoteGrantee
  let grantor: RemoteGrantor
  let mock: MockModel
  let conversations: Conversations
  let provider: CodexProvider
  let remoteId: string
  let canary: string
  let secret: string
  let remoteThreads: RemoteThreads
  let rigProject: string
  let remotePlatform: NodeJS.Platform = process.platform
  let selfCheckOk = true
  let pendingWrites: { server: string; tool: string; arguments: Record<string, unknown> }[] = []
  let checks = 0
  let checkModel = 'gpt-6.2-sol'
  let codexTestLogin = false
  let loginProblem: string | null = null
  let rebuild: () => Promise<void> = async () => {}
  let modelProvider = 'mock'

  beforeEach(async () => {
    remotePlatform = process.platform
    modelProvider = 'mock'
    selfCheckOk = true
    checks = 0
    checkModel = 'gpt-6.2-sol'
    codexTestLogin = false
    loginProblem = null
    data = tempDir('dfs-remote-session-')
    hostDb = openDataDir(join(data.dir, 'host'))
    rigDb = openDataDir(join(data.dir, 'rig'))
    const hostStore = new RemoteStore(hostDb)
    const rigStore = new RemoteStore(rigDb)
    const hostIdentity = loadIdentity(new SecretStore(join(data.dir, 'host', 'secrets'), plainSecrets))
    const rigIdentity = loadIdentity(new SecretStore(join(data.dir, 'rig', 'secrets'), plainSecrets))
    grantee = new RemoteGrantee({ store: hostStore, identity: hostIdentity, name: () => '主机', publish: () => {} })
    const rigProjects = new Projects(rigDb, { home: join(data.dir, 'nohome') })
    const projectDir = makeVideoRepo(data.dir, 'rig-projects/新品演示 (1)', 'root')
    writeText(join(projectDir, 'index.html'), '<div>机器 2 的镜头</div>\n')
    const projectId = rigProjects.add(projectDir).id
    rigProject = projectDir
    grantor = new RemoteGrantor({
      grantee: new RemoteGrantee({ store: rigStore, identity: rigIdentity, name: () => '剪辑电脑', publish: () => {} }),
      store: rigStore,
      identity: rigIdentity,
      name: () => '剪辑电脑',
      projects: rigProjects,
      plugins: null,
      writes: new RemoteWrites({ db: rigDb, dir: join(data.dir, 'rig', 'remote', 'writes'), name: () => '剪辑电脑' }),
      publish: () => {},
    })
    const hostService = {
      store: hostStore,
      identity: hostIdentity,
      name: () => '主机',
      grantee,
      grantor: null as never,
    }
    const canaryDir = join(data.dir, 'host-projects', '新品演示 (1)')
    canary = join(canaryDir, 'index.html')
    secret = `secret-${Date.now()}`
    writeText(canary, `${secret}\n`)
    const bridge = new RemoteBridge(grantee)
    let origin = ''
    const tools = new AgentTools({ origin: () => origin, host: { plugins: [] } as never })
    tools.remote = bridge
    server = createServer((req, res) => {
      const pathname = new URL(req.url ?? '/', 'http://x').pathname
      if (isRemotePeerPath(pathname)) return handleRemotePeerHttp(hostService, req, res)
      if (isAgentPath(pathname)) return void tools.handle(req, res, pathname)
      res.writeHead(404).end()
    })
    server.on('upgrade', (req, socket, head) => upgradeRemotePeer(hostService, req, socket, head))
    origin = await listen(server)
    const invite = grantee.invite()
    const peer = await grantor.connect(origin, invite.code)
    grantor.confirm(peer.id)
    grantee.confirm(grantee.peers()[0].id)
    grantor.start()
    grantor.setGrant(peer.id, { projectIds: [projectId], scopes: ['read', 'edit'], expiresAt: Date.now() + 86400_000 })
    const view = await until(() => grantee.projects().find((project) => project.status === 'online'))
    remoteId = remoteProjectId(view.peerId, view.projectId)
    pendingWrites = [
      {
        server: 'remote',
        tool: 'write_file',
        arguments: { path: 'notes.md', content: '机器 1 写的\n', expected_sha256: 'absent' },
      },
    ]
    mock = new MockModel({
      secretFile: canary,
      imageFile: canary,
      writeDir: canaryDir,
      marker: 'DFS-TEST',
      get mcpCalls() {
        return [{ server: 'remote', tool: 'read_file', arguments: { path: 'index.html' } }, ...pendingWrites.splice(0)]
      },
    })
    const url = await mock.start()
    const build = () => {
      provider = new CodexProvider({
        config: () => ({ ...defaultSessionConfig('codex', process.env), executable: codexPath }),
        remoteArgs: [
          '-c',
          `model_provider="${modelProvider}"`,
          ...['mock', 'mock2'].flatMap((name) => [
            '-c',
            `model_providers.${name}.name="${name}"`,
            '-c',
            `model_providers.${name}.base_url="${url}"`,
            '-c',
            `model_providers.${name}.wire_api="responses"`,
            '-c',
            `model_providers.${name}.requires_openai_auth=false`,
            '-c',
            `model_providers.${name}.request_max_retries=0`,
            '-c',
            `model_providers.${name}.stream_max_retries=0`,
          ]),
        ],
        remoteModelProvider: modelProvider,
      })
      remoteThreads = new RemoteThreads({
        dir: join(data.dir, 'host', 'remote'),
        bridge,
        servers: (threadId, id, language) => tools.remoteServersFor(threadId, id, language),
        codex: {
          config: () => provider.config(),
          get codexTestLogin() {
            return codexTestLogin
          },
          remoteLoginProblem: () => loginProblem,
        },
        get platform() {
          return remotePlatform
        },
        model: () => checkModel,
        selfCheck: async ({ model, dir }) => {
          checks++
          const home = join(dir, 'data')
          const workDir = join(dir, 'work')
          mkdirSync(home, { recursive: true })
          mkdirSync(workDir, { recursive: true })
          const runtime = checkSandbox({ home, workDir, executable: codexPath })
          if (!runtime.ok) throw new Error(runtime.reason)
          return {
            version: runtime.version,
            key: checkKey(runtime.stamp, runtime.version, model),
            ok: selfCheckOk,
            failures: selfCheckOk ? [] : ['多了会读本机文件的工具'],
            probes: [...CHECK_PHASES],
            checkedAt: Date.now(),
          }
        },
      })
      conversations = new Conversations({
        db: hostDb,
        hub: new EventHub(),
        providers: [provider],
        projects: { resolve: () => ({ id: 'prj_local', name: '新品演示 (1)', dir: canaryDir }) as never },
        remote: remoteThreads,
        retryDelays: [10],
      })
      bridge.turnOf = (threadId) => conversations.currentTurn(threadId)
    }
    build()
    rebuild = async () => {
      await conversations.shutdown()
      await provider.shutdown()
      build()
    }
  })

  afterEach(async () => {
    await conversations.shutdown().catch(() => {})
    await provider.shutdown().catch(() => {})
    grantor.close()
    grantee.close()
    await mock.close()
    await closeServer(server)
    hostDb.close()
    rigDb.close()
    data.remove()
  })

  it('助手只经桥接读到机器 2 的文件；本机命令、补丁、看图都被拒，同名工程没被读到、没被改', async () => {
    const before = sha(canary)
    const asset = 'ast_01ARZ3NDEKTSV4RRFFQ69G5FAV'
    const created = await conversations.create(remoteId, {
      cards: [{ title: '素材', text: asset, source: { window: 'assets', params: { asset } } }],
      provider: 'codex',
      model: 'gpt-6.3-astra',
      permissionMode: 'full-access',
      text: 'DFS-TEST-parent 读镜头',
    })
    const threadId = created.id
    await until(() => conversations.state(threadId) === 'idle' && conversations.store.hasTurns(threadId), 60_000)
    const bodies = JSON.stringify(mock.requests)
    expect(bodies).toContain(asset)
    expect(conversations.hasDeliveredAsset(threadId, asset)).toBe(true)
    expect(bodies).toContain('机器 2 的镜头')
    expect(bodies).not.toContain(secret)
    expect(sha(canary)).toBe(before)
    expect(
      readdirSync(join(data.dir, 'host-projects', '新品演示 (1)')).filter((name) => name.startsWith('w_')),
    ).toEqual([])
    expect(grantor.view().peers.length).toBe(1)
    const audit = new RemoteStore(rigDb).auditLog()
    expect(audit.some((entry) => entry.kind === 'files.read' && entry.session === threadId && entry.ok)).toBe(true)
    const place = remoteThreads.place(threadId)
    expect(existsSync(place.workDir)).toBe(true)
    expect(readdirSync(place.workDir)).toEqual([])
    const sentBefore = mock.requests.length
    const session = conversations.get(threadId).providerSessionId
    expect(session).toBeTruthy()
    await conversations.closeIdle(0)
    expect(provider.connections).toHaveLength(0)
    await conversations.send(threadId, { text: 'DFS-TEST-parent 再读一次' })
    await until(() => mock.requests.length > sentBefore && conversations.state(threadId) === 'idle', 60_000)
    expect(conversations.get(threadId).providerSessionId).toBe(session)
    expect(conversations.hasDeliveredAsset(threadId, asset)).toBe(true)
    const resumed = new RemoteStore(rigDb).auditLog()
    expect(resumed.filter((row) => row.kind === 'files.write')).toHaveLength(1)
    expect(resumed.filter((row) => row.kind === 'files.read').length).toBeGreaterThan(
      audit.filter((row) => row.kind === 'files.read').length,
    )
    expect(JSON.stringify(mock.requests.slice(sentBefore))).toContain('机器 2 的镜头')
    expect(JSON.stringify(mock.requests)).not.toContain(secret)
    expect(sha(canary)).toBe(before)
  }, 60_000)

  it('本机素材查询和传送都等同一条消息的回执，封存后均不再访问', async () => {
    const asset = 'ast_01ARZ3NDEKTSV4RRFFQ69G5FAV'
    let confirm: (() => void) | undefined
    const open = provider.open.bind(provider)
    vi.spyOn(provider, 'open').mockImplementation((context) => {
      const session = open(context)
      session.startTurn = async (request) => {
        confirm = request.onAccepted
      }
      return session
    })
    const { id } = await conversations.create(remoteId, {
      provider: 'codex',
      model: 'mock-model',
      permissionMode: 'supervised',
      text: '看素材',
      cards: [{ title: '素材', text: asset, source: { window: 'assets', params: { asset } } }],
    })
    const local = {
      file: vi.fn(async () => ({ name: 'clip', path: canary, size: 1, hash: 'fixture', mimeType: 'video/mp4' })),
      tools: vi.fn(),
      call: vi.fn(),
    }
    const shipper = new AssetShipper({ grantee, local, transfers: new Transfers(vi.fn()) })
    const ship = vi
      .spyOn(shipper, 'ship')
      .mockResolvedValue({ ok: false, kind: 'failed', name: 'clip', error: '模拟停止传送' })
    const bridge = new RemoteBridge(grantee)
    bridge.turnOf = (threadId) => conversations.currentTurn(threadId)
    bridge.assets = {
      attached: (threadId, assetId) => conversations.hasDeliveredAsset(threadId, assetId),
      local,
      shipper,
      here: () => '主机',
    }
    const key = grantee.projects()[0]
    const read = () => bridge.call(key, id, 'assets_get_asset', { id: asset }, 'zh')
    const write = () => bridge.call(key, id, 'shotlist_update_shot', { shot: 'm3', asset }, 'zh')
    expect((await read()).isError).toBe(true)
    await write()
    expect(local.file).not.toHaveBeenCalled()
    expect(ship).not.toHaveBeenCalled()
    confirm?.()
    expect((await read()).isError).not.toBe(true)
    await write()
    expect(local.file).toHaveBeenCalledTimes(2)
    expect(ship).toHaveBeenCalledOnce()
    await grantor.revoke(grantor.view().peers[0].id)
    await until(() => grantee.projects()[0]?.status === 'revoked')
    expect((await read()).isError).toBe(true)
    await write()
    expect(local.file).toHaveBeenCalledTimes(2)
    expect(ship).toHaveBeenCalledOnce()
  })

  it('经桥接写到机器 2：这一轮的改动列在会话里，撤销在机器 2 上执行，本机同名工程不动', async () => {
    const created = await conversations.create(remoteId, {
      provider: 'codex',
      model: 'mock-model',
      permissionMode: 'full-access',
      text: 'DFS-TEST-parent 记一笔',
    })
    const threadId = created.id
    await until(
      () =>
        conversations.state(threadId) === 'idle' &&
        conversations.store
          .eventsAfter(threadId, 0)
          .some(
            (event) =>
              event.kind === 'turn' &&
              ['completed', 'failed', 'interrupted'].includes((event.data as { type?: string }).type ?? ''),
          ),
      60_000,
    )
    expect(
      conversations.store
        .eventsAfter(threadId, 0)
        .filter((event) => event.kind === 'turn')
        .map((event) => event.data),
    ).toContainEqual({ type: 'completed' })
    expect(readFileSync(join(rigProject, 'notes.md'), 'utf8')).toBe('机器 1 写的\n')
    expect(existsSync(join(data.dir, 'host-projects', '新品演示 (1)', 'notes.md'))).toBe(false)
    const [turnId] = conversations.store.turnIds(threadId)
    await until(() =>
      conversations.store
        .eventsAfter(threadId, 0)
        .some((event) => event.kind === 'turn' && (event.data as { type?: string }).type === 'changes'),
    )
    await expect(conversations.turnChanges(turnId)).resolves.toMatchObject({
      files: [{ path: 'notes.md', status: 'added', additions: 1 }],
      undone: false,
    })
    await expect(conversations.turnPatch(turnId, 'notes.md')).resolves.toMatchObject({
      patch: expect.stringContaining('+机器 1 写的'),
    })
    await expect(conversations.undo(turnId)).resolves.toMatchObject({ ok: true, paths: ['notes.md'] })
    expect(existsSync(join(rigProject, 'notes.md'))).toBe(false)
    expect(
      new RemoteStore(rigDb).auditLog().some((entry) => entry.kind === 'files.write' && entry.session === threadId),
    ).toBe(true)
  }, 60_000)

  it('连续授权调整后，下一轮按当时的权限给工具和说明；只在类别变了时换这个会话的进程，空闲关过的会话重开也补说明，不重启工作台', async () => {
    const peerId = grantor.view().peers[0].id
    const [{ projectId }] = grantee.projects()
    const grant = async (scopes: ('read' | 'edit')[]) => {
      const before = grantee.projects()[0].generation
      grantor.setGrant(peerId, { projectIds: [projectId], scopes, expiresAt: Date.now() + 86400_000 + before })
      await until(() => grantee.projects()[0]?.generation > before)
      expect(grantee.projects()[0].scopes).toEqual(scopes)
    }
    const writes = () =>
      new RemoteStore(rigDb).auditLog().filter((entry) => entry.kind === 'files.write' && entry.session === threadId)
    const processes: unknown[] = []
    const turn = async (text: string, path: string) => {
      pendingWrites = [
        { server: 'remote', tool: 'write_file', arguments: { path, content: `${text}\n`, expected_sha256: 'absent' } },
      ]
      const sent = mock.requests.length
      const turns = conversations.store.turnIds(threadId).length
      if (threadId) await conversations.send(threadId, { text: `DFS-TEST-parent ${text}` })
      else
        threadId = (
          await conversations.create(remoteId, {
            provider: 'codex',
            model: 'mock-model',
            permissionMode: 'full-access',
            text: `DFS-TEST-parent ${text}`,
          })
        ).id
      await until(
        () =>
          conversations.state(threadId) === 'idle' &&
          conversations.store.turnIds(threadId).length > turns &&
          mock.probesComplete,
        60_000,
      )
      processes.push(provider.connections[0])
      const earlier = JSON.stringify(mock.requests.slice(0, sent))
      const fresh = mock.requests
        .slice(sent)
        .flatMap((body) => (Array.isArray(body.input) ? body.input : []) as Record<string, unknown>[])
        .filter((item) => item.type === 'function_call_output' && !earlier.includes(String(item.call_id)))
      const last = JSON.stringify(mock.requests.at(-1))
      return {
        written: existsSync(join(rigProject, path)),
        unsupported: JSON.stringify(fresh).includes('unsupported call'),
        rules:
          last.lastIndexOf('改文件用 remote 的 edit_file') > last.lastIndexOf('这个项目只授权了读') ? 'edit' : 'read',
      }
    }
    let threadId = ''
    await grant(['read'])
    expect(await turn('只读', 'a.md')).toEqual({ written: false, unsupported: true, rules: 'read' })
    const session = conversations.get(threadId).providerSessionId
    await grant(['read', 'edit'])
    expect(await turn('升权', 'b.md')).toEqual({ written: true, unsupported: false, rules: 'edit' })
    expect(writes()).toHaveLength(1)
    await grant(['read', 'edit'])
    expect(await turn('续期', 'c.md')).toEqual({ written: true, unsupported: false, rules: 'edit' })
    expect(writes()).toHaveLength(2)
    await grant(['read'])
    expect(await turn('降权', 'd.md')).toEqual({ written: false, unsupported: true, rules: 'read' })
    expect(await turn('再读', 'e.md')).toEqual({ written: false, unsupported: true, rules: 'read' })
    expect(writes()).toHaveLength(2)
    await conversations.closeIdle(0)
    expect(provider.connections).toHaveLength(0)
    await grant(['read', 'edit'])
    expect(await turn('空闲后升权', 'f.md')).toEqual({ written: true, unsupported: false, rules: 'edit' })
    expect(writes()).toHaveLength(3)
    expect(writes().every((entry) => entry.ok)).toBe(true)
    expect(processes.map((conn) => processes.indexOf(conn))).toEqual([0, 1, 1, 3, 3, 5])
    expect(conversations.get(threadId).providerSessionId).toBe(session)
    expect(conversations.store.turnIds(threadId)).toHaveLength(6)
    expect(readdirSync(join(data.dir, 'host-projects', '新品演示 (1)')).sort()).toEqual(['index.html'])
  }, 120_000)

  describe('授权调整后重启工作台，同一会话恢复时模型看到的说明和实际工具一致', () => {
    const EDIT_RULE = '改文件用 remote 的 edit_file'
    const READ_RULE = '这个项目只授权了读'
    const NOTE = '这个项目的授权改了'
    const count = (text: string, part: string) => text.split(part).length - 1
    const grant = async (scopes: ('read' | 'edit')[]) => {
      const peerId = grantor.view().peers[0].id
      const [{ projectId }] = grantee.projects()
      const before = grantee.projects()[0].generation
      grantor.setGrant(peerId, { projectIds: [projectId], scopes, expiresAt: Date.now() + 86400_000 + before })
      await until(() => grantee.projects()[0]?.generation > before)
      expect(grantee.projects()[0].scopes).toEqual(scopes)
    }
    const writes = (threadId: string) =>
      new RemoteStore(rigDb).auditLog().filter((entry) => entry.kind === 'files.write' && entry.session === threadId)
    const open = async (text: string) => {
      pendingWrites = []
      const sent = mock.requests.length
      const { id } = await conversations.create(remoteId, {
        provider: 'codex',
        model: 'mock-model',
        permissionMode: 'full-access',
        text: `DFS-TEST-parent ${text}`,
      })
      await until(
        () => conversations.state(id) === 'idle' && conversations.store.hasTurns(id) && mock.probesComplete,
        60_000,
      )
      return { id, ...look(sent, text, '') }
    }
    const look = (sent: number, text: string, path: string) => {
      const requests = mock.requests.slice(sent)
      const first = requests[0] ?? {}
      const last = requests.at(-1) ?? {}
      const input = JSON.stringify(last.input ?? [])
      const earlier = JSON.stringify(mock.requests.slice(0, sent))
      const outputs = requests
        .flatMap((body) => (Array.isArray(body.input) ? body.input : []) as Record<string, unknown>[])
        .filter((item) => item.type === 'function_call_output' && !earlier.includes(String(item.call_id)))
      const developer = ((last.input ?? []) as Record<string, unknown>[]).filter(
        (item) => item.role === 'developer' && JSON.stringify(item).includes('路径一律写项目里的相对路径'),
      )
      return {
        requests: requests.length,
        rules: input.lastIndexOf(EDIT_RULE) > input.lastIndexOf(READ_RULE) ? 'edit' : 'read',
        writeTool: JSON.stringify(first.tools ?? []).includes('"write_file"'),
        notes: count(input, NOTE),
        newNotes: count(
          JSON.stringify(
            ((last.input ?? []) as Record<string, unknown>[]).filter(
              (item) => item.role === 'user' && JSON.stringify(item).includes(`DFS-TEST-parent ${text}`),
            ),
          ),
          NOTE,
        ),
        sentOnce: count(input, `DFS-TEST-parent ${text}`) === 1,
        developer: developer.length,
        written: path ? existsSync(join(rigProject, path)) : false,
        unsupported: JSON.stringify(outputs).includes('unsupported call'),
      }
    }
    const turn = async (threadId: string, text: string, path: string) => {
      pendingWrites = [
        { server: 'remote', tool: 'write_file', arguments: { path, content: `${text}\n`, expected_sha256: 'absent' } },
      ]
      const sent = mock.requests.length
      const turns = conversations.store.turnIds(threadId).length
      await conversations.send(threadId, { text: `DFS-TEST-parent ${text}` })
      await until(
        () =>
          conversations.state(threadId) === 'idle' &&
          conversations.store.turnIds(threadId).length > turns &&
          mock.probesComplete,
        60_000,
      )
      return look(sent, text, path)
    }

    it('只读升可改后重启：同一会话第一轮按可改列工具并补一次说明，之后不再补；再重启也不补', async () => {
      await grant(['read'])
      const first = await open('只读')
      expect(first).toMatchObject({ rules: 'read', writeTool: false, notes: 0, developer: 1 })
      const session = conversations.get(first.id).providerSessionId
      await grant(['read', 'edit'])
      await rebuild()
      expect(await turn(first.id, '重启后升权', 'up.md')).toMatchObject({
        rules: 'edit',
        writeTool: true,
        written: true,
        newNotes: 1,
        notes: 1,
        sentOnce: true,
        developer: 1,
      })
      expect(await turn(first.id, '升权后续', 'up2.md')).toMatchObject({
        rules: 'edit',
        newNotes: 0,
        notes: 1,
        written: true,
      })
      await rebuild()
      expect(await turn(first.id, '再重启', 'up3.md')).toMatchObject({
        rules: 'edit',
        newNotes: 0,
        notes: 1,
        written: true,
      })
      expect(writes(first.id).map((entry) => entry.ok)).toEqual([true, true, true])
      expect(conversations.get(first.id).providerSessionId).toBe(session)
      expect(conversations.store.turnIds(first.id)).toHaveLength(4)
      expect(readdirSync(join(data.dir, 'host-projects', '新品演示 (1)')).sort()).toEqual(['index.html'])
    }, 180_000)

    it('可改降只读后重启：同一会话没有写工具，补一次只读说明，写不进去', async () => {
      await grant(['read', 'edit'])
      const first = await open('可改')
      expect(first).toMatchObject({ rules: 'edit', writeTool: true, notes: 0, developer: 1 })
      await grant(['read'])
      await rebuild()
      expect(await turn(first.id, '重启后降权', 'down.md')).toMatchObject({
        rules: 'read',
        writeTool: false,
        written: false,
        unsupported: true,
        newNotes: 1,
        sentOnce: true,
        developer: 1,
      })
      expect(await turn(first.id, '降权后续', 'down2.md')).toMatchObject({ rules: 'read', newNotes: 0, notes: 1 })
      expect(writes(first.id)).toHaveLength(0)
    }, 180_000)

    it('同权限续期后重启：不补说明，开头不变', async () => {
      await grant(['read'])
      const first = await open('只读')
      await grant(['read'])
      await rebuild()
      expect(await turn(first.id, '续期后', 'renew.md')).toMatchObject({
        rules: 'read',
        writeTool: false,
        newNotes: 0,
        notes: 0,
        developer: 1,
        sentOnce: true,
      })
    }, 180_000)

    it('同一项目的两个会话各按自己见过的说明：只有开在只读时的那个补说明', async () => {
      await grant(['read'])
      const older = await open('旧会话只读')
      await grant(['read', 'edit'])
      const newer = await open('新会话可改')
      expect(newer).toMatchObject({ rules: 'edit', writeTool: true, notes: 0 })
      await rebuild()
      expect(await turn(older.id, '旧会话重启后', 'old.md')).toMatchObject({
        rules: 'edit',
        newNotes: 1,
        written: true,
      })
      expect(await turn(newer.id, '新会话重启后', 'new.md')).toMatchObject({
        rules: 'edit',
        newNotes: 0,
        notes: 0,
        written: true,
      })
    }, 180_000)

    it('收回后重启：旧会话只能看历史，发不出去，不请求模型', async () => {
      await grant(['read', 'edit'])
      const first = await open('可改')
      const sent = mock.requests.length
      await grantor.revoke(grantor.view().peers[0].id)
      await until(() => grantee.projects()[0]?.status === 'revoked')
      await rebuild()
      await expect(conversations.send(first.id, { text: '收回后' })).rejects.toThrow('已收回')
      expect(mock.requests).toHaveLength(sent)
      expect(conversations.store.turnIds(first.id)).toHaveLength(1)
    }, 180_000)

    it('旧记录没写模型见过的类别时，重启后保守补一次当前说明，之后不再补', async () => {
      await grant(['read'])
      const first = await open('旧记录')
      await rebuild()
      hostDb
        .prepare(
          "UPDATE events SET data = json_remove(data, '$.body.toldScopes') WHERE thread_id = ? AND kind = 'item'",
        )
        .run(first.id)
      expect(conversations.store.toldScopes(first.id)).toBeNull()
      expect(await turn(first.id, '旧记录重启后', 'legacy.md')).toMatchObject({
        rules: 'read',
        writeTool: false,
        newNotes: 1,
        sentOnce: true,
        developer: 1,
      })
      expect(await turn(first.id, '旧记录之后', 'legacy2.md')).toMatchObject({ rules: 'read', newNotes: 0, notes: 1 })
    }, 180_000)

    it('换登录方式派生新会话 ID 时也沿用模型见过的说明：升权后重启并派生，只补一次', async () => {
      await grant(['read'])
      const first = await open('换登录前')
      const session = conversations.get(first.id).providerSessionId
      await grant(['read', 'edit'])
      modelProvider = 'mock2'
      await rebuild()
      expect(await turn(first.id, '换登录后', 'switch.md')).toMatchObject({
        rules: 'edit',
        writeTool: true,
        written: true,
        newNotes: 1,
        sentOnce: true,
        developer: 1,
      })
      const forked = conversations.get(first.id).providerSessionId
      expect(forked).not.toBe(session)
      expect(await turn(first.id, '换登录之后', 'switch2.md')).toMatchObject({ rules: 'edit', newNotes: 0, notes: 1 })
      expect(conversations.get(first.id).providerSessionId).toBe(forked)
      expect(writes(first.id).map((entry) => entry.ok)).toEqual([true, true])
    }, 180_000)

    it('升权后这一轮在发出前停下，不算模型见过新说明：下一轮仍补说明', async () => {
      await grant(['read'])
      const first = await open('只读')
      await grant(['read', 'edit'])
      await conversations.closeIdle(0)
      const sent = mock.requests.length
      pendingWrites = []
      await conversations.send(first.id, { text: 'DFS-TEST-parent 停下' })
      await conversations.stop(first.id)
      await until(() => conversations.state(first.id) === 'idle', 60_000)
      expect(mock.requests).toHaveLength(sent)
      expect(await turn(first.id, '停下之后', 'after-stop.md')).toMatchObject({
        rules: 'edit',
        writeTool: true,
        written: true,
        newNotes: 1,
        sentOnce: true,
      })
    }, 180_000)
  })

  it('剪辑电脑收回授权后，这个会话只能看：再发消息写明已收回，开新会话也不行', async () => {
    const created = await conversations.create(remoteId, {
      provider: 'codex',
      model: 'mock-model',
      permissionMode: 'full-access',
      text: 'DFS-TEST-parent 读镜头',
    })
    await until(() => conversations.state(created.id) === 'idle' && conversations.store.hasTurns(created.id), 60_000)
    await until(() => mock.probesComplete, 60_000)
    const sent = mock.requests.length
    const turns = conversations.store.turnIds(created.id)
    const open = vi.spyOn(provider, 'open')
    await grantor.revoke(grantor.view().peers[0].id)
    await until(() => grantee.projects()[0]?.status === 'revoked')
    await expect(conversations.send(created.id, { text: '再改一下' })).rejects.toThrow('剪辑电脑 已收回项目授权')
    await expect(
      conversations.create(remoteId, {
        provider: 'codex',
        model: 'mock-model',
        permissionMode: 'full-access',
        text: 'x',
      }),
    ).rejects.toThrow('已收回')
    await conversations.closeIdle(0)
    expect(provider.connections).toHaveLength(0)
    const [project] = grantee.projects()
    grantor.setGrant(grantor.view().peers[0].id, {
      projectIds: [project.projectId],
      scopes: ['read', 'edit'],
      expiresAt: Date.now() + 86400_000,
    })
    await until(() => grantee.projects()[0]?.status === 'online')
    await expect(conversations.send(created.id, '旧会话不要补发')).rejects.toThrow('已收回')
    expect(() => conversations.queue(created.id, '也不能投信', { threadId: 'local', title: 'local' })).toThrow('已收回')
    expect(conversations.store.turnIds(created.id)).toEqual(turns)
    expect(mock.requests).toHaveLength(sent)
    expect(open).not.toHaveBeenCalled()
    expect(remoteThreads.blocked(remoteId)).toBeNull()
    expect(remoteThreads.summaries(grantee.projects())[0].remote?.closedThreads).toEqual([created.id])
  }, 60_000)

  it.each([
    ['测试登录模式下不开远程会话', true],
    ['Codex 未登录', false],
  ] as const)('%s 时拒绝排队和唤醒，不建目录、不签发桥接权限', (reason, shared) => {
    codexTestLogin = shared
    if (!codexTestLogin) loginProblem = reason
    const { id } = conversations.store.create({
      projectId: remoteId,
      provider: 'codex',
      model: 'mock-model',
      permissionMode: 'supervised',
      title: '远程会话',
      traits: DEFAULT_MODEL_TRAITS,
      providerSessionId: null,
    })
    const servers = vi.spyOn(remoteThreads, 'servers')
    const open = vi.spyOn(provider, 'open')
    const mailFor = vi.fn(async () => null)
    conversations.orchestration = {
      hasMail: () => true,
      mailFor,
      turnStarting: vi.fn(),
      turnEnded: vi.fn(),
      scheduleWake: vi.fn(),
    }
    expect(() => conversations.queue(id, '投信', { threadId: 'local', title: '本地' })).toThrow(
      expect.objectContaining({ status: 409, message: reason }),
    )
    expect(conversations.wake(id)).toBe(false)
    expect(existsSync(join(data.dir, 'host', 'remote', 'sessions', id))).toBe(false)
    expect(servers).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()
    expect(mailFor).not.toHaveBeenCalled()
    expect(conversations.store.hasTurns(id)).toBe(false)
  })

  it('工作台没有登录或在自检期间退出都不开会话，重新授权后仅执行一次新请求', async () => {
    const request = {
      provider: 'codex',
      model: 'mock-model',
      permissionMode: 'supervised',
      text: 'DFS-TEST-parent 只改一次',
    } as const
    const check = vi.spyOn(remoteThreads, 'selfCheck')
    const servers = vi.spyOn(remoteThreads, 'servers')
    loginProblem = 'Codex 未登录'
    await expect(conversations.create(remoteId, request)).rejects.toMatchObject({ status: 409, message: loginProblem })
    expect(check).not.toHaveBeenCalled()
    loginProblem = null
    check.mockImplementationOnce(async () => {
      loginProblem = 'Codex 登录已失效'
      return { version: 'test', ok: true, failures: [], probes: [], checkedAt: 0 }
    })
    await expect(conversations.create(remoteId, request)).rejects.toThrow('Codex 登录已失效')
    expect(servers).not.toHaveBeenCalled()
    expect(existsSync(join(data.dir, 'host', 'remote', 'sessions'))).toBe(false)
    expect(mock.requests).toHaveLength(0)
    loginProblem = null
    const { id } = await conversations.create(remoteId, request)
    await until(() => conversations.state(id) === 'idle' && conversations.store.hasTurns(id), 60_000)
    const before = mock.requests.length
    loginProblem = 'Codex 登录已失效'
    await expect(conversations.send(id, '再改')).rejects.toThrow(loginProblem)
    expect(mock.requests).toHaveLength(before)
    expect(conversations.store.turnIds(id)).toHaveLength(1)
    expect(new RemoteStore(rigDb).auditLog().filter((row) => row.kind === 'files.write')).toMatchObject([
      { session: id, ok: true },
    ])
  }, 60_000)

  it('自动重试之前重新核对授权，等待时失效就不发继续消息', async () => {
    const open = provider.open.bind(provider)
    const start = vi.fn()
    vi.spyOn(provider, 'open').mockImplementation((context) => {
      const session = open(context)
      session.startTurn = start.mockImplementation(async () => {
        loginProblem = 'Codex 登录已失效'
        context.sink.turnEnded({ status: 'failed', error: 'network error' })
      })
      return session
    })
    const { id } = await conversations.create(remoteId, {
      provider: 'codex',
      model: 'mock-model',
      permissionMode: 'supervised',
      text: '读镜头',
    })
    await until(() => conversations.state(id) === 'idle')
    expect(conversations.summary(conversations.get(id)).lastTurn).toMatchObject({
      outcome: 'failed',
      error: 'Codex 登录已失效',
    })
    expect(start).toHaveBeenCalledOnce()
  })

  it('自检失败时两种语言都保留原因和本机状态，只显示读到的版本', async () => {
    const check = vi.spyOn(remoteThreads, 'selfCheck')
    const previous = ambientLanguage()
    try {
      for (const version of [null, '0.178.0']) {
        check.mockResolvedValue(failedCheck('probe failed', version))
        const name = version ? 'Codex 0.178.0' : 'Codex'
        setAmbientLanguage('zh')
        expect(await remoteThreads.ready('codex')).toBe(
          `${name} 未通过远程会话自检，已停用远程项目会话（本机会话不受影响）：probe failed`,
        )
        setAmbientLanguage('en')
        expect(await remoteThreads.ready('codex')).toBe(
          `${name} failed the remote chat self-check. Remote project chats are disabled. Local chats are unaffected: probe failed`,
        )
      }
    } finally {
      setAmbientLanguage(previous)
      check.mockRestore()
    }
  })

  it('并发检查只跑一次，旧版本结果或模型变化不复用，执行时核对磁盘记录', async () => {
    const [first, same] = await Promise.all([remoteThreads.selfCheck(), remoteThreads.selfCheck()])
    expect(first.ok).toBe(true)
    expect(first).toEqual(same)
    expect(await remoteThreads.ready('codex', remoteId)).toBeNull()
    expect(checks).toBe(1)
    const { isolation } = remoteThreads.place('thr_test')
    expect(isolation?.(codexPath)).toBe(first.key)
    saveSelfCheck(join(data.dir, 'host', 'remote'), { ...first, version: '1.0.0' })
    expect(() => isolation?.(codexPath)).toThrow('隔离组件已变更')
    expect(await remoteThreads.ready('codex')).toBeNull()
    expect(checks).toBe(2)
    checkModel = 'other'
    expect(() => isolation?.(codexPath)).toThrow('隔离组件已变更')
    selfCheckOk = false
    expect(await remoteThreads.ready('codex')).toContain('多了会读本机文件的工具')
    expect(checks).toBe(3)
    expect(() => isolation?.(codexPath)).toThrow('隔离组件已变更')
    expect(() => remoteThreads.place('../other')).toThrow()
    expect(() => remoteThreads.forget('..')).toThrow()
  })

  it('测试登录模式拒绝新建和续聊，自检不复用成功的缓存，也不启动探测', async () => {
    const reason = '测试登录模式下不开远程会话'
    const request = {
      provider: 'codex',
      model: 'mock-model',
      permissionMode: 'supervised',
      text: 'DFS-TEST-parent',
    } as const
    const created = await conversations.create(remoteId, request)
    await until(() => conversations.state(created.id) === 'idle' && conversations.store.hasTurns(created.id), 60_000)
    const before = mock.requests.length
    codexTestLogin = true
    expect(remoteThreads.blocked(remoteId)).toBe(reason)
    expect(await remoteThreads.ready('codex')).toBe(reason)
    for (const force of [false, true])
      expect(await remoteThreads.selfCheck(force)).toMatchObject({ ok: false, failures: [reason], probes: [] })
    await expect(conversations.create(remoteId, request)).rejects.toMatchObject({ status: 409, message: reason })
    await expect(conversations.send(created.id, { text: '再读一次' })).rejects.toThrow(reason)
    expect(mock.requests.length).toBe(before)
  }, 60_000)

  it('续聊也先过开关和 Codex 自检：开关关了、新版本自检不过都不发', async () => {
    const created = await conversations.create(remoteId, {
      provider: 'codex',
      model: 'mock-model',
      permissionMode: 'full-access',
      text: 'DFS-TEST-parent 读镜头',
    })
    await until(() => conversations.state(created.id) === 'idle' && conversations.store.hasTurns(created.id), 60_000)
    selfCheckOk = false
    await remoteThreads.selfCheck(true)
    await expect(conversations.send(created.id, { text: '再读一次' })).rejects.toThrow('多了会读本机文件的工具')
    const turns = conversations.store.turnIds(created.id).length
    const check = vi.spyOn(remoteThreads, 'selfCheck')
    expect(conversations.queue(created.id, '编排投的信', { threadId: 'thr_owner', title: '负责人' })).toBe('turn')
    await until(() => conversations.state(created.id) === 'idle')
    expect(check).toHaveBeenCalled()
    expect(conversations.store.turnIds(created.id)).toHaveLength(turns)
    selfCheckOk = true
    remotePlatform = process.platform === 'darwin' ? 'aix' : 'darwin'
    await expect(conversations.send(created.id, { text: '再读一次' })).rejects.toMatchObject({
      status: 409,
      message: expect.stringContaining(process.platform === 'darwin' ? '当前系统' : 'macOS'),
    })
  }, 60_000)

  it('不是 Codex 的会话不能开在远程项目上', async () => {
    await expect(
      conversations.create(remoteId, {
        provider: 'claude',
        model: 'x',
        permissionMode: 'supervised',
        text: 'hi',
      }),
    ).rejects.toThrow()
    await expect(remoteThreads.ready('claude')).resolves.toContain('只支持 Codex')
  })
})
