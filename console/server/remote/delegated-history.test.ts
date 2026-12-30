import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_MODEL_TRAITS, remoteProjectId } from '../../shared/api.ts'
import { openDatabase } from '../db.ts'
import type { Projects } from '../projects.ts'
import { ThreadStore } from '../threads/store.ts'
import { AgentHistory } from './agent-history.ts'
import type { AgentRuntime } from './agent-tasks.ts'
import type { RemoteBridge } from './bridge.ts'
import { Delegation } from './delegation.ts'
import { RemoteError } from './files.ts'
import { nonce, relationshipFor } from './peer-handshake.ts'
import { ProjectTasks } from './project-tasks.ts'
import type { RemoteService } from './service.ts'
import { type Relationship, RemoteStore } from './store.ts'
import { delegatedPrefix, delegatedTurn, type TaskRequest } from './task-protocol.ts'

const projectId = 'demo'
const close: (() => void)[] = []
afterEach(() => {
  for (const done of close.splice(0)) done()
  vi.restoreAllMocks()
})

function memory(label: string) {
  const db = openDatabase(':memory:')
  close.push(() => db.close())
  const store = new RemoteStore(db)
  const threads = new ThreadStore(db)
  const key = label.repeat(44)
  const read = vi.fn(() => ({ bytes: Buffer.from([1, 2, 3]), mimeType: 'image/png' }))
  const runtime = {
    media: { read },
    enabled: () => true,
    threads: { ready: async () => null },
    model: async () => 'fixture',
    conversations: {
      store: threads,
      stop: async () => {},
      stopDelegated: async () => {},
      state: () => 'idle',
      open: ({ id, projectId, delegated }: { id: string; projectId: string; delegated: { turn: string } }) => {
        threads.create({
          id,
          projectId,
          provider: 'codex',
          model: 'fixture',
          permissionMode: 'supervised',
          traits: DEFAULT_MODEL_TRAITS,
          title: 'Known',
          providerSessionId: null,
        })
        threads.append(id, {
          kind: 'item',
          itemId: `user:${delegated.turn}`,
          turnId: delegated.turn,
          data: { type: 'user', text: 'Known' },
        })
      },
    },
  } as unknown as AgentRuntime
  const links = new Map<string, AbortController>()
  const offers = new Map<string, string | null>()
  const task = vi.fn<(id: string, request: TaskRequest) => Promise<unknown>>()
  const local = {
    task,
    tasks: null as null | ((peer: Relationship, request: TaskRequest, signal: AbortSignal) => Promise<unknown>),
    link: (id: string) => {
      const gone = links.get(id)
      return gone && !gone.signal.aborted ? { gone, peer: store.relationship(id) } : undefined
    },
  }
  const projects = vi.fn<() => unknown[]>(() => [])
  const service = {
    name: () => label,
    identity: { publicKey: key },
    store,
    grantor: { refreshAgent: () => {}, bindTasks: () => {}, limited: () => null },
    grantee: {
      supportsAgentOutcomes: () => true,
      supportsAgentQuestions: () => true,
      pluginIssues: () => [],
      bindTasks: () => {},
      offers,
      links: local,
      projects,
      online: (id: string) => !!local.link(store.relationship(id)?.granteeId ?? ''),
    },
  } as unknown as RemoteService
  const build = () =>
    new Delegation(
      db,
      service,
      { resolve: () => ({ id: projectId, dir: 'synthetic', name: 'Demo' }) } as unknown as Projects,
      {} as RemoteBridge,
      runtime,
    )
  const tasks = build()
  return { key, db, store, threads, read, links, offers, local, task, projects, build, tasks }
}
type Node = ReturnType<typeof memory>
function peer(from: Node, to: Node) {
  const relation = relationshipFor(from.store, to.key)
  if (!relation) throw Error()
  return relation
}
function pair(a: Node, b: Node) {
  const epoch = nonce()
  for (const [from, to] of [
    [a, b],
    [b, a],
  ]) {
    const row = from.store.saveRelationship({ publicKey: to.key, name: 'fixture', address: null, epoch })
    from.store.confirmRelationship(row.id)
    from.links.set(row.id, new AbortController())
    from.offers.set(peer(from, to).grantorId, null)
  }
}

