import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { join } from 'node:path'
import { remotePeerPrefix } from '@dfs/contracts'
import { Hono } from 'hono'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { REMOTE_PLUGIN_VERSIONS, type RemoteScope, remoteProjectId } from '../../shared/api.ts'
import type { AppEnv } from '../app.ts'
import { type Database, openDatabase, transaction } from '../db.ts'
import { deferred } from '../deferred.ts'
import { EventHub } from '../events.ts'
import { MediaStore } from '../media.ts'
import { Projects } from '../projects.ts'
import { plainSecrets, SecretStore } from '../secrets.ts'
import { closeServer, FakeProvider, listen, makeVideoRepo, tempDir, until, writeText } from '../testing.ts'
import { Conversations } from '../threads/conversations.ts'
import { RemoteBridge } from './bridge.ts'
import { Delegation } from './delegation.ts'
import { RemoteError } from './files.ts'
import { RemoteGrantee } from './grantee.ts'
import { type GrantorDeps, RemoteGrantor } from './grantor.ts'
import { loadIdentity } from './identity.ts'
import { relationshipFor } from './peer-handshake.ts'
import { hostRpc, pluginReader } from './plugin-reader.ts'
import { handleRemotePeerHttp, mountRemoteRoutes, type RemoteService, upgradeRemotePeer } from './service.ts'
import { RemoteStore } from './store.ts'
import { delegatedPrefix, delegatedTurn } from './task-protocol.ts'
import { RemoteThreads } from './threads.ts'
import { digestOf, RemoteWrites } from './writes.ts'

const cleanup: (() => Promise<void>)[] = []
async function closeAll() {
  const failures: unknown[] = []
  for (const close of cleanup.splice(0)) await close().catch((error: unknown) => failures.push(error))
  if (failures.length) throw new AggregateError(failures, '委托测试收尾失败')
}
afterEach(closeAll)

interface Running {
  db?: Database
  grantee?: RemoteGrantee
  grantor?: RemoteGrantor
  server?: Server
  conversations?: Conversations
}

async function shutdown(label: string, temp: ReturnType<typeof tempDir>, running: Running) {
  const failures: unknown[] = []
  const step = async (run: () => unknown) => {
    try {
      await run()
    } catch (error) {
      failures.push(error)
    }
  }
  await step(() => running.grantor?.close())
  await step(() => running.grantee?.close())
  await step(() => running.server && closeServer(running.server))
  await step(() => running.conversations?.shutdown())
  await step(() => running.db?.close())
  await step(() => temp.remove())
  if (failures.length) throw new AggregateError(failures, `${label} 收尾失败`)
}

const wakers = new Set<() => void>()
async function published<T>(check: () => T | undefined | false | null, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const value = check()
    if (value) return value
    const left = deadline - Date.now()
    if (left <= 0) throw new Error('等待超时')
    await new Promise<void>((resolve) => {
      const wake = () => {
        clearTimeout(timer)
        wakers.delete(wake)
        resolve()
      }
      const timer = setTimeout(wake, left)
      wakers.add(wake)
    })
  }
}

async function machine(label: string, projectId?: string) {
  const temp = tempDir('delegation-')
  const running: Running = {}
  cleanup.push(() => shutdown(label, temp, running))
  const db = openDatabase(':memory:')
  running.db = db
  const projects = new Projects(db, { home: temp.dir })
  const root = makeVideoRepo(temp.dir, 'demo', 'root')
  if (projectId)
    writeText(join(root, '.dfs/project.json'), JSON.stringify({ id: projectId, engine: 'remotion', engineDir: '.' }))
  const id = projects.add(root).id
  writeText(join(root, 'marker.txt'), label)
  const store = new RemoteStore(db)
  const identity = loadIdentity(new SecretStore(join(temp.dir, 'secrets'), plainSecrets))
  const deps = {
    store,
    identity,
    name: () => label,
    pluginVersions: { ...REMOTE_PLUGIN_VERSIONS },
    publish: () => {
      service.delegation?.changed()
      for (const wake of [...wakers]) wake()
    },
  }
  const grantee = new RemoteGrantee(deps)
  running.grantee = grantee
  let busy: string | null = null
  const writes = new RemoteWrites({ db, dir: join(temp.dir, 'writes'), name: deps.name, localWriter: () => busy })
  const options: GrantorDeps = { ...deps, grantee, projects, writes }
  const grantor = new RemoteGrantor(options)
  running.grantor = grantor
  const service: RemoteService = { ...deps, grantee, grantor }
  const bridge = new RemoteBridge(grantee)
  const provider = Object.assign(new FakeProvider() as Omit<FakeProvider, 'id'>, { id: 'codex' as const })
  const threads = new RemoteThreads({
    dir: join(temp.dir, 'remote'),
    bridge,
    servers: () => [],
    codex: {
      codexTestLogin: false,
      remoteLoginProblem: () => null,
      config: () => {
        throw Error()
      },
    },
  })
  const ready = vi.spyOn(threads, 'ready').mockResolvedValue(null)
  const providerState = { enabled: true }
  const open = () => {
    const opened = new Conversations({
      db,
      projects,
      providers: [provider],
      hub: new EventHub(),
      remote: threads,
      enabled: () => providerState.enabled,
    })
    bridge.turnOf = (session) => opened.currentTurn(session)
    running.conversations = opened
    return opened
  }
  let conversations = open()
  const media = new MediaStore(join(temp.dir, 'media'))
  const restartTasks = () =>
    new Delegation(db, service, projects, bridge, {
      threads,
      conversations,
      media,
      enabled: () => providerState.enabled,
      model: async () => 'mock',
    })
  const tasks = restartTasks()
  service.delegation = tasks
  const app = new Hono<AppEnv>()
  mountRemoteRoutes(app, service)
  const server = createServer((req, res) => void handleRemotePeerHttp(service, req, res))
  server.on('upgrade', (req, socket, head) => upgradeRemotePeer(service, req, socket, head))
  running.server = server
  const origin = await listen(server)
  grantor.start()
  return {
    app,
    media,
    restart: () => {
      service.delegation = restartTasks()
    },
    rebuild: async () => {
      await conversations.shutdown()
      conversations = open()
      service.delegation = restartTasks()
    },
    store,
    id,
    root,
    db,
    origin,
    provider,
    providerState,
    grantee,
    grantor,
    tasks,
    identity,
    bridge,
    ready,
    get conversations() {
      return conversations
    },
    writes,
    options,
    busy: (value: string | null) => {
      busy = value
    },
  }
}
type Machine = Awaited<ReturnType<typeof machine>>