function returned<T>(spy: { mock: { results: { type: string; value: T }[] } }) {
  return spy.mock.results.filter((item) => item.type === 'return').map((item) => item.value)
}

async function setup(mode = 'separate') {
  const prepare = vi.spyOn(AgentHistory.prototype, 'prepare')
  const decide = vi.spyOn(ProjectTasks.prototype, 'decideHistory')
  let now = 1_000_000
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  const a = memory('a')
  const b = memory('b')
  const c = mode === 'agent' ? b : mode === 'operator' ? a : memory('c')
  pair(a, b)
  if (c !== a && c !== b) {
    pair(a, c)
    pair(b, c)
  }
  const grant = (who: Node) =>
    c.store.setGrant(peer(c, who).granteeId, { projectIds: [projectId], scopes: ['read'], expiresAt: now + 60_000 })
  const revoke = (who: Node) => c.store.revokeGrant(peer(c, who).granteeId, now, projectId)
  const handlers = new Map<string, () => void | Promise<void>>()
  for (const from of new Set([a, b, c])) {
    if (from !== c) {
      grant(from)
      from.projects.mockImplementation(() => {
        const current = c.store.grant(peer(c, from).granteeId, projectId)
        if (!current) return []
        return [
          {
            ...current,
            peerId: peer(from, c).grantorId,
            status: current.revokedAt !== null ? 'revoked' : current.expiresAt <= now ? 'expired' : 'online',
          },
        ]
      })
    }
    from.task.mockImplementation(async (id, request) => {
      const to = [a, b, c].find((n) => n.key === from.store.relationship(id)?.publicKey)
      if (!to?.local.tasks) throw Error()
      const relation = peer(to, from)
      const signal = to.links.get(relation.granteeId)?.signal
      if (!signal) throw Error()
      const hook = async (name: string) => {
        const f = handlers.get(name)
        handlers.delete(name)
        await f?.()
      }
      await hook(`before-${request.action}`)
      const result = await to.local.tasks(relation, request, signal)
      await hook(request.action)
      return result
    })
  }
  const operator = peer(b, a).granteeId
  b.tasks.agent.allow(operator, true)
  const agent = peer(a, b).grantorId
  const offer = b.tasks.agent.grant(operator)
  if (!offer) throw Error()
  a.offers.set(agent, offer)
  const session = delegatedPrefix + randomUUID()
  const id = randomUUID()
  const turnId = delegatedTurn(id)
  const selection = {
    agent,
    grant: offer,
    project: c === a ? projectId : remoteProjectId(peer(a, c).grantorId, projectId),
  }
  const view = () => a.tasks.inspect({ ...selection, session })
  const list = () => a.tasks.inspect(selection)
  const stamp = (await list()).stamp
  if (!stamp) throw Error()
  await a.tasks.submit({ ...selection, session, stamp, id, text: 'Known', language: 'en' })
  const message = (text: string) =>
    b.threads.append(session, {
      kind: 'item',
      itemId: 'reply',
      turnId,
      data: { type: 'assistant', text, streaming: false },
    })
  const update = () => {
    b.threads.rename(session, 'New title', 'agent')
    message('New version')
    b.threads.append(session, {
      kind: 'item',
      itemId: 'preview',
      turnId,
      data: {
        type: 'tool',
        name: 'frame',
        status: 'completed',
        input: '',
        output: 'New image',
        images: [{ hash: 'a'.repeat(64), mimeType: 'image/png', caption: null }],
      },
    })
  }
  message('Known reply')
  const history = () =>
    b.db.prepare('SELECT title,updated_at,entries FROM remote_agent_history WHERE session=?').get(session)
  const known = await view()
  expect(known.entries.at(-1)?.text).toBe('Known reply')
  const saved = history()
  a.task.mockClear()
  prepare.mockClear()
  return {
    preparations: () => returned(prepare),
    decisions: () => returned(decide),
    replay: async () => {
      const args = a.task.mock.calls.findLast(([, request]) => request.action === 'received')
      if (!args) throw Error()
      await expect(a.task(...args)).rejects.toMatchObject({ code: expect.stringMatching(/^(unverified-task|denied)$/) })
    },
    a,
    b,
    c,
    operator,
    id,
    session,
    selection,
    view,
    list,
    handlers,
    update,
    history,
    saved,
    known,
    grant,
    revoke,
    expire: () => {
      now += 61_000
    },
  }
}