function peer(a: Machine, b: Machine) {
  const found = relationshipFor(a.store, b.identity.publicKey)
  if (!found) throw Error('missing')
  return found
}
async function pair(a: Machine, b: Machine) {
  const remote = await a.grantor.connect(b.origin, b.grantee.invite().code)
  a.grantor.confirm(remote.id)
  b.grantor.confirm(peer(b, a).granteeId)
  await published(() => a.grantee.offers.has(peer(a, b).grantorId) && b.grantee.offers.has(peer(b, a).grantorId))
}
async function grant(host: Machine, to: Machine, scopes: RemoteScope[] = ['read', 'edit'], duration = 60_000) {
  const current = host.grantor.setGrant(peer(host, to).granteeId, {
    projectIds: [host.id],
    scopes,
    expiresAt: Date.now() + duration,
  })
  await published(() =>
    to.grantee.projects().some((p) => p.peerId === peer(to, host).grantorId && p.generation === current.generation),
  )
}
async function choose(operator: Machine, agent: Machine, host: Machine) {
  agent.tasks.agent.allow(peer(agent, operator).granteeId, true)
  const id = peer(operator, agent).grantorId
  const grant = await published(() => operator.grantee.offers.get(id) || null)
  return {
    agent: id,
    grant,
    project: operator === host ? host.id : remoteProjectId(peer(operator, host).grantorId, host.id),
  }
}
async function setup(mode = 'separate', duration?: number) {
  const a = await machine('A')
  const b = await machine('B', a.id)
  await pair(a, b)
  const c = mode === 'operator' ? a : mode === 'agent' ? b : await machine('C', a.id)
  if (c !== a && c !== b) {
    await pair(a, c)
    await pair(b, c)
  }
  if (c !== a) await grant(c, a, undefined, duration)
  if (c !== b) await grant(c, b, undefined, duration)
  const choice = await choose(a, b, c)
  const selection = await a.tasks.inspect(choice)
  expect(selection.problem).toBeNull()
  const input = {
    ...choice,
    stamp: selection.stamp ?? '',
    session: delegatedPrefix + randomUUID(),
    text: 'third shot',
    language: 'en' as const,
    id: randomUUID(),
  }
  const key = { peerId: input.session, projectId: c.id }
  const write = (path = 'note.txt') =>
    b.bridge.call(key, input.session, 'write_file', { path, content: 'm3', expected_sha256: 'absent' }, 'en')
  return { a, b, c, choice, input, key, write }
}

function renderJobs(c: Machine) {
  const jobs = { running: null as string | null, attempts: [] as string[] }
  c.options.plugins = pluginReader(async (project, plugin, method, params, turn, recheck, verify) => {
    if (method === 'tools/list') return { tools: [{ name: 'render' }, { name: 'cancel_render' }] }
    if (verify) await verify()
    recheck?.()
    if (project !== c.id || plugin !== 'editor' || !turn) throw Error()
    if ((params as { name: string }).name === 'render') jobs.running = turn.thread
    else {
      const prefix = remotePeerPrefix(turn.thread)
      jobs.attempts.push(prefix)
      if (!jobs.running?.startsWith(prefix)) return { isError: true }
      jobs.running = null
    }
    return { isError: false }
  })
  return jobs
}