describe('委托历史回执，内存库和合成授权状态', () => {
  it('长会话按最新版本取有界窗口，列表只给本轮终态，撤权只读签收过的版本', async () => {
    const { b, a, session, id, update, list, view, revoke } = await setup()
    const turnId = delegatedTurn(id)
    for (let i = 0; i < 210; i++)
      b.threads.append(session, {
        kind: 'item',
        itemId: `frame-${i}`,
        turnId,
        data: { type: 'tool', name: 'frame', status: 'completed', input: '', output: String(i) },
      })
    update()
    b.threads.append(session, {
      kind: 'turn',
      itemId: turnId,
      turnId,
      data: { type: 'interrupted', reason: 'cancelled' },
    })
    const summary = await list()
    expect(summary.entries).toEqual([])
    expect(summary.sessions[0].outcome).toBe('stopped')
    const current = await view()
    expect(current.entries).toHaveLength(200)
    expect(current.entries.slice(-3).map((entry) => entry.text)).toEqual([
      'New version',
      'frame\nNew image',
      'cancelled',
    ])
    b.threads.append(session, { kind: 'turn', itemId: turnId, turnId, data: { type: 'failed', error: 'hidden' } })
    revoke(a)
    const restricted = await view()
    expect(restricted.sessions[0].outcome).toBeUndefined()
    expect(restricted.entries).toEqual(current.entries)
  })

  it('旧端拒绝按任务核对时只读原会话历史，不能确认接收或绕过撤权', async () => {
    const { a, id, session, selection, known, update, revoke } = await setup()
    const check = () => a.tasks.inspect({ ...selection, session, task: id })
    a.task.mockRejectedValueOnce(new RemoteError('unverified-task', 'old'))
    const history = await check()
    expect(history.entries).toEqual(known.entries)
    expect(history.receiptUnavailable).toBe(true)
    expect(history.accepted).toBeUndefined()
    expect(a.task.mock.calls[0][1]).toMatchObject({ action: 'inspect', session, task: id })
    expect(a.task.mock.calls[1][1]).not.toHaveProperty('task')
    update()
    revoke(a)
    a.task.mockRejectedValueOnce(new RemoteError('unverified-task', 'old'))
    const restricted = await check()
    expect(restricted.entries).toEqual(known.entries)
    expect(restricted.stamp).toBeNull()
    expect(restricted.accepted).toBeUndefined()
    a.task.mockRejectedValueOnce(new RemoteError('denied', 'denied'))
    await expect(check()).rejects.toMatchObject({ code: 'denied' })
  })

  it.each(['operator-revoked', 'agent-revoked', 'regranted', 'expired', 'list', 'agent', 'operator'])(
    '可见性核对等待后只读原边界 %s',
    async (mode) => {
      const { a, b, c, handlers, update, view, list, history, saved, known, grant, revoke, expire } = await setup(mode)
      update()
      handlers.set(mode === 'agent' ? 'inspect' : 'visible', () => {
        if (mode === 'expired') return expire()
        revoke(mode === 'agent-revoked' || c === a ? b : a)
        if (mode === 'regranted') grant(a)
      })
      const result = await (mode === 'list' ? list() : view())
      expect.soft(result.sessions).toEqual(known.sessions)
      expect.soft(result.entries).toEqual(mode === 'list' ? [] : known.entries)
      expect.soft(result.stamp).toBeNull()
      expect.soft(history()).toEqual(saved)
      expect.soft(a.task.mock.calls.some(([, req]) => req.action === 'received')).toBe(false)
      b.build()
      expect((await view()).entries).toEqual(known.entries)
    },
  )
  it('核对后助手调用权已失效，不读取预览', async () => {
    const { b, handlers, operator, view, update, history, saved } = await setup()
    update()
    handlers.set('visible', () => b.tasks.agent.allow(operator, false))
    await expect(view()).rejects.toMatchObject({ code: 'denied' })
    expect(b.read).not.toHaveBeenCalled()
    expect(history()).toEqual(saved)
  })
  it.each(['initiator', 'assistant', 'regrant', 'expire'])('处理回执时重新核对双方项目权限 %s', async (mode) => {
    const { a, b, handlers, view, update, history, saved, known, grant, revoke, expire } = await setup()
    update()
    handlers.set('before-received', () => {
      if (mode === 'expire') return expire()
      revoke(mode === 'assistant' ? b : a)
      if (mode === 'regrant') grant(a)
    })
    const result = await view()
    expect.soft(history()).toEqual(saved)
    expect.soft(result.sessions).toEqual(known.sessions)
    expect(result.entries).toEqual(known.entries)
  })
  it('同一时间戳的旧回执不能回退标题、正文或预览', async () => {
    const { a, b, handlers, view, update, history, revoke } = await setup()
    let newer: Awaited<ReturnType<typeof view>> | undefined
    handlers.set('before-received', async () => {
      update()
      newer = await view()
    })
    const last = await view()
    expect(last.entries).toEqual(newer?.entries)
    expect(last.sessions).toEqual(newer?.sessions)
    expect(newer?.entries.at(-1)?.image).toBeTruthy()
    expect(history()?.title).toBe('New title')
    revoke(a)
    b.build()
    expect((await view()).entries).toEqual(newer?.entries)
  })

  it('仅查看列表可以确认新标题，不能确认正文和预览', async () => {
    const { a, b, list, view, update, history, saved, revoke } = await setup()
    update()
    const current = await list()
    expect(current.sessions[0].title).toBe('New title')
    expect(current.entries).toEqual([])
    expect(history()?.entries).toBe(saved?.entries)
    expect(b.read).not.toHaveBeenCalled()
    revoke(a)
    const restored = await view()
    expect(restored.sessions).toEqual(current.sessions)
    expect(restored.entries.map((entry) => entry.text)).toEqual(['Known', 'Known reply'])
    expect(b.read).not.toHaveBeenCalled()
  })

  it('同时间戳的更新列表先确认，不挤掉较早查看的正文回执', async () => {
    const { a, b, session, list, view, handlers, update, revoke } = await setup()
    update()
    handlers.set('before-received', async () => {
      b.threads.rename(session, 'Latest title', 'agent')
      await list()
    })
    const current = await view()
    expect(current.sessions[0].title).toBe('Latest title')
    expect(current.entries.at(-1)?.image).toBeTruthy()
    revoke(a)
    b.build()
    const restored = await view()
    expect(restored.entries).toEqual(current.entries)
    expect(restored.sessions).toEqual(current.sessions)
  })

  it('原授权有效时可补齐暂离期间的内容，旧回执丢失不合并也不自动补发', async () => {
    const { a, b, c, handlers, view, update, history, saved, known } = await setup()
    update()
    handlers.set('before-received', () => {
      throw new RemoteError('timeout', 'timeout')
    })
    expect((await view()).entries).toEqual(known.entries)
    expect(history()).toEqual(saved)
    expect(a.task.mock.calls.filter(([, req]) => req.action === 'received')).toHaveLength(1)
    const host = peer(b, c)
    b.offers.delete(host.grantorId)
    const offline = await view()
    expect(offline.entries).toEqual(known.entries)
    expect(offline.stamp).toBeNull()
    b.offers.set(host.grantorId, null)
    const current = await view()
    expect(current.stamp).toBeTruthy()
    expect(current.entries.at(-1)?.image).toBeTruthy()
    expect(current.entries[1].text).toBe('New version')
    expect((await view()).entries).toEqual(current.entries)
  })

  it.each(['before-received', 'check', 'visible'])('丢失原连接后只读已确认内容 %s', async (phase) => {
    const { a, b, c, handlers, view, update, history, saved, known } = await setup()
    update()
    handlers.set(phase, () => {
      const from = phase === 'check' ? a : b
      const relation = peer(from, c)
      from.links.get(relation.granteeId)?.abort()
      from.links.set(relation.granteeId, new AbortController())
    })
    const current = await view()
    expect(current.entries).toEqual(known.entries)
    expect(current.stamp).toBeNull()
    expect(history()).toEqual(saved)
    expect((await view()).entries.at(-1)?.image).toBeTruthy()
  })

  it('项目核对结果返回时已收到重授清单，不确认未交付内容', async () => {
    const { a, handlers, view, update, history, saved, known, grant, revoke } = await setup()
    update()
    handlers.set('check', () => {
      revoke(a)
      grant(a)
    })
    expect((await view()).entries).toEqual(known.entries)
    expect(history()).toEqual(saved)
    expect(a.task.mock.calls.some(([, req]) => req.action === 'received')).toBe(false)
  })

  it('操作端在回执答复后再次核对当前权限', async () => {
    const { a, handlers, view, update, known, revoke } = await setup()
    update()
    handlers.set('received', () => {
      revoke(a)
    })
    const current = await view()
    expect(current.entries).toEqual(known.entries)
    expect(current.sessions).toEqual(known.sessions)
    expect(current.stamp).toBeNull()
  })

  it.each(['before', 'waiting'])('处理回执时调用权被撤销，操作端不能使用尚未更新的助手清单 %s', async (phase) => {
    const { b, operator, handlers, view, update, history, saved } = await setup()
    update()
    const deny = () => b.tasks.agent.allow(operator, false)
    handlers.set('before-received', () => {
      if (phase === 'before') deny()
      else handlers.set('visible', deny)
    })
    await expect(view()).rejects.toMatchObject({ code: 'denied' })
    expect(history()).toEqual(saved)
  })

  it('重建委托对象后不认旧回执，仍可在原授权下重新查看', async () => {
    const { b, handlers, view, update, history, saved, known } = await setup()
    update()
    handlers.set('before-received', () => {
      b.build()
    })
    const prior = await view()
    expect(prior.entries).toEqual(known.entries)
    expect(prior.sessions).toEqual(known.sessions)
    expect(history()).toEqual(saved)
    expect((await view()).entries.at(-1)?.image).toBeTruthy()
  })

  it.each(['agent', 'operator', 'separate'])('原授权仍有效时更新正文和预览，撤权后保留已确认版本 %s', async (mode) => {
    const { a, b, c, view, update, revoke, history } = await setup(mode)
    update()
    const current = await view()
    expect(current.stamp).toBeTruthy()
    expect(current.entries.at(-1)?.image).toBeTruthy()
    expect(current.entries[1].text).toBe('New version')
    const saved = history()
    revoke(c === a ? b : a)
    b.build()
    const frozen = await view()
    expect(frozen.entries).toEqual(current.entries)
    expect(frozen.sessions).toEqual(current.sessions)
    expect(history()).toEqual(saved)
  })

  it.each(['initiator', 'assistant'])('有效期内续期仍可查看，回执核对等待中单方到期则丢弃增量 %s', async (mode) => {
    const { a, b, c, handlers, view, update, history, saved, known, expire } = await setup()
    const renewed = mode === 'initiator' ? b : a
    c.store.setGrant(peer(c, renewed).granteeId, {
      projectIds: [projectId],
      scopes: ['read'],
      expiresAt: Date.now() + 120_000,
    })
    expect((await view()).stamp).toBeTruthy()
    update()
    handlers.set('before-received', () => {
      handlers.set('visible', expire)
    })
    const current = await view()
    expect(current.stamp).toBeNull()
    expect(current.entries).toEqual(known.entries)
    expect(history()).toEqual(saved)
  })

  it('失去原项目关系时不能读取待确认预览，也不能写回执', async () => {
    const { b, c, handlers, view, update, history, saved } = await setup()
    update()
    handlers.set('visible', () => {
      b.store.removeRelationship(peer(b, c), false)
      const row = b.store.saveRelationship({ name: 'new', publicKey: c.key, epoch: nonce(), address: null })
      b.store.confirmRelationship(row.id)
    })
    await expect(view()).rejects.toMatchObject({ code: 'changed' })
    expect(b.read).not.toHaveBeenCalled()
    expect(history()).toEqual(saved)
  })

  it.each(['local', 'direct'])('普通会话继续按原项目读取，委托列表不会列出它 %s', async (mode) => {
    const { b, c, list } = await setup()
    if (mode === 'direct') {
      const grant = c.store.grant(peer(c, b).granteeId, projectId)
      if (!grant) throw Error()
      const project = { ...grant, name: 'Demo', title: null, engine: null }
      expect(b.store.replaceGrantedProjects(peer(b, c).grantorId, [project])).toBe(true)
    }
    const ordinary = mode === 'direct' ? remoteProjectId(peer(b, c).grantorId, projectId) : projectId
    const id = b.threads.create({
      projectId: ordinary,
      provider: 'codex',
      model: 'fixture',
      permissionMode: 'supervised',
      traits: DEFAULT_MODEL_TRAITS,
      title: 'Direct',
      providerSessionId: null,
    }).id
    b.threads.append(id, {
      kind: 'item',
      itemId: 'direct',
      turnId: 'turn',
      data: { type: 'assistant', text: 'ordinary', streaming: false },
    })
    expect(b.threads.list(ordinary).map((t) => t.id)).toEqual([id])
    expect(b.threads.backlog(id, 0)[0].data).toMatchObject({ text: 'ordinary' })
    expect((await list()).sessions.some((s) => s.id === id)).toBe(false)
  })
})

describe('签收与撤权的顺序', () => {
  it.each([
    'first',
    'second',
    'after',
    'unchanged',
    'regrant',
    'list',
    'released',
    'agent-stale',
    'operator',
    'missing',
    'reply-lost',
  ])('签收顺序 %s', async (mode) => {
    const { a, b, c, id, handlers, history, saved, known, update, view, list, revoke, grant } = await setup(mode)
    if (mode === 'released' || mode === 'agent-stale') {
      await b.task(peer(b, c).grantorId, { action: 'release', id })
      b.build()
    }
    update()
    const committed = ['after', 'unchanged', 'reply-lost'].includes(mode)
    let whenChanged: ReturnType<typeof history>
    const change = () => {
      whenChanged = history()
      if (mode === 'missing') {
        a.offers.delete(peer(a, c).grantorId)
      } else if (mode === 'agent-stale') {
        const cached = b.projects()
        b.projects.mockReturnValue(cached)
        revoke(b)
      } else {
        revoke(a === c ? b : a)
        if (mode === 'regrant') grant(a)
      }
    }
    if (mode === 'first') handlers.set('visible', change)
    else if (mode === 'after') handlers.set('received', change)
    else if (mode === 'reply-lost')
      handlers.set('received', () => {
        throw new RemoteError('timeout', 'timeout')
      })
    else if (mode !== 'unchanged')
      handlers.set('before-received', () => {
        handlers.set('visible', change)
      })
    const initial = await (mode === 'list' ? list() : view())
    const signed = history()
    if (mode === 'unchanged' || mode === 'reply-lost' || mode === 'missing') revoke(a)
    else expect(whenChanged).toEqual(mode === 'after' ? signed : saved)
    if (mode === 'missing') a.offers.set(peer(a, c).grantorId, null)
    expect.soft(initial.sessions[0].title).toBe(mode === 'unchanged' ? 'New title' : 'Known')
    expect.soft(!!initial.stamp).toBe(mode === 'unchanged')
    if (mode !== 'list' && mode !== 'unchanged') expect.soft(initial.entries).toEqual(known.entries)
    if (committed) expect.soft(signed?.title).toBe('New title')
    else expect.soft(signed).toEqual(saved)
    const refreshed = await view()
    b.build()
    const reopened = await view()
    for (const current of [refreshed, reopened]) {
      expect.soft(current.sessions[0].title).toBe(committed ? 'New title' : 'Known')
      expect.soft(current.entries[1].text).toBe(committed ? 'New version' : 'Known reply')
      expect.soft(!!current.entries.at(-1)?.image).toBe(committed)
    }
  })
})