describe('0217 双向验签、真实授权和桥接，模拟 Codex 和自检', () => {
  it('受托机停用后拒绝旧选择，新检查不可用，重新启用无需重新授权', async () => {
    const { a, b, input, choice } = await setup('operator')
    b.providerState.enabled = false
    expect((await a.tasks.inspect(choice)).problem).toBeTruthy()
    await expect(a.tasks.submit(input)).rejects.toThrow()
    expect(b.provider.sessions).toHaveLength(0)
    b.providerState.enabled = true
    const selection = await a.tasks.inspect(choice)
    expect(selection.problem).toBeNull()
    await a.tasks.submit({ ...input, id: randomUUID(), stamp: selection.stamp ?? '' })
    expect(b.provider.sessions).toHaveLength(1)
  })

  it.each(['separate', 'operator', 'agent'])('只改目标副本，拒绝重复提交、直接降级和改报轮次 %s', async (mode) => {
    const { a, b, c, choice, input, key, write } = await setup(mode)
    await a.tasks.submit(input)
    expect(b.provider.sessions).toHaveLength(1)
    expect(b.provider.sessions[0].ctx.remote).toBeTruthy()
    expect(a.conversations.store.all()).toEqual([])
    expect(b.conversations.currentTurn(input.session)).toBe(delegatedTurn(input.id))
    await expect(a.tasks.submit(input)).rejects.toMatchObject({ code: 'uncertain' })
    await expect(b.conversations.send(input.session, 'bypass')).rejects.toMatchObject({ code: 'unverified-task' })
    expect((await write()).isError).toBeFalsy()
    expect(readFileSync(join(c.root, 'note.txt'), 'utf8')).toBe('m3')
    for (const machine of [a, b]) if (machine !== c) expect(existsSync(join(machine.root, 'note.txt'))).toBe(false)
    expect(c.store.auditLog()[0]).toMatchObject({ initiatorName: 'A', peerName: 'B', session: input.session, ok: true })
    if (c !== b) {
      const host = peer(b, c).grantorId
      await expect(b.grantee.call(host, c.id, 'project.info', {}, input.session)).rejects.toMatchObject({
        code: 'unverified-task',
      })
      await expect(
        b.grantee.call(host, c.id, 'project.info', { turn: 'wrong' }, input.session, undefined, input.id),
      ).rejects.toMatchObject({ code: 'unverified-task' })
    }
    expect((await b.bridge.call(key, input.session, 'assets_find_assets', {}, 'en')).isError).toBe(true)
    b.provider.sessions[0].ctx.sink.turnEnded({ status: 'completed' })
    expect(b.bridge.project(key)).toBeNull()
    await until(() => c.store.auditLog().some((row) => row.kind === 'turn.changes' && row.ok))
    await until(() =>
      b.conversations.store
        .delegatedBacklog(input.session, c.id)
        .some((event) => event.kind === 'turn' && event.data.type === 'changes'),
    )
    const seen = await a.tasks.inspect({ ...choice, session: input.session })
    expect(seen.entries.some((item) => item.kind === 'changes' && item.text.includes('note.txt'))).toBe(true)
    expect((await write('late.txt')).isError).toBe(true)
    await a.tasks.submit({ ...input, id: randomUUID(), text: 'more' })
    expect(b.provider.sessions[0].turns).toHaveLength(2)
    expect((await write('more.txt')).isError).toBeFalsy()
  })
  it.each([
    ['separate', 'a', true],
    ['separate', 'b', true],
    ['agent', 'a', true],
    ['operator', 'b', true],
    ['separate', 'a', false],
  ] as const)('按委托任务停止已出片的原轮，重授不追停 %s %s %s', async (mode, subject, immediate) => {
    const { a, b, c, choice, input } = await setup(mode)
    for (const machine of [a, b]) if (machine !== c) await grant(c, machine, ['read', 'render'])
    const stamp = (await a.tasks.inspect(choice)).stamp ?? ''
    await a.tasks.submit({ ...input, stamp })
    const jobs = renderJobs(c)
    await b.tasks.agent.call(input.session, c.id, 'plugin.call', { plugin: 'editor', tool: 'render' }, true)
    const prefix = `remote:task-${input.id}:`
    expect(jobs.running).toMatch(prefix)
    b.provider.sessions[0].ctx.sink.turnEnded({ status: 'completed' })
    await until(() => c.store.auditLog().some((row) => row.kind === 'turn.changes' && row.ok))
    c.restart()
    const party = subject === 'a' ? a : b
    const id = peer(c, party).granteeId
    const stop = () => c.grantor.revoke(id, { projectId: c.id, stopRenders: true })
    if (immediate) {
      expect(await stop()).toBe(1)
      expect(jobs.running).toBeNull()
      expect(jobs.attempts).toEqual([prefix])
    } else {
      expect(await c.grantor.revoke(id, { projectId: c.id })).toBe(0)
      expect(jobs.attempts).toEqual([])
      await grant(c, party, ['read', 'render'])
      expect(await stop()).toBe(0)
      expect(jobs.attempts).not.toContain(prefix)
      expect(jobs.running).toMatch(prefix)
    }
  })

  it('同一助手替两台电脑出片，撤销其中一台不影响另一台的作业', async () => {
    const { a, b, c, input, choice } = await setup()
    const d = await machine('D', c.id)
    await pair(d, b)
    await pair(d, c)
    for (const machine of [a, b, d]) await grant(c, machine, ['read', 'render'])
    const other = await choose(d, b, c)
    const second = {
      ...input,
      ...other,
      id: randomUUID(),
      session: delegatedPrefix + randomUUID(),
      stamp: (await d.tasks.inspect(other)).stamp ?? '',
    }
    const jobs = renderJobs(c)
    const call = (session: string, tool: string) =>
      b.tasks.agent.call(session, c.id, 'plugin.call', { plugin: 'editor', tool }, true)
    await a.tasks.submit({ ...input, stamp: (await a.tasks.inspect(choice)).stamp ?? '' })
    await call(input.session, 'render')
    const first = jobs.running ?? ''
    await d.tasks.submit(second)
    await call(second.session, 'render')
    const job = jobs.running ?? ''
    expect(remotePeerPrefix(first)).not.toBe(remotePeerPrefix(job))
    expect(await call(input.session, 'cancel_render')).toMatchObject({ isError: true })
    expect(await c.grantor.revoke(peer(c, a).granteeId, { stopRenders: true })).toBe(0)
    expect(jobs.running).toBe(job)
    expect(await c.grantor.revoke(peer(c, d).granteeId, { stopRenders: true })).toBe(1)
    expect(jobs.running).toBeNull()
  })

  it('发起端离线后不靠发起端验权，撤销改权限即时生效', async () => {
    const { a, b, c, input, write } = await setup()
    await a.tasks.submit(input)
    a.grantor.close()
    await until(() => !b.grantee.online(peer(b, a).grantorId))
    expect((await write()).isError).toBeFalsy()
    c.grantor.setGrant(peer(c, a).granteeId, { projectIds: [c.id], scopes: ['read'], expiresAt: Date.now() + 60000 })
    expect((await write('lost.txt')).isError).toBe(true)
    expect(existsSync(join(c.root, 'lost.txt'))).toBe(false)
  })
  it('委托会话在两端授权调整后，下一轮按交集换工具和说明：只有一端能改时不给写工具，同权限续期不换进程', async () => {
    const { a, b, c, choice, input, key, write } = await setup()
    const sessions = b.provider.sessions
    const names = async () => (await b.bridge.tools(key, input.session, 'en')).map((tool) => tool.name)
    const finish = async () => {
      const done = c.store.auditLog().filter((row) => row.kind === 'turn.changes').length
      sessions.at(-1)?.turns.at(-1)?.onAccepted?.()
      sessions.at(-1)?.ctx.sink.turnEnded({ status: 'completed' })
      await until(() => c.store.auditLog().filter((row) => row.kind === 'turn.changes').length > done)
      await until(() => b.conversations.currentTurn(input.session) === null)
    }
    const submit = async (path: string) => {
      const stamp = (await a.tasks.inspect(choice)).stamp ?? ''
      await a.tasks.submit({ ...input, id: randomUUID(), stamp, text: path })
      const turn = sessions.at(-1)?.turns.at(-1)
      const tools = await names()
      return {
        sessions: sessions.length,
        edit: tools.includes('write_file') && tools.includes('edit_file'),
        regranted: turn?.text.includes('The grant for this project changed') ?? false,
        rules: (sessions.at(-1)?.ctx.instructions ?? '').includes('Change files with edit_file') ? 'edit' : 'read',
        written: !(await write(path)).isError && existsSync(join(c.root, path)),
      }
    }
    await a.tasks.submit(input)
    expect(sessions).toHaveLength(1)
    const tools = await names()
    expect(tools).toContain('write_file')
    expect(tools).not.toContain('delegate_task')
    const { instructions, skills } = sessions[0].ctx
    expect(instructions).toContain('No child chats or worktrees')
    expect(instructions).toContain('only project asset IDs explicitly provided in this turn')
    expect(instructions).not.toMatch(/delegate_task|apply_patch|Skill index/)
    expect(skills).toBeNull()
    await finish()
    await grant(c, a, ['read'])
    expect(await submit('operator-read.txt')).toEqual({
      sessions: 2,
      edit: false,
      regranted: true,
      rules: 'read',
      written: false,
    })
    expect(sessions[0].closed).toBe(true)
    await finish()
    await grant(c, a)
    await grant(c, b, ['read'])
    expect(await submit('agent-read.txt')).toEqual({
      sessions: 2,
      edit: false,
      regranted: false,
      rules: 'read',
      written: false,
    })
    await finish()
    await grant(c, b)
    expect(await submit('both-edit.txt')).toEqual({
      sessions: 3,
      edit: true,
      regranted: true,
      rules: 'edit',
      written: true,
    })
    await finish()
    await grant(c, a)
    await grant(c, b)
    expect(await submit('renewed.txt')).toEqual({
      sessions: 3,
      edit: true,
      regranted: false,
      rules: 'edit',
      written: true,
    })
    expect(
      readdirSync(c.root)
        .filter((name) => name.endsWith('.txt'))
        .sort(),
    ).toEqual(['both-edit.txt', 'marker.txt', 'renewed.txt'])
    await finish()
    b.grantee.pluginVersions.shotlist = 2
    b.grantor.refreshAgent(peer(b, a).granteeId)
    await published(() => a.grantee.pluginIssues(peer(a, c).grantorId, choice.agent).length === 1)
    expect((await a.tasks.inspect(choice)).pluginIssues).toEqual([{ plugin: 'shotlist', caller: 2, host: 1 }])
    expect(await submit('compatible-file.txt')).toMatchObject({ sessions: 4, regranted: false, written: true })
    const before = c.store.auditLog().length
    const blocked = await b.bridge.call(key, input.session, 'shotlist_update_shot', {}, 'en')
    expect(blocked.content[0]).toMatchObject({
      text: expect.stringMatching(/Shot list.*agent computer 2.*project host 1.*Update the project host/),
    })
    expect(c.store.auditLog()).toHaveLength(before)
  })
  it('委托会话改权后助手端重启：同一会话按交集列工具，模型最后见到的说明和工具一致，只补一次', async () => {
    const { a, b, c, choice, input, key, write } = await setup()
    const sessions = b.provider.sessions
    const names = async () => (await b.bridge.tools(key, input.session, 'en')).map((tool) => tool.name)
    const rulesOf = (text: string) =>
      text.lastIndexOf('Change files with edit_file') > text.lastIndexOf('Only reading is granted') ? 'edit' : 'read'
    const effective = () => {
      const noted = sessions
        .flatMap((session) => session.turns)
        .filter((turn) => turn.text.includes('The grant for this project changed'))
        .at(-1)
      return rulesOf(noted?.text ?? sessions[0].ctx.instructions ?? '')
    }
    const finish = async () => {
      const done = c.store.auditLog().filter((row) => row.kind === 'turn.changes').length
      sessions.at(-1)?.turns.at(-1)?.onAccepted?.()
      sessions.at(-1)?.ctx.sink.turnEnded({ status: 'completed' })
      await until(() => c.store.auditLog().filter((row) => row.kind === 'turn.changes').length > done)
      await until(() => b.conversations.currentTurn(input.session) === null)
    }
    const submit = async (path: string) => {
      const stamp = (await a.tasks.inspect(choice)).stamp ?? ''
      await a.tasks.submit({ ...input, id: randomUUID(), stamp, text: path })
      const turn = sessions.at(-1)?.turns.at(-1)
      const tools = await names()
      const result = {
        sessions: sessions.length,
        edit: tools.includes('write_file') && tools.includes('edit_file'),
        notes: (turn?.text ?? '').split('The grant for this project changed').length - 1,
        rules: effective(),
        written: !(await write(path)).isError && existsSync(join(c.root, path)),
      }
      await finish()
      return result
    }
    await a.tasks.submit(input)
    await finish()
    expect(effective()).toBe('edit')
    await grant(c, a, ['read'])
    await b.rebuild()
    expect(await submit('restart-read.txt')).toEqual({
      sessions: 2,
      edit: false,
      notes: 1,
      rules: 'read',
      written: false,
    })
    expect(await submit('still-read.txt')).toEqual({
      sessions: 2,
      edit: false,
      notes: 0,
      rules: 'read',
      written: false,
    })
    await grant(c, a)
    await grant(c, b, ['read'])
    await b.rebuild()
    expect(await submit('agent-read.txt')).toEqual({
      sessions: 3,
      edit: false,
      notes: 0,
      rules: 'read',
      written: false,
    })
    await grant(c, b)
    await b.rebuild()
    expect(await submit('restart-edit.txt')).toEqual({
      sessions: 4,
      edit: true,
      notes: 1,
      rules: 'edit',
      written: true,
    })
    await b.rebuild()
    expect(await submit('renewed-edit.txt')).toEqual({
      sessions: 5,
      edit: true,
      notes: 0,
      rules: 'edit',
      written: true,
    })
    expect(new Set(sessions.map((session) => session.ctx.providerSessionId))).toEqual(new Set(['session-1']))
    expect(
      readdirSync(c.root)
        .filter((name) => name.endsWith('.txt'))
        .sort(),
    ).toEqual(['marker.txt', 'renewed-edit.txt', 'restart-edit.txt'])
  })
  it.each(['agent', 'operator', 'call', 'turn'])('排队中撤销或结束 %s 拒绝继续', async (reason) => {
    const { a, b, c, input, write } = await setup()
    await a.tasks.submit(input)
    c.busy('local')
    const pending = write()
    await until(
      () =>
        c.db.prepare('SELECT id FROM remote_project_tasks WHERE claimed=1').get() &&
        c.db.prepare('SELECT op_id FROM remote_ops').get(),
    )
    if (reason === 'call') b.tasks.agent.allow(peer(b, a).granteeId, false)
    else if (reason === 'turn') b.provider.sessions[0].ctx.sink.turnEnded({ status: 'completed' })
    else await c.grantor.revoke(peer(c, reason === 'agent' ? b : a).granteeId, { projectId: c.id })
    c.busy(null)
    expect((await pending).isError).toBe(true)
    expect(existsSync(join(c.root, 'note.txt'))).toBe(false)
  })
  it('确认关系和旧设备不授助手调用权，过不了自检不运行', async () => {
    const a = await machine('A')
    const b = await machine('B', a.id)
    await pair(a, b)
    const id = peer(b, a).granteeId
    expect(b.tasks.agent.grant(id)).toBeNull()
    const res = await b.app.request(
      `/remote/agents/${id}/codex`,
      { method: 'PUT', body: JSON.stringify({ allowed: true }) },
      { onHost: false },
    )
    expect(res.status).toBe(403)
    expect(b.tasks.agent.grant(id)).toBeNull()
    await grant(b, a)
    const choice = await choose(a, b, b)
    b.ready.mockResolvedValue('blocked')
    const view = await a.tasks.inspect(choice)
    expect(view.problem).toBe('blocked')
    await expect(
      a.tasks.submit({
        ...choice,
        id: randomUUID(),
        session: delegatedPrefix + randomUUID(),
        text: 'test',
        language: 'zh',
        stamp: view.stamp ?? '',
      }),
    ).rejects.toThrow('blocked')
    expect(b.provider.sessions).toHaveLength(0)
  })
  it('其他端和重新授予的调用权不能读取原会话，更换项目授权后旧会话不可续聊', async () => {
    const { a, b, c, input, choice } = await setup()
    await a.tasks.submit(input)
    b.provider.sessions[0].ctx.sink.turnEnded({ status: 'completed' })
    await until(() => c.store.auditLog().some((row) => row.kind === 'turn.changes'))
    const other = await choose(c, b, c)
    expect((await c.tasks.inspect({ ...other, session: input.session })).entries).toEqual([])
    await c.grantor.revoke(peer(c, a).granteeId, { projectId: c.id })
    await grant(c, a)
    const revoked = await a.tasks.inspect({ ...choice, session: input.session, task: input.id })
    expect(revoked.accepted).toBeUndefined()
    expect(revoked.entries.length).toBeGreaterThan(0)
    expect(revoked.stamp).toBeNull()
    b.tasks.agent.allow(peer(b, a).granteeId, false)
    await until(() => a.grantee.offers.get(choice.agent) === null)
    await expect(a.tasks.inspect(choice)).rejects.toMatchObject({ code: 'denied' })
    const fresh = await choose(a, b, c)
    expect(fresh.grant).not.toBe(choice.grant)
    expect((await a.tasks.inspect(fresh)).sessions).toEqual([])
    await expect(
      a.tasks.submit({ ...input, ...fresh, id: randomUUID(), stamp: (await a.tasks.inspect(fresh)).stamp ?? '' }),
    ).rejects.toMatchObject({ code: 'changed' })
  })
  it('本机助手在选择远程项目时核对隔离，调用授权同步缺失就拒绝', async () => {
    const { a, b, c, choice, input } = await setup()
    a.ready.mockResolvedValue('cannot isolate')
    expect(await a.tasks.localProblem(choice.project)).toBe('cannot isolate')
    expect(a.ready).toHaveBeenCalledWith('codex', choice.project)
    b.grantee.offers.delete(peer(b, c).grantorId)
    await expect(a.tasks.submit(input)).rejects.toMatchObject({ code: 'missing' })
    expect(b.provider.sessions).toHaveLength(0)
  })
  it('等待隔离检查期间收回助手调用权，即使当即重授也不执行旧任务', async () => {
    const { a, b, input } = await setup()
    const entered = deferred<void>()
    const gate = deferred<null>()
    b.ready.mockImplementationOnce(() => {
      entered.resolve()
      return gate.promise
    })
    const submit = a.tasks.submit(input)
    await entered.promise
    const operator = peer(b, a).granteeId
    b.tasks.agent.allow(operator, false)
    b.tasks.agent.allow(operator, true)
    gate.resolve(null)
    await expect(submit).rejects.toMatchObject({ code: 'denied' })
    expect(b.provider.sessions).toHaveLength(0)
  })
  it('等待工具清单期间收回发起端权限，发给模型前必须再核对', async () => {
    const { a, b, c, input, choice } = await setup()
    const entered = deferred<void>()
    const gate = deferred<void>()
    vi.spyOn(b.bridge, 'tools').mockImplementationOnce(async () => {
      entered.resolve()
      await gate.promise
      return []
    })
    const submit = a.tasks.submit(input)
    await entered.promise
    const preparing = await a.tasks.inspect({ ...choice, session: input.session, task: input.id })
    expect(preparing.accepted).toBeUndefined()
    await c.grantor.revoke(peer(c, a).granteeId, { projectId: c.id })
    gate.resolve()
    await expect(submit).rejects.toThrow()
    expect(b.provider.sessions.flatMap((session) => session.turns)).toEqual([])
  })
  it('不能用已配对的设备、第三端、未登记的任务或其他轮的回执发起调用', async () => {
    const { a, b, c, input } = await setup()
    for (const action of ['submit', 'inspect', 'local']) {
      const response = await a.app.request(
        `/remote/agents/${action}`,
        {
          method: 'POST',
          body: JSON.stringify(input),
        },
        { onHost: false },
      )
      expect(response.status).toBe(403)
    }
    const intent = {
      operatorKey: a.identity.publicKey,
      agentKey: b.identity.publicKey,
      projectKey: c.identity.publicKey,
      projectId: c.id,
      stamp: input.stamp,
      grant: input.grant,
      agentEpoch: peer(a, b).epoch,
      projectEpoch: peer(a, c).epoch,
      id: input.id,
      session: input.session,
      digest: digestOf([input.text, input.language]),
      assets: [],
    }
    const submit = { action: 'submit', intent, text: input.text, language: input.language }
    await expect(a.grantee.links.task(input.agent, submit)).rejects.toMatchObject({ code: 'unverified-task' })
    await expect(c.grantee.links.task(peer(c, b).grantorId, submit)).rejects.toMatchObject({ code: 'denied' })
    await expect(b.grantee.links.task(peer(b, c).grantorId, { action: 'register', intent })).rejects.toMatchObject({
      code: 'unverified-task',
    })
    expect(b.provider.sessions).toHaveLength(0)
    await a.tasks.submit(input)
    await expect(
      b.grantee.call(
        peer(b, c).grantorId,
        c.id,
        'ops.result',
        { turn: delegatedTurn(randomUUID()), opId: randomUUID() },
        input.session,
        undefined,
        input.id,
      ),
    ).rejects.toMatchObject({ code: 'unverified-task' })
    expect(b.provider.sessions).toHaveLength(1)
  })
  it('委托工具不能列出、调用或发货助手端素材，只登记本轮交卡的项目素材', async () => {
    const { a, b, c, input, key } = await setup()
    const id = 'ast_01H00000000000000000000001'
    await expect(a.tasks.submit({ ...input, text: `remote~other~${id}` })).rejects.toMatchObject({
      code: 'unverified-task',
    })
    const ref = `remote~${peer(a, c).grantorId}~${id}`
    const note = `ast_01H00000000000000000000002\n${ref}`
    const text = `Voice.wav\n${ref}\n\n${note}`
    await expect(a.tasks.submit({ ...input, text, media: [id] })).rejects.toMatchObject({ code: 'unverified-task' })
    await a.tasks.submit({ ...input, text, media: [ref] })
    expect(b.provider.sessions[0].turns[0].text).toBe(`Voice.wav\n${id}\n\n${note}`)
    expect(c.db.prepare("SELECT json_extract(task,'$.assets') AS assets FROM remote_project_tasks").get()?.assets).toBe(
      JSON.stringify([id]),
    )
    const access = vi.fn()
    b.bridge.assets = {
      local: { tools: access, call: access },
      shipper: { isLocal: access, ship: access },
    } as unknown as NonNullable<RemoteBridge['assets']>
    const tools = await b.bridge.tools(key, input.session, 'en')
    expect(tools.some((tool) => tool.name.startsWith('assets_'))).toBe(false)
    for (const name of ['assets_find_assets', 'assets_get_asset', 'assets_get_asset_file', 'editor_add_asset']) {
      const result = await b.bridge.call(key, input.session, name, { asset_id: id }, 'en')
      expect(result.isError).toBe(true)
    }
    expect(access).not.toHaveBeenCalled()
  })
  it.each([true, false])('等待项目核对时撤销助手授权，成功和失败均不返回历史 %s', async (ok) => {
    const { a, b, input, choice } = await setup()
    await a.tasks.submit(input)
    const entered = deferred<void>()
    const gate = deferred<void>()
    const request = a.grantee.links.task.bind(a.grantee.links)
    vi.spyOn(a.grantee.links, 'task').mockImplementation(async (peerId, body, timeout) => {
      const result = await request(peerId, body, timeout)
      if ((body as { action: string }).action === 'check') {
        entered.resolve()
        await gate.promise
        if (!ok) throw new RemoteError('missing', 'missing')
      }
      return result
    })
    const pending = a.tasks.inspect({ ...choice, session: input.session })
    await entered.promise
    b.tasks.agent.allow(peer(b, a).granteeId, false)
    await until(() => a.grantee.offers.get(choice.agent) === null)
    gate.resolve()
    await expect(pending).rejects.toMatchObject({ code: 'denied' })
  })
  it.each([
    ['separate', 'edit'],
    ['agent', 'check'],
    ['operator', 'render'],
    ['revoke', 'edit'],
  ] as const)('插件启动后原轮已结束或已撤权时不能执行 %s %s', async (mode, scope) => {
    const { a, b, c, input } = await setup(mode)
    for (const machine of [a, b]) if (machine !== c) await grant(c, machine, ['read', scope])
    const view = await a.tasks.inspect({ agent: input.agent, grant: input.grant, project: input.project })
    await a.tasks.submit({ ...input, stamp: view.stamp ?? '' })
    const started = deferred<void>()
    const gate = deferred<void>()
    const ending = deferred<void>()
    const settle = deferred<void>()
    const changes = c.writes.changes.bind(c.writes)
    vi.spyOn(c.writes, 'changes').mockImplementation(async (key) => {
      ending.resolve()
      await settle.promise
      return changes(key)
    })
    const acquire = vi.fn()
    const rpc = hostRpc({
      plugins: [{ manifest: { id: 'editor', mcp: 'mcp' } }],
      ensureStarted: async () => {
        started.resolve()
        await gate.promise
        return { state: 'running' }
      },
      acquire,
    } as unknown as Parameters<typeof hostRpc>[0])
    const tool = scope === 'edit' ? 'update' : scope === 'check' ? 'check_video' : 'render'
    c.options.plugins = pluginReader(rpc)
    vi.spyOn(c.options.plugins, 'tool').mockResolvedValue({
      scope,
      name: tool,
      title: null,
      description: '',
      inputSchema: {},
      readOnly: false,
    })
    const call = b.tasks.agent.call(input.session, c.id, 'plugin.call', { plugin: 'editor', tool }, true)
    await started.promise
    if (mode === 'revoke') {
      const send = b.grantee.links.task.bind(b.grantee.links)
      vi.spyOn(b.grantee.links, 'task').mockImplementation((id, request, timeout) =>
        (request as { action: string }).action === 'release' ? Promise.resolve(true) : send(id, request, timeout),
      )
      const operator = peer(b, a).granteeId
      b.tasks.agent.allow(operator, false)
      b.tasks.agent.allow(operator, true)
      gate.resolve()
      await expect(call).rejects.toMatchObject({ code: 'unverified-task' })
      expect(acquire).not.toHaveBeenCalled()
      return
    }
    b.provider.sessions[0].ctx.sink.turnEnded({ status: 'completed' })
    await ending.promise
    gate.resolve()
    await expect(call).rejects.toMatchObject({ code: 'unverified-task' })
    expect(acquire).not.toHaveBeenCalled()
    settle.resolve()
    await until(() => c.store.auditLog().some((row) => row.kind === 'turn.changes' && row.ok))
  })
  it('插件已执行但助手调用权失效时不交付结果', async () => {
    const { a, b, c, input } = await setup()
    await a.tasks.submit(input)
    const entered = deferred<void>()
    const result = deferred<string>()
    c.options.plugins = pluginReader(async (_project, _plugin, method) => {
      if (method === 'tools/list') return { tools: [{ name: 'read', annotations: { readOnlyHint: true } }] }
      entered.resolve()
      return result.promise
    })
    const call = b.tasks.agent.call(input.session, c.id, 'plugin.call', { plugin: 'editor', tool: 'read' }, false)
    await entered.promise
    b.tasks.agent.allow(peer(b, a).granteeId, false)
    result.resolve('late')
    await expect(call).rejects.toThrow()
  })
  it.each([true, false])('助手重连须先由项目端重查原任务，发起端授权是否换代 %s', async (regrant) => {
    const { a, b, c, input, key, write } = await setup()
    await a.tasks.submit(input)
    const host = peer(b, c)
    const entered = deferred<void>()
    const gate = deferred<void>()
    const confirmed = deferred<unknown>()
    const send = b.grantee.links.task.bind(b.grantee.links)
    vi.spyOn(b.grantee.links, 'task').mockImplementation(async (id, body, timeout) => {
      if ((body as { action: string }).action === 'reconfirm') {
        entered.resolve()
        await gate.promise
        const result = send(id, body, timeout)
        result.then(confirmed.resolve, confirmed.resolve)
        return result
      }
      return send(id, body, timeout)
    })
    b.grantee.links.socket(host.grantorId)?.terminate()
    await until(() => !c.grantee.online(peer(c, b).grantorId))
    if (regrant) {
      await c.grantor.revoke(peer(c, a).granteeId, { projectId: c.id })
      await grant(c, a)
    }
    await entered.promise
    expect(b.tasks.agent.valid(input.id, false)).toBe(false)
    expect(b.bridge.project(key)).toBeNull()
    gate.resolve()
    if (regrant) {
      await until(() => b.conversations.currentTurn(input.session) === null)
      expect(b.tasks.agent.valid(input.id, false)).toBe(false)
      expect(b.bridge.project(key)).toBeNull()
    } else {
      expect(await confirmed.promise).toBe(true)
      expect(b.conversations.currentTurn(input.session)).toBe(delegatedTurn(input.id))
      await until(() => b.tasks.agent.valid(input.id, false), 1000)
      expect((await write()).isError).toBeFalsy()
    }
  })
  it.each(['separate', 'agent', 'disconnected', 'assistant-revoked', 'operator'])(
    '项目撤权、重授和重建委托服务后只返回已交付的历史 %s',
    async (mode) => {
      const { a, b, c, input, choice } = await setup(mode)
      await a.tasks.submit(input)
      const agent = b.provider.sessions[0]
      const finish = deferred<void>()
      vi.spyOn(agent, 'stop').mockImplementation(() => finish.promise)
      const view = () => a.tasks.inspect({ ...choice, session: input.session })
      agent.ctx.sink.item('reply', { type: 'assistant', text: 'visible', streaming: false })
      const first = await view()
      expect(first.entries.at(-1)?.text).toBe('visible')
      const image = b.media.save({ data: 'AQID', mimeType: 'image/png', caption: null })
      if (!image) throw Error()
      agent.ctx.sink.item('unsent', { type: 'assistant', text: 'not yet seen', streaming: false })
      if (mode === 'disconnected') {
        b.grantee.links.socket(peer(b, c).grantorId)?.terminate()
        await until(() => !b.grantee.online(peer(b, c).grantorId))
      }
      const revoked = mode === 'assistant-revoked' || mode === 'operator' ? b : a
      await c.grantor.revoke(peer(c, revoked).granteeId, { projectId: c.id })
      if (mode !== 'disconnected') await until(() => vi.mocked(agent.stop).mock.calls.length > 0)
      agent.ctx.sink.item('reply', { type: 'assistant', text: 'late', streaming: false })
      agent.ctx.sink.item('frame', {
        type: 'tool',
        name: 'check',
        input: '',
        output: 'late',
        status: 'completed',
        images: [image],
      })
      b.conversations.store.rename(input.session, 'late title', 'agent')
      b.conversations.store.touch(input.session, Date.now() + 5000)
      b.conversations.store.append(input.session, {
        kind: 'turn',
        itemId: 'changes',
        turnId: delegatedTurn(input.id),
        data: { type: 'changes', files: [], ownerEdits: [] },
      })
      const read = vi.spyOn(b.media, 'read')
      const frozen = await view()
      expect(read).not.toHaveBeenCalled()
      expect(frozen.stamp).toBeNull()
      expect(frozen.entries).toEqual(first.entries)
      expect(frozen.sessions).toEqual(first.sessions.map((s) => ({ ...s, state: 'idle' })))
      finish.resolve()
      await grant(c, revoked)
      if (mode === 'disconnected') await until(() => b.grantee.offers.has(peer(b, c).grantorId))
      b.restart()
      const after = await view()
      expect(after.stamp).toBeNull()
      expect(after.entries).toEqual(first.entries)
      expect(read).not.toHaveBeenCalled()
      expect(after.sessions).toEqual(frozen.sessions)
      b.db.exec('DELETE FROM remote_agent_history')
      expect((await view()).entries).toEqual([])
    },
  )
  it('仅确认列表时不扩大正文和预览，授权期内确认过的预览仍可查看', async () => {
    const { a, b, c, input, choice } = await setup()
    await a.tasks.submit(input)
    const agent = b.provider.sessions[0]
    const image = b.media.save({ data: 'AQID', mimeType: 'image/png', caption: null })
    if (!image) throw Error()
    const view = () => a.tasks.inspect({ ...choice, session: input.session })
    agent.ctx.sink.item('frame', {
      type: 'tool',
      name: 'check',
      input: '',
      output: 'shown',
      status: 'completed',
      images: [image],
    })
    const visible = await view()
    expect(visible.entries.at(-1)?.image).toBe('data:image/png;base64,AQID')
    agent.ctx.sink.item('new', { type: 'assistant', text: 'not delivered', streaming: false })
    b.conversations.store.rename(input.session, 'known title', 'agent')
    const list = await a.tasks.inspect(choice)
    expect(list.entries).toEqual([])
    expect(list.sessions[0].title).toBe('known title')
    await c.grantor.revoke(peer(c, a).granteeId, { projectId: c.id })
    const after = await view()
    expect(after.entries).toEqual(visible.entries)
    expect(after.sessions[0].title).toBe('known title')
  })
  it('操作端暂离后仍有原授权才能补齐本轮回复', async () => {
    const { a, b, c, input, choice } = await setup()
    await a.tasks.submit(input)
    const old = a.grantee.links.socket(choice.agent)
    if (!old) throw Error('missing')
    expect(a.grantee.offers.get(choice.agent)).toBe(choice.grant)
    old.terminate()
    await until(() => !a.grantee.online(choice.agent))
    b.provider.sessions[0].ctx.sink.item('reply', { type: 'assistant', text: 'while away', streaming: false })
    await expect(a.tasks.inspect({ ...choice, session: input.session })).rejects.toMatchObject({ code: 'missing' })
    await until(
      () =>
        a.grantee.online(choice.agent) &&
        a.grantee.links.socket(choice.agent) !== old &&
        a.grantee.offers.get(choice.agent) === choice.grant,
    )
    const check = (task: string) => a.tasks.inspect({ ...choice, session: input.session, task })
    const history = await check(input.id)
    expect(history.accepted).toBe(input.id)
    expect(history.entries.at(-1)?.text).toBe('while away')
    const next = randomUUID()
    expect((await check(next)).accepted).toBeUndefined()
    b.provider.sessions[0].ctx.sink.turnEnded({ status: 'completed' })
    await until(() => c.store.auditLog().some((row) => row.kind === 'turn.changes' && row.ok))
    await until(() => !b.tasks.agent.view(input.session, c.id))
    expect((await check(input.id)).sessions[0].outcome).toBe('completed')
    const support = vi.spyOn(b.grantee, 'supportsAgentOutcomes').mockReturnValue(false)
    expect((await check(input.id)).sessions[0]).not.toHaveProperty('outcome')
    support.mockRestore()
    expect(await a.tasks.submit({ ...input, id: next })).toEqual({ session: input.session, id: next })
    const running = await check(next)
    expect(running.accepted).toBe(next)
    expect(running.sessions[0].outcome).toBeUndefined()
    expect((await check(input.id)).accepted).toBe(input.id)
    expect(b.provider.sessions[0].turns).toHaveLength(2)
  })
  it('委托提问只停本轮，重开和长时间离线后只有原会话能回答一次', async ({ onTestFinished }) => {
    const { a, b, c, input, choice, key, write } = await setup('separate', 1_800_000)
    const { session, id } = input
    const inspect = (task?: string) => a.tasks.inspect({ ...choice, session, task })
    const ask = (question: string) => b.bridge.call(key, session, 'ask_operator', { question }, 'en')
    const reply = 'ast_01ARZ3NDEKTSV4RRFFQ69G5FAV'
    input.text = reply
    const answer = () => ({ ...input, questions: true as const, id: randomUUID(), answerTo: id, text: reply })
    const other = { ...input, session: delegatedPrefix + randomUUID(), id: randomUUID() }
    await a.tasks.submit({ ...input, questions: true })
    await a.tasks.submit(other)
    expect((await b.bridge.tools(key, session, 'en')).map((tool) => tool.name)).toContain('ask_operator')
    a.grantor.close()
    await until(() => !b.grantee.online(peer(b, a).grantorId))
    expect((await ask('  ')).isError).toBe(true)
    expect((await ask('Caption color?')).isError).toBeFalsy()
    expect((await ask('Again?')).isError).toBe(true)
    transaction(b.db, () => {
      for (let i = 0; i < 201; i++)
        b.conversations.store.append(session, {
          kind: 'item',
          itemId: `extra-${i}`,
          turnId: delegatedTurn(id),
          data: { type: 'notice', tone: 'info', text: '…' },
        })
    })
    expect((await write()).isError).toBe(true)
    expect(existsSync(join(c.root, 'note.txt'))).toBe(false)
    const audio = b.provider.sessions[1].ctx.sink
    audio.item('result', { type: 'assistant', text: 'Ready?', streaming: false })
    audio.turnEnded({ status: 'completed' })
    b.provider.sessions[0].ctx.sink.turnEnded({ status: 'completed' })
    await until(() => c.store.auditLog().filter((row) => row.kind === 'turn.changes' && row.ok).length === 2)
    const now = Date.now
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now() + 901_000)
    onTestFinished(() => clock.mockRestore())
    await b.rebuild()
    b.conversations.recover()
    a.grantor.start()
    await published(
      () =>
        a.grantee.offers.get(choice.agent) === choice.grant && a.grantee.projects().some((p) => p.status === 'online'),
    )
    const list = await a.tasks.inspect(choice)
    expect(list.sessions.find((s) => s.id === other.session)).toMatchObject({ state: 'idle', outcome: 'completed' })
    expect(list.sessions.find((s) => s.id === session)).toMatchObject({ state: 'waiting' })
    expect(list.sessions.some((s) => s.question)).toBe(false)
    await expect(a.tasks.submit(answer())).rejects.toThrow()
    const pending = await inspect(id)
    expect(pending.entries.length).toBeLessThanOrEqual(200)
    const waiting = pending.sessions.find((s) => s.id === session)
    expect(waiting).toMatchObject({ state: 'waiting', question: { task: id, ready: true } })
    expect(waiting?.outcome).toBeUndefined()
    expect(pending.entries.find((e) => e.seq === waiting?.question?.seq)?.text).toBe('Caption color?')
    await expect(a.tasks.submit({ ...input, id: randomUUID() })).rejects.toThrow()
    await expect(a.tasks.submit({ ...answer(), answerTo: randomUUID() })).rejects.toThrow()
    const oldOperator = vi.spyOn(b.grantee, 'supportsAgentQuestions').mockReturnValue(false)
    const legacy = await inspect()
    expect(legacy.problem).toBeTruthy()
    expect(legacy.sessions.find((s) => s.id === session)?.question).toBeUndefined()
    await expect(a.tasks.submit(answer())).rejects.toThrow()
    oldOperator.mockRestore()
    expect((await inspect()).sessions.find((s) => s.id === session)?.question?.task).toBe(id)
    const attempts = [answer(), answer()]
    const results = await Promise.allSettled(attempts.map((item) => a.tasks.submit(item)))
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    const accepted = attempts[results.findIndex((r) => r.status === 'fulfilled')]
    expect((await inspect(accepted.id)).accepted).toBe(accepted.id)
    expect((await write()).isError).toBeFalsy()
    b.provider.sessions.at(-1)?.ctx.sink.turnEnded({ status: 'completed' })
    await until(() => c.store.auditLog().filter((row) => row.kind === 'turn.changes' && row.ok).length === 3)
    await expect(a.tasks.submit(answer())).rejects.toThrow()
    const ended = await inspect(accepted.id)
    expect(ended.sessions.find((s) => s.id === session)?.question).toBeUndefined()
    expect(ended.entries.filter((e) => e.kind === 'user').map((e) => e.text)).toEqual([reply])
    expect(
      b.conversations.store.threadItems(session).flatMap(({ item }) => (item.type === 'user' ? [item.text] : [])),
    ).toEqual([input.text, reply])
    const prompt = b.provider.sessions.at(-1)?.turns.at(-1)?.text
    expect(prompt).toContain(JSON.stringify({ question: 'Caption color?', answer: reply }))
    expect(prompt).toContain('approves no operations')
    expect(b.provider.sessions.flatMap((s) => s.turns)).toHaveLength(3)
    const claims = c.db.prepare(
      "SELECT json_array_length(task,'$.assets') AS n FROM remote_project_tasks WHERE claimed=1",
    )
    expect(claims.all().map((row) => row.n)).toEqual([0, 0, 0])
  })

  it('旧端没有委托提问，撤权后不能再答或补发原问题', async () => {
    const { a, b, c, choice, key, input } = await setup()
    const { session } = input
    const support = vi.spyOn(a.grantee, 'supportsAgentQuestions').mockReturnValue(false)
    const ask = () => b.bridge.call(key, session, 'ask_operator', { question: 'Not delivered' }, 'en')
    await a.tasks.submit({ ...input, questions: true })
    expect((await b.bridge.tools(key, session, 'en')).map((t) => t.name)).not.toContain('ask_operator')
    expect((await ask()).isError).toBe(true)
    b.provider.sessions[0].ctx.sink.turnEnded({ status: 'completed' })
    await until(() => c.store.auditLog().some((row) => row.kind === 'turn.changes' && row.ok))
    support.mockRestore()
    const id = randomUUID()
    await a.tasks.submit({ ...input, id, questions: true })
    expect((await ask()).isError).toBeFalsy()
    b.provider.sessions.at(-1)?.ctx.sink.turnEnded({ status: 'completed' })
    await until(() => c.store.auditLog().filter((row) => row.kind === 'turn.changes' && row.ok).length === 2)
    await c.grantor.revoke(peer(c, a).granteeId, { projectId: c.id })
    const revoked = await a.tasks.inspect({ ...choice, session })
    expect(revoked.stamp).toBeNull()
    expect(revoked.sessions[0]?.question).toBeUndefined()
    expect(JSON.stringify(revoked)).not.toContain('Not delivered')
    await expect(a.tasks.submit({ ...input, id: randomUUID(), answerTo: id, questions: true })).rejects.toThrow()
  })

  it('收尾后授权到期等计时器不再碰已关的库', async () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
      shouldAdvanceTime: true,
    })
    try {
      const { a, c } = await setup()
      await grant(c, a, ['read', 'render'])
      await closeAll()
      expect(() => vi.advanceTimersByTime(120_000)).not.toThrow()
    } finally {
      vi.useRealTimers()
    }
  })
})