function writes({ db }: Node) {
  return Number(db.prepare('SELECT total_changes() AS count').get()?.count)
}

function reconnect(from: Node, to: Node) {
  const id = peer(from, to).granteeId
  from.links.get(id)?.abort()
  from.links.set(id, new AbortController())
}

describe('助手准备和项目裁定', () => {
  it.each(['operator', 'assistant', 'regrant', 'expired', 'project-restart', 'operator-link', 'agent-link'])(
    '准备后裁定前失效，即使两端清单未更新也只保留原范围 %s',
    async (mode) => {
      const s = await setup()
      const { a, b, c, handlers, update, history, saved, view, known, revoke, grant, expire } = s
      const previous = s.decisions()
      update()
      let staged = false
      handlers.set('before-decide-history', () => {
        expect(s.preparations()).toEqual([expect.any(String)])
        expect(history()).toEqual(saved)
        expect(s.decisions()).toEqual(previous)
        staged = true
        a.projects.mockReturnValue(a.projects())
        b.projects.mockReturnValue(b.projects())
        if (mode === 'expired') expire()
        else if (mode === 'project-restart') c.build()
        else if (mode === 'operator-link') reconnect(c, a)
        else if (mode === 'agent-link') reconnect(c, b)
        else {
          revoke(mode === 'assistant' ? b : a)
          if (mode === 'regrant') grant(a)
        }
      })
      const current = await view()
      expect(staged).toBe(true)
      expect(current.stamp).toBeNull()
      expect(current.sessions).toEqual(known.sessions)
      expect(current.entries).toEqual(known.entries)
      expect(s.decisions()).toEqual(previous)
      await s.replay()
      expect(history()).toEqual(saved)
      revoke(a)
      b.build()
      expect((await view()).entries).toEqual(known.entries)
    },
  )

  it.each(['separate', 'agent', 'operator'])('助手准备后操作端复核失效，不能签收 %s', async (mode) => {
    const s = await setup(mode)
    const { a, b, c, handlers, update, history, saved, view, known, revoke } = s
    const previous = s.decisions()
    update()
    handlers.set('before-approve-history', () => {
      expect(s.preparations()).toHaveLength(1)
      expect(history()).toEqual(saved)
      revoke(c === a ? b : a)
    })
    const current = await view()
    expect(current.stamp).toBeNull()
    expect(current.entries).toEqual(known.entries)
    await s.replay()
    expect(s.decisions()).toEqual(previous)
    b.build()
    expect(history()).toEqual(saved)
  })

  it.each(['agent-restart', 'project-link', 'lost', 'mismatch', 'unsupported', 'operator-link'])(
    '无法核实原裁定时不扩大范围也不重发 %s',
    async (mode) => {
      const s = await setup()
      const { a, b, c, handlers, update, history, saved, view, known, revoke } = s
      const [previous] = s.decisions()
      update()
      b.task.mockClear()
      if (mode === 'mismatch') {
        const dispatch = b.task.getMockImplementation()
        if (!dispatch) throw Error()
        b.task.mockImplementation(async (id, request) => {
          const result = await dispatch(id, request)
          return request.action === 'decide-history' ? previous : result
        })
      } else if (mode === 'unsupported') {
        handlers.set('before-decide-history', () => {
          throw new RemoteError('unknown-op', 'unsupported')
        })
      } else {
        handlers.set('decide-history', () => {
          expect(s.preparations()).toHaveLength(1)
          if (mode === 'agent-restart') b.build()
          else if (mode === 'project-link') reconnect(b, c)
          else if (mode === 'operator-link') reconnect(b, a)
          else throw new RemoteError('timeout', 'timeout')
        })
      }
      const current = await view()
      expect(current.entries).toEqual(known.entries)
      expect(current.sessions).toEqual(known.sessions)
      expect(current.stamp).toBeNull()
      expect(history()).toEqual(saved)
      await s.replay()
      expect(b.task.mock.calls.filter(([, req]) => req.action === 'decide-history')).toHaveLength(1)
      expect(s.decisions()).toHaveLength(mode === 'unsupported' ? 1 : 2)
      revoke(a)
      b.build()
      expect((await view()).entries).toEqual(known.entries)
    },
  )

  it('已裁定后才撤权，本次舍弃增量，下次可读原授权下已签收的内容', async () => {
    const s = await setup()
    const { a, b, handlers, update, history, saved, view, known, revoke } = s
    update()
    handlers.set('decide-history', () => {
      expect(history()).toEqual(saved)
      expect(s.preparations()).toHaveLength(1)
      expect(s.decisions()).toHaveLength(2)
      expect(s.decisions()[1].digest).toBe(s.preparations()[0])
      revoke(a)
    })
    const current = await view()
    expect(current.entries).toEqual(known.entries)
    expect(current.sessions).toEqual(known.sessions)
    expect(current.stamp).toBeNull()
    await s.replay()
    expect(history()?.title).toBe('New title')
    b.build()
    const restored = await view()
    expect(restored.sessions[0].title).toBe('New title')
    expect(restored.entries[1].text).toBe('New version')
    expect(restored.entries.at(-1)?.image).toBeTruthy()
  })

  it('原连续期内续期，裁定仍按原任务核验，不沿用旧摘要发送', async () => {
    const { a, b, c, handlers, update, view, known, revoke, decisions } = await setup()
    update()
    handlers.set('before-received', () => {
      handlers.set('visible', () => {
        c.store.setGrant(peer(c, a).granteeId, {
          projectIds: [projectId],
          scopes: ['read'],
          expiresAt: Date.now() + 120_000,
        })
      })
    })
    const current = await view()
    expect(current.entries).toEqual(known.entries)
    expect(current.stamp).toBeNull()
    expect(decisions()).toHaveLength(2)
    revoke(a)
    b.build()
    expect((await view()).entries.at(-1)?.image).toBeTruthy()
  })

  it('一次性回执、操作端确认和裁定票据均只生效一次，服务重建后旧票据失效', async () => {
    const { a, b, c, update, view, history, decisions } = await setup()
    b.task.mockClear()
    update()
    const written = [b, c].map(writes)
    expect((await view()).stamp).toBeTruthy()
    expect([b, c].map(writes)).toEqual([written[0] + 1, written[1]])
    const saved = history()
    const previous = decisions()
    const calls = [...a.task.mock.calls, ...b.task.mock.calls]
    for (const restart of [false, true]) {
      if (restart) {
        c.build()
        b.build()
      }
      for (const action of ['received', 'approve-history', 'decide-history']) {
        const args = calls.find(([, req]) => req.action === action)
        if (!args) throw Error()
        const from = action === 'received' ? a : b
        await expect(from.task(...args)).rejects.toMatchObject({ code: 'unverified-task' })
      }
    }
    expect(decisions()).toEqual(previous)
    expect(history()).toEqual(saved)
  })

  it.each(['approve-history', 'decide-history'])('等待 %s 时助手调用权失效，丢答复也不能返回旧历史', async (phase) => {
    const { b, operator, handlers, update, history, saved, view, replay } = await setup()
    update()
    handlers.set(phase, () => {
      b.tasks.agent.allow(operator, false)
      throw new RemoteError('timeout', 'timeout')
    })
    await expect(view()).rejects.toMatchObject({ code: 'denied' })
    b.tasks.agent.allow(operator, true)
    await replay()
    expect(history()).toEqual(saved)
  })

  it.each(['visible', 'received'])('旧端只返回原格式的 %s 答复，不能放行增量', async (phase) => {
    const { a, b, update, history, saved, view, known, preparations, decisions } = await setup()
    update()
    const from = phase === 'visible' ? b : a
    const dispatch = from.task.getMockImplementation()
    if (!dispatch) throw Error()
    from.task.mockImplementation(async (id, request) => {
      if (request.action !== phase) return dispatch(id, request)
      if (request.action === 'received') return true
      const result = (await dispatch(id, request)) as { grant: unknown }
      return result.grant
    })
    const current = await view()
    expect(current.entries).toEqual(known.entries)
    expect(current.sessions).toEqual(known.sessions)
    expect(current.stamp).toBeNull()
    expect(history()).toEqual(saved)
    expect(preparations()).toEqual([])
    expect(decisions()).toHaveLength(1)
  })

  it.each(['body', 'list'])('同时间戳较早裁定晚到，不能覆盖已签收的较新快照 %s', async (mode) => {
    const { a, b, handlers, update, view, list, revoke, replay, decisions } = await setup()
    let newer: Awaited<ReturnType<typeof view>> | undefined
    handlers.set('decide-history', async () => {
      update()
      newer = await view()
    })
    const current = await (mode === 'list' ? list() : view())
    expect(decisions()).toHaveLength(3)
    expect(current.sessions).toEqual(newer?.sessions)
    expect(current.entries).toEqual(mode === 'list' ? [] : newer?.entries)
    await replay()
    revoke(a)
    b.build()
    const restored = await view()
    expect(restored.sessions).toEqual(newer?.sessions)
    expect(restored.entries).toEqual(newer?.entries)
  })
})
