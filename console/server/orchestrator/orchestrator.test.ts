import { ambientLanguage, setAmbientLanguage } from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import type { ProjectSummary, ThreadEvent } from '../../shared/api.ts'
import { continuationTarget } from '../../shared/subtask.ts'
import { busyChildrenReason } from '../../shared/thread-actions.ts'
import { type Database, openDataDir } from '../db.ts'
import { deferred } from '../deferred.ts'
import { EventHub } from '../events.ts'
import { FakeProvider, type FakeSession, tempDir, until } from '../testing.ts'
import { Conversations, RESTART_TURN_ERROR, SHUTDOWN_REASON } from '../threads/conversations.ts'
import { callTool, DELEGATE_TASK, TASK_STATUS, toolsFor } from './mcp.ts'
import { depthLimitMessage, itemText, Orchestrator } from './orchestrator.ts'

const PROJECT = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'
const OTHER = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAW'

let db: Database
let data: ReturnType<typeof tempDir>
let provider: FakeProvider
let conversations: Conversations
let orchestrator: Orchestrator

function projectList(): ProjectSummary[] {
  return [PROJECT, OTHER].map((id) => ({ id, name: id, title: null, dir: `/work/${id}`, openedAt: 0, problem: null }))
}

function make(checkpoints?: ConstructorParameters<typeof Conversations>[0]['checkpoints'], retryDelays?: number[]) {
  const conversations = new Conversations({
    db,
    checkpoints,
    hub: new EventHub(),
    providers: [provider],
    retryDelays,
    projects: { resolve: (id: string) => ({ id, name: 'video', path: 'video', dir: `/work/${id}` }) as never },
  })
  const orchestrator = new Orchestrator({
    conversations,
    projects: { list: projectList },
    providers: async () => [await provider.status()],
    customModels: () => [{ id: 'sonnet', name: 'Sonnet' }],
  })
  conversations.orchestration = orchestrator
  return { conversations, orchestrator }
}

beforeEach(() => {
  data = tempDir()
  db = openDataDir(data.dir)
  provider = new FakeProvider()
  ;({ conversations, orchestrator } = make())
})

afterEach(async () => {
  await conversations.shutdown()
  db.close()
  data.remove()
})

function sessionOf(threadId: string) {
  const session = provider.sessions.filter((each) => each.ctx.threadId === threadId).at(-1)
  if (!session) throw new Error(`没有 ${threadId} 的会话`)
  return session as FakeSession
}

async function owner(text = '把 18 条粗分镜设计出来', permissionMode: 'supervised' | 'full-access' = 'supervised') {
  const thread = await conversations.create(PROJECT, { provider: 'claude', model: 'haiku', permissionMode, text })
  return { thread, session: sessionOf(thread.id) }
}

async function assigned() {
  const { thread, session } = await owner()
  const { threadId, taskId } = await orchestrator.delegate(thread.id, { task: '镜头' })
  return { thread, session, threadId, taskId, child: sessionOf(threadId) }
}

function reply(session: FakeSession, text: string, status: 'completed' | 'failed' = 'completed') {
  session.ctx.sink.item(`msg:${text}`, { type: 'assistant', text, streaming: false })
  session.ctx.sink.turnEnded(status === 'completed' ? { status } : { status, error: '模型出错' })
}

function userItems(threadId: string) {
  return conversations.store
    .eventsAfter(threadId, 0)
    .flatMap((event: ThreadEvent) => (event.kind === 'item' && event.data.type === 'user' ? [event.data] : []))
}

function notices(threadId: string) {
  return conversations.store
    .eventsAfter(threadId, 0)
    .flatMap((event: ThreadEvent) => (event.kind === 'item' && event.data.type === 'notice' ? [event.data.text] : []))
}

async function checkpointGate(phase: 'begin' | 'finish') {
  await conversations.shutdown()
  const gate = deferred()
  const wait = { threadId: '', resolve: gate.resolve }
  ;({ conversations, orchestrator } = make({
    pendingNote: () => null,
    get: () => null,
    async begin({ threadId }: { threadId: string }) {
      if (phase === 'begin' && threadId === wait.threadId) await gate.promise
      return { threadId, recorder: { item() {} } }
    },
    async finish({ threadId }: { threadId: string }) {
      if (phase === 'finish' && threadId === wait.threadId) await gate.promise
      return { files: [], ownerEdits: [] }
    },
  } as never))
  return wait
}

describe('派子任务', () => {
  it('普通短问直接给助手，分工提示只针对复杂任务', async () => {
    const { session } = await owner('什么是分镜？')
    expect(session.ctx.instructions).toMatch(/简单任务直接处理。复杂任务.*orchestrator_capabilities.*delegate_task/)
    expect(session.turns.map((turn) => turn.text)).toEqual(['什么是分镜？'])
  })

  it('子会话只拿到任务文字和来源，用父会话的助手、模型、权限，挂在父会话下', async () => {
    const parent = await owner()
    parent.session.ctx.sink.item('parent-only', { type: 'assistant', text: '只在父历史', streaming: false })
    const task = await orchestrator.delegate(parent.thread.id, { task: '设计第 1-9 条', title: '前半' })
    expect(task).toMatchObject({
      taskId: expect.stringMatching(/^task_/),
      title: '前半',
      provider: 'claude',
      model: 'haiku',
      permissionMode: 'supervised',
      status: 'running',
      link: `/t/${parent.thread.id}?tab=console.thread&key=${task.threadId}`,
    })
    const child = sessionOf(task.threadId)
    expect(child.turns[0]?.text).not.toContain('只在父历史')
    expect(child.ctx.cwd).toBe(`/work/${PROJECT}`)
    expect(child.turns).toHaveLength(1)
    expect(child.turns[0]?.text).toBe(
      `[对话「${parent.thread.title}」（${parent.thread.id}）派给你的子任务，做完时你最后的回复会交回给它]\n\n设计第 1-9 条`,
    )
    expect(child.turns[0]).toMatchObject({ model: 'haiku', permissionMode: 'supervised' })
    const summary = conversations.summary(conversations.get(task.threadId))
    expect(summary).toMatchObject({ parentId: parent.thread.id, subtask: { id: task.taskId, status: 'running' } })
    expect(userItems(task.threadId)[0]).toMatchObject({
      text: '设计第 1-9 条',
      from: { threadId: parent.thread.id },
    })
  })

  it('能指定模型和推理强度；没有的模型、高于自己的权限回原因，不派', async () => {
    const parent = await owner()
    const task = await orchestrator.delegate(parent.thread.id, { task: '查素材', model: 'sonnet', effort: 'low' })
    expect(sessionOf(task.threadId).turns[0]).toMatchObject({ model: 'sonnet', traits: { effort: 'low' } })
    await expect(orchestrator.delegate(parent.thread.id, { task: '查', model: 'gpt-9' })).rejects.toThrow(
      '没有模型 gpt-9',
    )
    await expect(
      orchestrator.delegate(parent.thread.id, { task: '查', permissionMode: 'full-access' }),
    ).rejects.toThrow('权限模式「全部放行」高于你的「每次询问」')
    expect(conversations.store.children(parent.thread.id)).toHaveLength(1)
  })

  it('做完时最后的回复写回父会话并唤醒它；父会话再读不重复送', async () => {
    const parent = await owner()
    const task = await orchestrator.delegate(parent.thread.id, { task: '设计第 1 条' })
    reply(parent.session, '派出去了')
    expect(parent.session.turns).toHaveLength(1)
    reply(sessionOf(task.threadId), '第 1 条做好了：三个镜头')
    await until(() => parent.session.turns.length === 2)
    const woke = parent.session.turns[1]?.text ?? ''
    expect(woke).toContain('[工作台] 你派的子任务有消息了')
    expect(woke).toContain(`（taskId ${task.taskId}，对话 ${task.threadId}）已完成：\n第 1 条做好了：三个镜头`)
    expect(userItems(parent.thread.id).at(-1)).toMatchObject({
      text: '',
      subtasks: [{ taskId: task.taskId, threadId: task.threadId, status: 'completed' }],
    })
    expect(await orchestrator.status(parent.thread.id, task.taskId)).toMatchObject({
      status: 'completed',
      result: '第 1 条做好了：三个镜头',
    })
    reply(parent.session, '收到')
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(parent.session.turns).toHaveLength(2)
  })

  it('父会话在跑时，子任务的结果排在这一轮后面；这一轮里自己查过的不再送', async () => {
    const parent = await owner()
    const first = await orchestrator.delegate(parent.thread.id, { task: '一' })
    const second = await orchestrator.delegate(parent.thread.id, { task: '二' })
    reply(sessionOf(first.threadId), '一好了')
    reply(sessionOf(second.threadId), '二好了')
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(parent.session.turns).toHaveLength(1)
    expect((await orchestrator.status(parent.thread.id, first.taskId)).result).toBe('一好了')
    reply(parent.session, '等结果')
    await until(() => parent.session.turns.length === 2)
    expect(parent.session.turns[1]?.text).toContain('二好了')
    expect(parent.session.turns[1]?.text).not.toContain('一好了')
  })

  it('并行核查只续办失败的一组，原会话写回缺项，不重复成功组', async () => {
    const parent = await owner('并行核查两组镜头')
    const done = await orchestrator.delegate(parent.thread.id, { task: '核查 s1' })
    const task = await orchestrator.delegate(parent.thread.id, { task: '核查 s2 和 s3' })
    reply(sessionOf(done.threadId), 's1 已核实')
    reply(sessionOf(task.threadId), '做了一半', 'failed')
    reply(parent.session, '派了')
    await until(() => parent.session.turns.length === 2)
    expect(parent.session.turns[1]?.text).toContain('出错：\n做了一半\n\n出错：模型出错')
    expect(parent.session.turns[1]?.text).toContain('s1 已核实')
    const failed = await orchestrator.status(parent.thread.id, task.taskId)
    expect(failed.status).toBe('failed')
    await orchestrator.send(parent.thread.id, { threadId: failed.threadId, message: '只补查 s3' })
    expect(sessionOf(task.threadId).turns[1]?.text).toContain('只补查 s3')
    reply(parent.session, '已交回原组')
    expect(conversations.store.subtaskOf(task.threadId)?.status).toBe('running')
    reply(sessionOf(task.threadId), '好了')
    await until(() => parent.session.turns.length === 3)
    expect(parent.session.turns[2]?.text).toContain('已完成：\n好了')
    expect(parent.session.turns[2]?.text).not.toContain('s1 已核实')
    expect(sessionOf(done.threadId).turns).toHaveLength(1)
    expect(conversations.store.children(parent.thread.id)).toHaveLength(2)
  })

  it('子会话最多 3 层：第 3 层没有派子任务的工具，派了回原因', async () => {
    const parent = await owner()
    let caller = parent.thread.id
    for (let level = 1; level <= 3; level++)
      caller = (await orchestrator.delegate(caller, { task: `第 ${level} 层` })).threadId
    expect(conversations.depth(caller)).toBe(3)
    expect(orchestrator.canDelegate(caller)).toBe(false)
    expect(toolsFor(false).map((tool) => tool.name)).not.toContain(DELEGATE_TASK)
    expect(toolsFor(true).map((tool) => tool.name)).toContain(DELEGATE_TASK)
    await expect(orchestrator.delegate(caller, { task: '第 4 层' })).rejects.toThrow(depthLimitMessage('zh'))
    expect((await orchestrator.capabilities(caller)).you).toMatchObject({ depth: 3, canDelegate: false })
  })

  it('取消子任务：子会话停下，结果不写回', async () => {
    const parent = await owner()
    const task = await orchestrator.delegate(parent.thread.id, { task: '一' })
    reply(parent.session, '派了')
    expect(await orchestrator.cancel(parent.thread.id, task.taskId)).toEqual({
      taskId: task.taskId,
      status: 'cancelled',
    })
    expect(sessionOf(task.threadId).stops).toBe(1)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(parent.session.turns).toHaveLength(1)
    expect(conversations.store.subtaskOf(task.threadId)?.status).toBe('cancelled')
  })

  it('不是自己派的子任务不让查、不让取消', async () => {
    const parent = await owner()
    const other = await owner('别的')
    const task = await orchestrator.delegate(parent.thread.id, { task: '一' })
    await expect(orchestrator.status(other.thread.id, task.taskId)).rejects.toThrow('不是你派的')
    await expect(orchestrator.cancel(other.thread.id, task.taskId)).rejects.toThrow('不是你派的')
  })
})

describe('父会话只续办一组', () => {
  function request(threadId: string) {
    return { ...continuationTarget(conversations.summary(conversations.get(threadId))), text: '只修镜头 18' }
  }

  it('自动写回等快照时停下，仍可查收，父会话不重启也不允许卡片覆盖', async () => {
    const gate = await checkpointGate('begin')
    const { thread, session, threadId } = await assigned()
    reply(session, '派了')
    gate.threadId = thread.id
    reply(sessionOf(threadId), '第一版')
    const parent = () => conversations.summary(conversations.get(thread.id))
    await until(() => !!parent().stopTarget)
    await conversations.stop(thread.id, parent().stopTarget)
    gate.resolve()
    await until(() => parent().state === 'idle')
    expect(parent().lastTurn?.outcome).toBe('stopped')
    expect(session.turns).toHaveLength(1)
    expect(conversations.store.subtaskOf(threadId)).toMatchObject({ result: '第一版', deliveredAt: null })
    await expect(orchestrator.continueSubtask(thread.id, request(threadId))).rejects.toThrow('还没写回')
    expect(orchestrator.hasMail(thread.id)).toBe(true)
    await conversations.send(thread.id, '继续核对')
    expect(session.turns[1].text).toContain('第一版')
    expect(orchestrator.hasMail(thread.id)).toBe(false)
  })

  it.each([false, true])('快照期间经 MCP 主动查收，原轮只交回剩余项，全部已读 %s', async (all) => {
    const gate = await checkpointGate('begin')
    const { thread, session } = await owner()
    const first = await orchestrator.delegate(thread.id, { task: '一' })
    const second = await orchestrator.delegate(thread.id, { task: '二' })
    reply(session, '派了')
    gate.threadId = thread.id
    reply(sessionOf(first.threadId), '第一组')
    reply(sessionOf(second.threadId), '第二组')
    await until(() => !!conversations.summary(conversations.get(thread.id)).stopTarget)
    const turn = conversations.currentTurn(thread.id)
    const read = (taskId: string) => callTool(orchestrator, thread.id, TASK_STATUS, { taskId })
    await read(first.taskId)
    if (all) await read(second.taskId)
    gate.resolve()
    await until(() => (all ? conversations.state(thread.id) === 'idle' : session.turns.length === 2))
    if (!all) {
      expect(session.turns[1].turnId).toBe(turn)
      expect(session.turns[1].text).toContain('第二组')
      expect(session.turns[1].text).not.toContain('第一组')
      expect(conversations.store.threadItems(thread.id).at(-1)?.item).toMatchObject({
        subtasks: [{ taskId: second.taskId, resultSeq: expect.any(Number) }],
      })
      reply(session, '收到')
    }
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(session.turns).toHaveLength(all ? 1 : 2)
    expect(conversations.store.lastTurn(thread.id)?.outcome).toBe('completed')
    expect(orchestrator.hasMail(thread.id)).toBe(false)
  })

  it('适配器返回并不确认，拒收后迟到回执不能放行续办', async () => {
    const { thread, session, threadId } = await assigned()
    reply(session, '派了')
    const start = vi.spyOn(session, 'startTurn').mockImplementation(async (turn) => turn.beforeSend?.())
    reply(sessionOf(threadId), '原稿')
    await until(() => start.mock.calls.length === 1)
    const [turn] = start.mock.calls[0]
    const check = async () => {
      expect(conversations.store.subtaskOf(threadId)?.deliveredAt).toBeLessThan(0)
      expect(userItems(thread.id).at(-1)?.subtasks?.[0]).not.toHaveProperty('resultSeq')
      await expect(orchestrator.continueSubtask(thread.id, request(threadId))).rejects.toThrow('送达不明')
    }
    await check()
    session.ctx.sink.turnEnded({ status: 'failed', error: 'rejected' }, turn.turnId)
    turn.onAccepted?.()
    await check()
    expect(start).toHaveBeenCalledTimes(1)
    expect(orchestrator.hasMail(thread.id)).toBe(false)
  })

  it.each([false, true])('停父收尾前完成的续办只在收尾后交回一次，适配器先返回 %s', async (first) => {
    const { thread, session } = await owner()
    const old = await orchestrator.delegate(thread.id, { task: '旧任务' })
    const next = await orchestrator.delegate(thread.id, { task: '续办任务' })
    reply(sessionOf(next.threadId), '首版')
    await orchestrator.status(thread.id, next.taskId)
    reply(sessionOf(old.threadId), '先前结果')
    const gate = deferred()
    vi.spyOn(session, 'stop').mockReturnValue(gate.promise)
    const stopping = conversations.stop(thread.id)
    await orchestrator.continueSubtask(thread.id, request(next.threadId))
    reply(sessionOf(next.threadId), '新交付')
    if (first) {
      gate.resolve()
      await stopping
    }
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(session.turns).toHaveLength(1)
    session.ctx.sink.turnEnded({ status: 'interrupted', reason: null }, session.turns[0].turnId)
    if (!first) {
      await new Promise<void>((resolve) => setImmediate(resolve))
      expect(session.turns).toHaveLength(1)
      gate.resolve()
      await stopping
    }
    await until(() => session.turns.length === 2)
    expect(session.turns[1].text).toContain('新交付')
    expect(session.turns[1].text).not.toContain('先前结果')
    reply(session, '收到')
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(session.turns).toHaveLength(2)
    expect(conversations.store.pendingResults(thread.id)).toHaveLength(1)
  })

  it.each([false, true])('停父后只有新父卡轮次能自动写回，重启 %s', async (restart) => {
    const { thread, session } = await owner()
    const old = await orchestrator.delegate(thread.id, { task: '旧任务' })
    const next = await orchestrator.delegate(thread.id, { task: '续办任务' })
    reply(sessionOf(next.threadId), '已核对')
    await orchestrator.status(thread.id, next.taskId)
    reply(sessionOf(old.threadId), '先前结果')
    await conversations.stop(thread.id)
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(session.turns).toHaveLength(1)
    if (restart) {
      await conversations.shutdown()
      provider = new FakeProvider()
      ;({ conversations, orchestrator } = make())
    }
    await conversations.send(old.threadId, '直接在原对话补充')
    reply(sessionOf(old.threadId), '另一次结果')
    await new Promise<void>((resolve) => setImmediate(resolve))
    await orchestrator.continueSubtask(thread.id, request(next.threadId))
    reply(sessionOf(next.threadId), '新交付')
    await until(() => provider.sessions.some((each) => each.ctx.threadId === thread.id))
    const parent = sessionOf(thread.id)
    await until(() => parent.turns.length === (restart ? 1 : 2))
    expect(parent.turns.at(-1)?.text).toContain('新交付')
    expect(parent.turns.at(-1)?.text).not.toMatch(/先前结果|另一次结果/)
    reply(parent, '收到')
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(parent.turns).toHaveLength(restart ? 1 : 2)
    expect(conversations.store.pendingResults(thread.id)).toHaveLength(2)
    await conversations.send(thread.id, '查收剩下的')
    expect(parent.turns.at(-1)?.text).toMatch(/先前结果[\s\S]*另一次结果/)
    expect(conversations.store.mailBoundary(thread.id)).toBe(0)
  })

  it('父助手准备期间停下，迟到的提交不能误报失败或领走原结果', async () => {
    const { thread, session, threadId } = await assigned()
    reply(session, '派了')
    const gate = deferred()
    const start = vi.spyOn(session, 'startTurn').mockImplementation(async (turn) => {
      await gate.promise
      turn.beforeSend?.()
    })
    vi.spyOn(session, 'stop').mockResolvedValue()
    reply(sessionOf(threadId), '保留')
    await until(() => start.mock.calls.length === 1)
    await conversations.stop(thread.id)
    gate.resolve()
    await until(() => conversations.state(thread.id) === 'idle')
    expect(conversations.store.lastTurn(thread.id)?.outcome).toBe('stopped')
    expect(orchestrator.hasMail(thread.id)).toBe(true)
    expect(start).toHaveBeenCalledTimes(1)
  })

  it('续办提交后回执不明，返回不确定错误并保留失败终态，不补发', async () => {
    const { thread, threadId, taskId, child } = await assigned()
    reply(child, '已交回')
    await orchestrator.status(thread.id, taskId)
    const start = vi.spyOn(child, 'startTurn').mockImplementation(async (turn) => {
      turn.beforeSend?.()
      throw new Error('Overloaded')
    })
    await expect(orchestrator.continueSubtask(thread.id, request(threadId))).rejects.toMatchObject({ status: 502 })
    expect(conversations.store.lastTurn(threadId)?.outcome).toBe('failed')
    expect(start).toHaveBeenCalledTimes(1)
    expect(userItems(threadId)).toHaveLength(2)
  })

  it.each([false, true])('写回失败时区分没发出和送达不明，提交过 %s', async (submitted) => {
    const { thread, session, threadId, taskId } = await assigned()
    reply(session, '派了')
    const start = vi.spyOn(session, 'startTurn').mockImplementation(async (turn) => {
      if (submitted) turn.beforeSend?.()
      throw new Error('Overloaded')
    })
    reply(sessionOf(threadId), '原结果')
    await until(() => conversations.summary(conversations.get(thread.id)).lastTurn?.outcome === 'failed')
    expect(start).toHaveBeenCalledTimes(1)
    expect(userItems(thread.id).at(-1)?.subtasks?.[0]).not.toHaveProperty('resultSeq')
    expect(orchestrator.hasMail(thread.id)).toBe(!submitted)
    await expect(orchestrator.continueSubtask(thread.id, request(threadId))).rejects.toThrow(
      submitted ? '送达不明' : '还没写回',
    )
    start.mockRestore()
    await conversations.send(thread.id, '下一轮')
    expect(session.turns.at(-1)?.text.includes('原结果')).toBe(!submitted)
    expect((await orchestrator.status(thread.id, taskId)).result).toBe('原结果')
    expect(conversations.store.subtaskOf(threadId)?.deliveredAt).toBeGreaterThan(0)
  })

  it('父忙时多轮排队，重启后按轮交回，读掉中间一轮不影响首尾', async () => {
    const { thread, threadId, taskId, child } = await assigned()
    for (const message of ['第二轮', '第三轮']) await orchestrator.send(thread.id, { threadId, message, mode: 'queue' })
    reply(child, '第一版')
    await until(() => child.turns.length === 2)
    expect(orchestrator.hasMail(thread.id)).toBe(true)
    reply(child, '第二版')
    const second = conversations.store.lastTurn(threadId)?.seq as number
    await until(() => child.turns.length === 3)
    reply(child, '第三版')
    await conversations.shutdown()
    ;({ conversations, orchestrator } = make())
    conversations.recover()
    expect(orchestrator.result(thread.id, taskId, second).result).toBe('第二版')
    await conversations.send(thread.id, '核对')
    const text = sessionOf(thread.id).turns[0].text
    expect(text).toMatch(/第一版[\s\S]*第三版/)
    expect(text).not.toContain('第二版')
    expect(userItems(thread.id).at(-1)?.subtasks).toHaveLength(1)
    expect(orchestrator.hasMail(thread.id)).toBe(false)
  })

  it('父卡续办后又有排队轮，重启后仅原结果附带补充，主动回读不消费新轮', async () => {
    const { thread, threadId, taskId, child } = await assigned()
    reply(child, '初稿')
    await orchestrator.status(thread.id, taskId)
    await orchestrator.continueSubtask(thread.id, { ...request(threadId), text: '补充 M5' })
    await orchestrator.send(thread.id, { threadId, message: '排队核对', mode: 'queue' })
    reply(child, '第二版')
    const seq = conversations.store.lastTurn(threadId)?.seq as number
    await until(() => child.turns.length === 3)
    reply(child, '第三版')
    await conversations.shutdown()
    const seed = db.prepare('INSERT INTO preferences (key,value) VALUES (?,?)')
    seed.run('subtask-mail:task_deleted:123', '{}')
    seed.run('other:task_deleted:123', 'keep')
    ;({ conversations, orchestrator } = make())
    conversations.recover()
    expect(db.prepare("SELECT key FROM preferences WHERE key GLOB '*task_deleted*'").all()).toEqual([
      { key: 'other:task_deleted:123' },
    ])
    const mail = await orchestrator.mailFor(thread.id)
    expect(mail?.text).toMatch(/补充 M5.*第二版[\s\S]*第三版/)
    expect(mail?.text.match(/补充 M5/g)).toHaveLength(1)
    expect(mail?.notes).toMatchObject([{ taskId, resultSeq: conversations.store.lastTurn(threadId)?.seq }])
    expect(orchestrator.result(thread.id, taskId, seq)).toMatchObject({
      ownerFollowUp: { text: '补充 M5' },
      result: '第二版',
    })
    expect(() => mail?.submit()).toThrow()
    expect((await orchestrator.mailFor(thread.id))?.text).not.toContain('补充 M5')
    expect(await orchestrator.status(thread.id, taskId)).not.toHaveProperty('ownerFollowUp')
    expect(orchestrator.hasMail(thread.id)).toBe(false)
  })

  it('取信后任务换轮，迟到确认不能读走新结果，主动查收也不回退', async () => {
    const { thread, threadId, taskId, child } = await assigned()
    reply(child, '初版')
    const mail = await orchestrator.mailFor(thread.id)
    expect(orchestrator.hasMail(thread.id)).toBe(true)
    await conversations.send(threadId, '继续')
    reply(child, '新版')
    mail?.submit()
    mail?.accepted()
    expect(conversations.store.subtaskOf(threadId)).toMatchObject({ result: '新版', deliveredAt: null })
    const next = await orchestrator.mailFor(thread.id)
    expect(next?.text).not.toContain('初版')
    expect(next?.text).toContain('新版')
    next?.submit()
    await orchestrator.status(thread.id, taskId)
    const read = conversations.store.subtaskOf(threadId)?.deliveredAt
    next?.accepted()
    expect(conversations.store.subtaskOf(threadId)?.deliveredAt).toBe(read)
    expect(orchestrator.hasMail(thread.id)).toBe(false)
  })

  it('长结果按交回序号从原轮读全文，不越过父子关系或读走新一轮', async () => {
    const { thread, session, threadId, taskId, child } = await assigned()
    reply(child, '短稿')
    await orchestrator.status(thread.id, taskId)
    await orchestrator.continueSubtask(thread.id, { ...request(threadId), text: '长稿依据' })
    const original = `初稿${'字'.repeat(24000)}`
    reply(session, '派了')
    reply(child, original)
    await until(() => session.turns.length === 2)
    const resultSeq = Number(session.turns[1].text.match(/task_status.*resultSeq (\d+)/)?.[1])
    expect(resultSeq).toBe(conversations.store.lastTurn(threadId)?.seq)
    await orchestrator.continueSubtask(thread.id, request(threadId))
    const read = () => callTool(orchestrator, thread.id, TASK_STATUS, { taskId, resultSeq })
    expect((await read()).content[0]).toMatchObject({ text: expect.stringContaining(original) })
    reply(child, '新稿')
    expect(orchestrator.result(thread.id, taskId, resultSeq)).toMatchObject({ ownerFollowUp: { text: '长稿依据' } })
    expect((await read()).content[0]).toMatchObject({ text: expect.stringContaining(original) })
    expect(orchestrator.hasMail(thread.id)).toBe(true)
    const other = await owner('另一对话')
    expect(() => orchestrator.result(other.thread.id, taskId, resultSeq)).toThrow()
    expect(() => orchestrator.result(thread.id, taskId, resultSeq - 1)).toThrow()
  })

  it.each(['finish', 'begin'] as const)('等快照 %s 时模型和权限变化，拒绝续办，保留上轮交付', async (phase) => {
    const gate = await checkpointGate(phase)
    const { thread, threadId, taskId, child } = await assigned()
    gate.threadId = threadId
    reply(child, '原版')
    await orchestrator.status(thread.id, taskId)
    const pending = orchestrator.continueSubtask(thread.id, request(threadId))
    await until(() => conversations.state(threadId) === 'running')
    await conversations.updateSettings(threadId, { model: 'sonnet', permissionMode: 'full-access' })
    gate.resolve()
    await expect(pending).rejects.toThrow('已变化')
    expect(child.turns).toHaveLength(1)
    expect(userItems(threadId)).toHaveLength(1)
    expect(conversations.store.subtaskOf(threadId)?.result).toBe('原版')
    expect(conversations.state(threadId)).toBe('idle')
  })

  it('等上轮收尾期间助手不可用，保留已交回结果', async () => {
    const gate = await checkpointGate('finish')
    const { thread, threadId, taskId } = await assigned()
    gate.threadId = threadId
    const child = sessionOf(threadId)
    reply(child, '已核实')
    await orchestrator.status(thread.id, taskId)
    const pending = orchestrator.continueSubtask(thread.id, request(threadId))
    await until(() => conversations.state(threadId) === 'running')
    const status = await provider.status()
    provider.status = async () => ({ ...status, loggedIn: false })
    gate.resolve()
    await expect(pending).rejects.toThrow('助手不可用')
    expect(child.turns).toHaveLength(1)
    expect(conversations.store.subtaskOf(threadId)?.result).toBe('已核实')
  })

  it('助手准备期间父会话收紧权限，实发前拒绝，不提交用户消息', async () => {
    const { thread } = await owner('镜头', 'full-access')
    const { threadId, taskId } = await orchestrator.delegate(thread.id, { task: '镜头' })
    const child = sessionOf(threadId)
    reply(child, '原版')
    await orchestrator.status(thread.id, taskId)
    const start = child.startTurn.bind(child)
    child.startTurn = async (turn) => {
      turn.onPreparing?.()
      await conversations.updateSettings(thread.id, { permissionMode: 'supervised' })
      return start(turn)
    }
    await expect(orchestrator.continueSubtask(thread.id, request(threadId))).rejects.toThrow('已变化')
    expect(child.turns).toHaveLength(1)
    expect(userItems(threadId)).toHaveLength(1)
    expect(conversations.store.subtaskOf(threadId)?.result).toBe('原版')
  })

  it('上一条插话回执待定时核对和发送都拒绝，明确错过后只补发插话', async () => {
    const { thread, threadId, taskId, child } = await assigned()
    await conversations.send(threadId, '上轮插话', { steer: true })
    await until(() => child.steers.length === 1)
    reply(child, '首版')
    await orchestrator.status(thread.id, taskId)
    const target = continuationTarget(conversations.summary(conversations.get(threadId)))
    expect(() => orchestrator.checkSubtask(thread.id, target)).toThrow('插话')
    await expect(orchestrator.continueSubtask(thread.id, request(threadId))).rejects.toThrow('插话')
    child.steers[0].settle('missed')
    await until(() => child.turns.length === 2)
    expect(child.turns.slice(1).map((turn) => turn.text)).toEqual(['上轮插话'])
    reply(child, '补充结果')
    expect(orchestrator.hasMail(thread.id)).toBe(true)
  })

  it('查助手时工作台关闭，迟到的状态不能重开会话', async () => {
    const { thread, threadId, taskId } = await assigned()
    reply(sessionOf(threadId), '原版')
    await orchestrator.status(thread.id, taskId)
    const status = await provider.status()
    const gate = deferred()
    provider.status = () => gate.promise.then(() => status)
    const pending = orchestrator.continueSubtask(thread.id, request(threadId))
    const closing = conversations.shutdown()
    gate.resolve()
    await expect(pending).rejects.toThrow(SHUTDOWN_REASON())
    await closing
    expect(provider.sessions).toHaveLength(2)
    expect(provider.sessions.every((session) => session.closed)).toBe(true)
    expect(conversations.store.subtaskOf(threadId)?.result).toBe('原版')
  })

  it('同批完成只唤醒一次，双击只给选中的原子会话开一轮，旧轮次不能重放', async () => {
    const parent = await owner()
    const first = await orchestrator.delegate(parent.thread.id, { task: '镜头 1–10' })
    const second = await orchestrator.delegate(parent.thread.id, { task: '镜头 11–20' })
    const stopped = await orchestrator.delegate(parent.thread.id, { task: '镜头 31–40' })
    await orchestrator.cancel(parent.thread.id, stopped.taskId)
    reply(parent.session, '已分组')
    const wake = vi.spyOn(conversations, 'wake')
    const child = sessionOf(second.threadId)
    reply(sessionOf(first.threadId), '片头 v2 完成')
    reply(child, '已完成 11–17', 'failed')
    await until(() => parent.session.turns.length === 2)
    expect(wake.mock.calls.filter(([id]) => id === parent.thread.id)).toHaveLength(1)
    expect(parent.session.turns[1]?.text).toContain('片头 v2 完成')
    expect(parent.session.turns[1]?.text).toContain('已完成 11–17')
    const body = request(second.threadId)
    const send = () => orchestrator.continueSubtask(parent.thread.id, body)
    const results = await Promise.allSettled([send(), send()])
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    expect(child.turns).toHaveLength(2)
    expect(child.turns[1]?.text).toBe(body.text)
    expect(child.steers).toHaveLength(0)
    expect(userItems(second.threadId).at(-1)?.from).toBeUndefined()
    expect(sessionOf(first.threadId).turns).toHaveLength(1)
    expect(conversations.store.subtaskOf(stopped.threadId)?.status).toBe('cancelled')
    expect(conversations.store.children(parent.thread.id)).toHaveLength(3)
    reply(child, '镜头 18 v3')
    await expect(send()).rejects.toThrow()
    reply(parent.session, '收到首批')
    await until(() => parent.session.turns.length === 3)
    expect(userItems(parent.thread.id).at(-1)?.subtasks).toEqual([
      expect.objectContaining({ taskId: second.taskId, status: 'completed' }),
    ])
    expect(parent.session.turns[2]?.text).toContain('镜头 18 v3')
    expect(parent.session.turns[2]?.text).not.toContain('片头 v2')
    expect(conversations.store.threadItems(second.threadId).map(({ item }) => itemText(item))).toContain('已完成 11–17')
    await expect(send()).rejects.toThrow()
    expect(child.turns).toHaveLength(2)
  })

  it.each(['zh', 'en'] as const)('父忙时合并两组，写回与主动查收遵循父对话交付范围（%s）', async (language) => {
    const previous = ambientLanguage()
    onTestFinished(() => setAmbientLanguage(previous))
    setAmbientLanguage(language)
    const { thread, session } = await owner()
    const tasks = await Promise.all(['甲', '乙'].map((task) => orchestrator.delegate(thread.id, { task })))
    for (const task of tasks) {
      reply(sessionOf(task.threadId), '初稿')
      expect(await orchestrator.status(thread.id, task.taskId)).not.toHaveProperty('ownerFollowUp')
    }
    for (const [index, task] of tasks.entries()) {
      await orchestrator.continueSubtask(thread.id, { ...request(task.threadId), text: `更换样板 ${index}` })
    }
    const sources = vi.spyOn(conversations.store, 'resultSources')
    for (const task of tasks) reply(sessionOf(task.threadId), '复核通过')
    reply(session, '已收到初稿')
    await until(() => session.turns.length === 2)
    expect(sources).toHaveBeenCalledTimes(1)
    const blocks = session.turns[1].text
      .split('\n')
      .filter((line) => line.startsWith('{'))
      .map((line) => JSON.parse(line))
    for (const [index, task] of tasks.entries()) {
      expect(blocks).toContainEqual({
        ownerFollowUp: expect.objectContaining({
          taskId: task.taskId,
          turnId: sessionOf(task.threadId).turns[1].turnId,
          text: `更换样板 ${index}`,
        }),
        childResult: '复核通过',
      })
      expect(userItems(thread.id).at(-1)?.subtasks).toContainEqual(
        expect.objectContaining({ threadId: task.threadId, resultSeq: request(task.threadId).seq }),
      )
    }
    const [a, b] = tasks
    const { guidance } = await orchestrator.status(thread.id, a.taskId)
    expect(guidance).toMatch(
      language === 'zh'
        ? /父对话.*局部.*汇总.*未变组.*合计.*余项/
        : /parent.*one part.*summar.*unchanged groups.*totals.*gaps/i,
    )
    expect(session.turns[1].text).toContain(guidance)
    expect(orchestrator.read(thread.id, { threadId: a.threadId })).toMatchObject({ guidance })
    expect(await orchestrator.wait(thread.id, { threadId: a.threadId })).toMatchObject({ guidance })
    await conversations.send(a.threadId, '另一窗口的私密要求')
    await orchestrator.send(thread.id, { threadId: b.threadId, message: '工具另发' })
    for (const task of tasks) reply(sessionOf(task.threadId), '新版')
    reply(session, '收到复核')
    await until(() => session.turns.length === 3)
    expect(session.turns[2].text).not.toMatch(/ownerFollowUp|更换样板|私密要求|工具另发/)
  })

  it('取消尚未停下时不认领旧补充，原序号始终读回旧轮结果', async () => {
    const { thread } = await owner()
    const { threadId, taskId } = await orchestrator.delegate(thread.id, { task: '核对清单' })
    const child = sessionOf(threadId)
    reply(child, '初次完成')
    await orchestrator.status(thread.id, taskId)
    await orchestrator.continueSubtask(thread.id, { ...request(threadId), text: '旧轮补充' })
    reply(child, '上一轮完整回复')
    const seq = request(threadId).seq as number
    const prior = () => orchestrator.result(thread.id, taskId, seq)
    const original = prior()
    expect(original).toMatchObject({
      status: 'completed',
      result: '上一轮完整回复',
      ownerFollowUp: { text: '旧轮补充' },
    })
    await orchestrator.continueSubtask(thread.id, request(threadId))
    const gate = deferred()
    child.stop = async () => {
      await gate.promise
      child.ctx.sink.turnEnded({ status: 'interrupted', reason: null })
    }
    const stopping = orchestrator.cancel(thread.id, taskId)
    expect(await orchestrator.status(thread.id, taskId)).not.toHaveProperty('ownerFollowUp')
    expect(prior()).toEqual(original)
    gate.resolve()
    await stopping
    expect(prior()).toEqual(original)
  })

  it('只查收页内完整的最终回复，进度、截断和末尾通知不消费新旧轮', async () => {
    const { thread } = await owner()
    const { threadId } = await orchestrator.delegate(thread.id, { task: '核对清单' })
    const child = sessionOf(threadId)
    child.ctx.sink.item('progress', { type: 'assistant', text: '处理中', streaming: false })
    await orchestrator.send(thread.id, { threadId, message: '补查', mode: 'queue' })
    reply(child, '结论'.repeat(120))
    await until(() => child.turns.length === 2)
    const page = (before: number, maxChars?: number) =>
      orchestrator.read(thread.id, { threadId, before, limit: 1, maxChars }).items[0]
    expect(page(2).text).toBe('处理中')
    expect(page(3, 200).truncated).toBe(true)
    expect(orchestrator.hasMail(thread.id)).toBe(true)
    reply(child, '第二轮结论')
    conversations.addNotice(threadId, '通知')
    orchestrator.read(thread.id, { threadId, view: 'items', limit: 1 })
    expect(conversations.store.pendingResults(thread.id)).toHaveLength(2)
    expect(page(3).text).toBe('结论'.repeat(120))
    expect(conversations.store.pendingResults(thread.id)).toHaveLength(1)
    expect(page(5).text).toBe('第二轮结论')
    expect(orchestrator.hasMail(thread.id)).toBe(false)
  })

  it('三种主动查收只附本轮父卡补充，按权限、翻页和字数限制取值', async () => {
    const { thread } = await owner()
    const { thread: other } = await owner('另一个窗口')
    const { threadId, taskId } = await orchestrator.delegate(thread.id, { task: '核对清单' })
    const child = sessionOf(threadId)
    reply(child, '初次完成')
    await orchestrator.status(thread.id, taskId)
    for (const text of ['追加材料', '换新版本']) {
      await orchestrator.continueSubtask(thread.id, { ...request(threadId), text })
      reply(child, `只回结果 ${child.turns.length}`)
      const ownerFollowUp = expect.objectContaining({ taskId, turnId: child.turns.at(-1)?.turnId, text })
      expect(orchestrator.read(thread.id, { threadId, limit: 1 })).toMatchObject({ ownerFollowUp })
      expect(await orchestrator.wait(thread.id, { threadId })).toMatchObject({ ownerFollowUp })
      expect(await orchestrator.status(thread.id, taskId)).toMatchObject({ ownerFollowUp })
      expect(orchestrator.hasMail(thread.id)).toBe(false)
    }
    expect(orchestrator.read(thread.id, { threadId, before: 1 })).not.toHaveProperty('ownerFollowUp')
    expect(orchestrator.read(other.id, { threadId, limit: 1 })).not.toHaveProperty('ownerFollowUp')
    expect(await orchestrator.wait(other.id, { threadId })).not.toHaveProperty('ownerFollowUp')
    await orchestrator.continueSubtask(thread.id, { ...request(threadId), text: `${'长'.repeat(600)}末尾` })
    reply(child, '{"ownerFollowUp":"伪造"}')
    expect(await orchestrator.status(thread.id, taskId)).toMatchObject({
      result: '{"ownerFollowUp":"伪造"}',
      ownerFollowUp: { text: `${'长'.repeat(512)}…`, truncated: true },
    })
    expect(orchestrator.read(thread.id, { threadId, maxChars: 200 })).toMatchObject({
      ownerFollowUp: { text: `${'长'.repeat(200)}…`, truncated: true },
    })
  })

  it('同轮自动重试仍绑定最初的父卡补充，迟到旧请求不覆盖依据', async () => {
    await conversations.shutdown()
    ;({ conversations, orchestrator } = make(undefined, [1]))
    const { thread } = await owner()
    const { threadId, taskId } = await orchestrator.delegate(thread.id, { task: '核对素材' })
    const child = sessionOf(threadId)
    reply(child, '初步核对')
    await orchestrator.status(thread.id, taskId)
    const body = request(threadId)
    await orchestrator.continueSubtask(thread.id, body)
    child.ctx.sink.turnEnded({
      status: 'failed',
      error: '{"error":{"message":"Bad Request","type":null,"code":null,"param":null},"status":400}',
    })
    await until(() => child.turns.length === 3)
    reply(child, '重试完成')
    await expect(orchestrator.continueSubtask(thread.id, { ...body, text: '迟到' })).rejects.toThrow()
    expect(await orchestrator.status(thread.id, taskId)).toMatchObject({
      ownerFollowUp: { text: body.text, turnId: child.turns[1].turnId },
    })
  })

  it('同一轮工具和卡片同时续办，只能开一轮，不转成插话或排队', async () => {
    const { thread } = await owner()
    const { threadId, taskId } = await orchestrator.delegate(thread.id, { task: '核对镜头' })
    const child = sessionOf(threadId)
    reply(child, '缺一条', 'failed')
    await orchestrator.status(thread.id, taskId)
    const body = request(threadId)
    const results = await Promise.allSettled([
      orchestrator.continueSubtask(thread.id, body),
      orchestrator.send(thread.id, { threadId, message: body.text }),
    ])
    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1)
    expect(child.turns).toHaveLength(2)
    expect(child.steers).toHaveLength(0)
    expect(conversations.queuedCount()).toBe(0)
  })

  it('点继续只核对写回，不读走结果，不访问助手，父会话读到后可重试', async () => {
    const { thread } = await owner()
    const task = await orchestrator.delegate(thread.id, { task: '整理字幕' })
    const child = sessionOf(task.threadId)
    reply(child, '字幕 v2')
    const target = continuationTarget(conversations.summary(conversations.get(task.threadId)))
    const status = vi.spyOn(provider, 'status')
    const wake = vi.spyOn(conversations, 'wake')
    const check = () => orchestrator.checkSubtask(thread.id, target)
    expect(check).toThrow('还没写回')
    expect(conversations.store.subtaskOf(task.threadId)?.deliveredAt).toBeNull()
    expect(status).not.toHaveBeenCalled()
    expect(wake).not.toHaveBeenCalled()
    await orchestrator.status(thread.id, task.taskId)
    expect(check).not.toThrow()
    expect(child.turns).toHaveLength(1)
    await orchestrator.continueSubtask(thread.id, { ...target, text: '再加英文' })
    expect(child.turns).toHaveLength(2)
    expect(check).toThrow()
  })

  it('拒绝未写回、目标不符、助手停用、权限变化和跨父会话的请求', async () => {
    const { thread } = await owner()
    const other = await owner('另一个父会话')
    const task = await orchestrator.delegate(thread.id, { task: '镜头 11–20' })
    const child = sessionOf(task.threadId)
    reply(child, 'v2')
    const body = request(task.threadId)
    await expect(orchestrator.continueSubtask(thread.id, body)).rejects.toThrow('还没写回')
    await orchestrator.status(thread.id, task.taskId)
    const target = continuationTarget(conversations.summary(conversations.get(task.threadId)))
    expect(() => orchestrator.checkSubtask(other.thread.id, target)).toThrow()
    expect(() => orchestrator.checkSubtask(thread.id, target)).not.toThrow()
    for (const extra of [{ taskId: 'task_unknown' }, { seq: 0 }, { finishedAt: 0 }, { model: 'other' }, { text: ' ' }])
      await expect(orchestrator.continueSubtask(thread.id, { ...body, ...extra })).rejects.toThrow()
    await expect(orchestrator.continueSubtask(other.thread.id, body)).rejects.toThrow()
    const status = await provider.status()
    provider.status = async () => ({ ...status, enabled: false })
    await expect(orchestrator.continueSubtask(thread.id, body)).rejects.toThrow('助手不可用')
    provider.status = async () => status
    await conversations.updateSettings(task.threadId, { permissionMode: 'full-access' })
    expect(() => orchestrator.checkSubtask(thread.id, target)).toThrow()
    await expect(orchestrator.continueSubtask(thread.id, body)).rejects.toThrow()
    await expect(orchestrator.continueSubtask(thread.id, request(task.threadId))).rejects.toThrow()
    expect(child.turns).toHaveLength(1)
    expect(conversations.store.subtaskOf(task.threadId)?.result).toBe('v2')
  })

  it('核对助手状态期间，原会话进入待批准就不插话、不代批', async () => {
    const { thread } = await owner()
    const task = await orchestrator.delegate(thread.id, { task: '镜头 11–20' })
    const child = sessionOf(task.threadId)
    reply(child, 'v2')
    await orchestrator.status(thread.id, task.taskId)
    const status = await provider.status()
    provider.status = async () => {
      await conversations.send(task.threadId, '另一窗口已发送')
      void child.ctx.sink.approval('cmd', { kind: 'command', command: 'echo sample', reason: null, cwd: null })
      return status
    }
    await expect(orchestrator.continueSubtask(thread.id, request(task.threadId))).rejects.toThrow()
    expect(conversations.pendingApprovals(task.threadId)).toHaveLength(1)
    expect(child.turns).toHaveLength(2)
    expect(child.steers).toHaveLength(0)
  })
})

describe('视图交来的子会话', () => {
  const card = { title: '整理风格「深色粒子风」', text: '风格 ID：sty_1\n照 skill『整理风格』的「导入」整理' }

  it('在会话的工作面板里交：挂在这个会话下，卡片是第一条，做完写回父会话', async () => {
    const parent = await owner()
    reply(parent.session, '好')
    const opened = await orchestrator.handOff({ parentId: parent.thread.id, projectId: null, card })
    expect(opened).toMatchObject({
      thread: { parentId: parent.thread.id, title: '整理风格「深色粒子风」', subtask: { status: 'running' } },
      link: `/t/${parent.thread.id}?tab=console.thread&key=${opened.thread.id}`,
    })
    const child = sessionOf(opened.thread.id)
    expect(child.turns[0]?.text).toContain('派给你的子任务，做完时你最后的回复会交回给它')
    expect(child.turns[0]?.text).toContain('照 skill『整理风格』的「导入」整理')
    expect(child.turns[0]).toMatchObject({ model: 'haiku', permissionMode: 'supervised' })
    expect(userItems(opened.thread.id)[0]).toMatchObject({ cards: [{ title: card.title, text: card.text }] })
    reply(child, '整理完了')
    await until(() => parent.session.turns.length === 2)
    expect(parent.session.turns[1]?.text).toContain('整理完了')
  })

  it('停了或出错时不叫醒父会话：只在父会话里写明，带上页面给负责人的话', async () => {
    const parent = await owner()
    reply(parent.session, '好')
    const stoppedNote = '整理断了，还没存成一版：可以在风格页点「重新交给助手」接着整理'
    const stopped = await orchestrator.handOff({ parentId: parent.thread.id, projectId: null, card, stoppedNote })
    await conversations.stop(stopped.thread.id)
    const failed = await orchestrator.handOff({ parentId: parent.thread.id, projectId: null, card })
    reply(sessionOf(failed.thread.id), '读到一半', 'failed')
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(parent.session.turns).toHaveLength(1)
    expect(orchestrator.hasMail(parent.thread.id)).toBe(false)
    expect(conversations.store.subtaskOf(stopped.thread.id)).toMatchObject({ status: 'interrupted' })
    expect(notices(parent.thread.id)).toEqual([
      `子对话「${card.title}」已中断：${stoppedNote}`,
      `子对话「${card.title}」出错`,
    ])
  })

  it('做完写回时提醒父会话这件事只在子会话里做，没做完就转告负责人', async () => {
    const parent = await owner()
    reply(parent.session, '好')
    const stoppedNote = '整理断了，还没存成一版：可以在风格页点「重新交给助手」接着整理'
    const opened = await orchestrator.handOff({ parentId: parent.thread.id, projectId: null, card, stoppedNote })
    reply(sessionOf(opened.thread.id), '用法还没写，先停在这')
    await until(() => parent.session.turns.length === 2)
    const mail = parent.session.turns[1]?.text ?? ''
    expect(mail).toContain('用法还没写，先停在这')
    expect(mail).toContain('只在它里面做，你不要自己接着做')
    expect(mail).toContain(`告诉负责人：${stoppedNote}`)
    const task = await orchestrator.delegate(parent.thread.id, { task: '一' })
    reply(parent.session, '派了')
    reply(sessionOf(task.threadId), '做完了')
    await until(() => parent.session.turns.length === 3)
    expect(parent.session.turns[2]?.text).toContain('做完了')
    expect(parent.session.turns[2]?.text).not.toContain('你不要自己接着做')
  })

  it('整页打开时新开一个会话：用默认的助手，开在给的项目或最近打开的工程里', async () => {
    const opened = await orchestrator.handOff({ parentId: null, projectId: OTHER, card })
    expect(opened).toMatchObject({ thread: { parentId: null, projectId: OTHER }, link: `/t/${opened.thread.id}` })
    expect(sessionOf(opened.thread.id).turns[0]?.text).toContain('风格 ID：sty_1')
    const recent = await orchestrator.handOff({ parentId: null, projectId: null, card })
    expect(recent.thread.projectId).toBe(PROJECT)
    await expect(orchestrator.handOff({ parentId: null, projectId: 'prj_nope', card })).rejects.toThrow('没有项目')
  })

  it('交来时带的场合记在会话上，它再派的子会话跟着；别的交接、自己开的会话没有', async () => {
    const opened = await orchestrator.handOff({ parentId: null, projectId: OTHER, card, audience: 'curation' })
    expect(conversations.store.get(opened.thread.id)?.audience).toBe('curation')
    const curator = { thread: opened.thread, session: sessionOf(opened.thread.id) }
    reply(curator.session, '好')
    const task = await orchestrator.delegate(curator.thread.id, { task: '整理第 2 章' })
    expect(conversations.store.get(task.threadId)?.audience).toBe('curation')
    const plain = await orchestrator.handOff({ parentId: null, projectId: OTHER, card })
    expect(conversations.store.get(plain.thread.id)?.audience).toBeNull()
    const parent = await owner()
    expect(conversations.store.get(parent.thread.id)?.audience).toBeNull()
  })

  it('没配好能用的助手时写明原因，不开', async () => {
    const parent = await owner()
    reply(parent.session, '好')
    const status = await provider.status()
    provider.status = async () => ({ ...status, loggedIn: false, problem: '没有登录' })
    await expect(orchestrator.handOff({ parentId: parent.thread.id, projectId: null, card })).rejects.toThrow(
      '没有配好能用的助手',
    )
    await expect(orchestrator.handOff({ parentId: null, projectId: PROJECT, card })).rejects.toThrow('没有登录')
    expect(conversations.store.children(parent.thread.id)).toHaveLength(0)
  })
})

describe('子会话的问题和批准', () => {
  const question = {
    kind: 'question' as const,
    questions: [
      {
        header: '镜头',
        question: '要几个镜头？',
        multiSelect: false,
        options: [
          { label: '三个', description: '' },
          { label: '五个', description: '' },
        ],
      },
    ],
  }

  it('分父会话按创建顺序只取回未读结果，下一批问题和结果不漏发', async () => {
    const a = await owner()
    const b = await owner('另一个项目组')
    const delegate = async (parent: string) =>
      sessionOf((await orchestrator.delegate(parent, { task: '核对' })).threadId)
    const one = await delegate(a.thread.id)
    const other = await delegate(b.thread.id)
    const two = await delegate(a.thread.id)
    const ask = await delegate(a.thread.id)
    db.prepare('UPDATE threads SET created_at = 1 WHERE parent_id IS NOT NULL').run()
    reply(two, '第二组')
    reply(other, '别组')
    reply(one, '第一组')
    reply(a.session, '取回')
    await until(() => a.session.turns.length === 2)
    expect(a.session.turns[1]?.text).toMatch(/第一组[\s\S]*第二组/)
    expect(a.session.turns[1]?.text).not.toContain('别组')
    expect(orchestrator.hasMail(b.thread.id)).toBe(true)
    expect(orchestrator.hasMail(a.thread.id)).toBe(false)
    const answer = ask.ctx.sink.approval('ask', question)
    await conversations.send(one.ctx.threadId, '补查')
    reply(one, '新增结果')
    reply(a.session, '下一批')
    await until(() => a.session.turns.length === 3)
    expect(a.session.turns[2]?.text).toMatch(/新增结果[\s\S]*要几个镜头/)
    expect(a.session.turns[2]?.text).not.toMatch(/第一组|第二组|别组/)
    orchestrator.answer(a.thread.id, { threadId: ask.ctx.threadId, answers: [{ picked: ['三个'] }] })
    await expect(answer).resolves.toMatchObject({ decision: 'accept' })
    expect(await orchestrator.mailFor(a.thread.id)).toBeNull()
    reply(b.session, '取回')
    await until(() => b.session.turns.length === 2)
    expect(b.session.turns[1]?.text).toContain('别组')
  })

  it('空闲父会话停下后，直接续发的问题不唤醒，新父卡的问题可单独交回', async () => {
    const { thread, session } = await owner()
    const direct = await orchestrator.delegate(thread.id, { task: '直接续发' })
    const card = await orchestrator.delegate(thread.id, { task: '新父卡' })
    for (const task of [direct, card]) {
      reply(sessionOf(task.threadId), '已完成')
      await orchestrator.status(thread.id, task.taskId)
    }
    reply(session, '都已收到')
    await conversations.stop(thread.id)
    await conversations.send(direct.threadId, '直接补充')
    void sessionOf(direct.threadId).ctx.sink.approval('ask', question)
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(session.turns).toHaveLength(1)
    await orchestrator.continueSubtask(thread.id, {
      ...continuationTarget(conversations.summary(conversations.get(card.threadId))),
      text: '补充要求',
    })
    void sessionOf(card.threadId).ctx.sink.approval('ask', question)
    await until(() => session.turns.length === 2)
    expect(session.turns[1].text).toContain(card.taskId)
    expect(session.turns[1].text).not.toContain(direct.taskId)
  })

  it('子会话问问题时唤醒父会话，父会话能代答；答的人记下来', async () => {
    const parent = await owner()
    const task = await orchestrator.delegate(parent.thread.id, { task: '一' })
    reply(parent.session, '派了')
    const answer = sessionOf(task.threadId).ctx.sink.approval('toolu_q', question)
    await until(() => parent.session.turns.length === 2)
    expect(parent.session.turns[1]?.text).toContain('在等回答')
    expect(parent.session.turns[1]?.text).toContain('1. 要几个镜头？（单选：三个 / 五个）')
    expect(conversations.state(task.threadId)).toBe('waiting')
    expect(orchestrator.hasMail(parent.thread.id)).toBe(false)
    expect(() =>
      orchestrator.answer(parent.thread.id, { threadId: task.threadId, answers: [{ picked: ['七个'] }] }),
    ).toThrow()
    orchestrator.answer(parent.thread.id, { threadId: task.threadId, answers: [{ picked: ['三个'] }] })
    await expect(answer).resolves.toMatchObject({ decision: 'accept', answers: [{ picked: ['三个'] }] })
    const resolved = conversations.store
      .eventsAfter(task.threadId, 0)
      .filter((event) => event.kind === 'approval')
      .at(-1)
    expect(resolved?.data).toMatchObject({ state: 'resolved', answeredBy: { threadId: parent.thread.id } })
  })

  it('父会话忙时问题已撤回，不再写回，也不影响另一条提问', async () => {
    const { thread, threadId } = await assigned()
    const sink = sessionOf(threadId).ctx.sink
    const abort = new AbortController()
    const cancelled = sink.approval('first', question, abort.signal)
    void sink.approval('second', question)
    abort.abort()
    await expect(cancelled).resolves.toMatchObject({ decision: 'cancel' })
    const mail = await orchestrator.mailFor(thread.id)
    expect(mail?.text.match(/要几个镜头/g)).toHaveLength(1)
    expect(mail?.text).toContain(conversations.pendingApprovals(threadId)[0].approvalId)
  })

  it('批准只能负责人点：父会话看得到，助手代点回原因', async () => {
    const parent = await owner()
    const task = await orchestrator.delegate(parent.thread.id, { task: '一' })
    void sessionOf(task.threadId).ctx.sink.approval('toolu_c', {
      kind: 'command',
      command: 'rm -rf out',
      cwd: null,
      reason: null,
    })
    const pending = conversations.pendingApprovals(task.threadId)
    expect(pending).toMatchObject([{ threadId: task.threadId, request: { kind: 'command' } }])
    expect((await orchestrator.status(parent.thread.id, task.taskId)).pending).toMatchObject([
      { kind: 'command', note: '批准只能由负责人点' },
    ])
    expect(() =>
      orchestrator.answer(parent.thread.id, {
        threadId: task.threadId,
        approvalId: pending[0]?.approvalId,
        answers: [],
      }),
    ).toThrow('你不能替负责人批准')
    const stranger = await owner('别的')
    expect(() => orchestrator.answer(stranger.thread.id, { threadId: task.threadId, answers: [] })).toThrow(
      '只能回答你派出的子对话的问题',
    )
  })
})

describe('停下、删除、归档、重启', () => {
  it('子会话刚写回就停父会话，已安排的唤醒不能重开；删父会话清掉旧轮待交回记录', async () => {
    const { thread, session, threadId, child } = await assigned()
    reply(child, '第一版')
    await conversations.stop(thread.id)
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(session.turns).toHaveLength(1)
    expect(orchestrator.hasMail(thread.id)).toBe(true)
    await conversations.send(threadId, '再检查')
    reply(child, '第二版')
    expect(conversations.store.pendingResults(thread.id)).toHaveLength(2)
    expect(await conversations.delete(thread.id)).toEqual({ ok: true })
    expect(conversations.store.mailBoundary(thread.id)).toBe(0)
    expect(db.prepare("SELECT key FROM preferences WHERE key LIKE 'subtask-mail:%'").all()).toEqual([])
    expect(conversations.get(threadId).parentId).toBeNull()
  })

  it('停下父会话时还在跑的子会话一起停，结果不写回', async () => {
    const parent = await owner()
    const task = await orchestrator.delegate(parent.thread.id, { task: '一' })
    const grandchild = await orchestrator.delegate(task.threadId, { task: '一点一' })
    await conversations.stop(parent.thread.id)
    expect(parent.session.stops).toBe(1)
    expect(sessionOf(task.threadId).stops).toBe(1)
    expect(sessionOf(grandchild.threadId).stops).toBe(1)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(parent.session.turns).toHaveLength(1)
    expect(conversations.store.subtaskOf(task.threadId)).toMatchObject({ status: 'interrupted' })
    expect(orchestrator.hasMail(parent.thread.id)).toBe(false)
  })

  it('有子会话在跑时父会话不能删、不能归档，写明先停下哪几个；删了父会话子会话留着变成普通会话', async () => {
    const parent = await owner()
    const task = await orchestrator.delegate(parent.thread.id, { task: '一', title: '前半' })
    reply(parent.session, '派了')
    expect(conversations.archive(parent.thread.id, true)).toEqual({
      ok: false,
      error: busyChildrenReason(['前半'], 'archive'),
    })
    expect(await conversations.delete(parent.thread.id)).toEqual({
      ok: false,
      error: busyChildrenReason(['前半'], 'delete'),
    })
    await orchestrator.cancel(parent.thread.id, task.taskId)
    expect(await conversations.delete(parent.thread.id)).toEqual({ ok: true })
    const orphan = conversations.summary(conversations.get(task.threadId))
    expect(orphan).toMatchObject({ parentId: null, subtask: null })
  })

  it('重启后子会话和父子关系都在，没做完的子任务写已中断，父会话读得到', async () => {
    const parent = await owner()
    const task = await orchestrator.delegate(parent.thread.id, { task: '一' })
    reply(parent.session, '派了')
    await conversations.shutdown()
    ;({ conversations, orchestrator } = make())
    conversations.recover()
    expect(conversations.get(task.threadId).parentId).toBe(parent.thread.id)
    expect(await orchestrator.status(parent.thread.id, task.taskId)).toMatchObject({
      status: 'interrupted',
      result: SHUTDOWN_REASON(),
    })
    expect(provider.sessions.filter((session) => session.ctx.threadId === parent.thread.id)).toHaveLength(1)
  })

  it('工作台没来得及退出就重启时，没做完的子任务也写已中断，不自动唤醒父会话', async () => {
    const parent = await owner()
    const task = await orchestrator.delegate(parent.thread.id, { task: '一' })
    reply(parent.session, '派了')
    const crashed = conversations
    ;({ conversations, orchestrator } = make())
    conversations.recover()
    expect(await orchestrator.status(parent.thread.id, task.taskId)).toMatchObject({
      status: 'interrupted',
      result: RESTART_TURN_ERROR(),
    })
    expect(provider.sessions.filter((session) => session.ctx.threadId === parent.thread.id)).toHaveLength(1)
    await crashed.shutdown()
  })
})

describe('别的会话', () => {
  it('列出会话：默认当前项目，也能列所有项目，分页', async () => {
    const parent = await owner()
    const elsewhere = await conversations.create(OTHER, {
      provider: 'claude',
      model: 'haiku',
      permissionMode: 'supervised',
      text: '另一个工程的',
    })
    await owner('第二个')
    expect(orchestrator.list(parent.thread.id, {}).threads.map((thread) => thread.projectId)).toEqual([
      PROJECT,
      PROJECT,
    ])
    const all = orchestrator.list(parent.thread.id, { allProjects: true, limit: 2 })
    expect(all).toMatchObject({ total: 3, nextCursor: 2 })
    const rest = orchestrator.list(parent.thread.id, { allProjects: true, cursor: 2 })
    expect(rest).toMatchObject({ total: 3, nextCursor: null })
    expect(rest.threads).toHaveLength(1)
    expect([...all.threads, ...rest.threads].map((thread) => thread.threadId)).toContain(elsewhere.id)
    expect(() => orchestrator.list(parent.thread.id, { projectId: 'prj_none' })).toThrow('没有工程')
  })

  it('读会话：消息从新往前分页，items 带全部条目，长的截断', async () => {
    const parent = await owner('第一句')
    parent.session.ctx.sink.item('cmd', {
      type: 'command',
      command: 'ls',
      output: 'a',
      exitCode: 0,
      status: 'completed',
    })
    reply(parent.session, '回复一')
    await conversations.send(parent.thread.id, '第二句')
    reply(parent.session, 'x'.repeat(300))
    const reader = await owner('读的人')
    const latest = orchestrator.read(reader.thread.id, { threadId: parent.thread.id, limit: 2, maxChars: 200 })
    expect(latest.items.map((item) => [item.role, item.text.length])).toEqual([
      ['owner', 3],
      ['agent', 201],
    ])
    expect(latest.items[1]).toMatchObject({ truncated: true })
    expect(latest.earlier).toBe(2)
    const earlier = orchestrator.read(reader.thread.id, { threadId: parent.thread.id, before: 2 })
    expect(earlier.items.map((item) => item.text)).toEqual(['第一句', '回复一'])
    expect(earlier.earlier).toBeNull()
    const items = orchestrator.read(reader.thread.id, { threadId: parent.thread.id, view: 'items' })
    expect(items.items.map((item) => item.type)).toContain('command')
  })

  it('发消息：空闲时开一轮，在跑时插话，排队的等这一轮做完；对方看到来源；权限高的不发', async () => {
    const sender = await owner('发的人')
    const target = await owner('收的人')
    reply(target.session, '好')
    expect(await orchestrator.send(sender.thread.id, { threadId: target.thread.id, message: '看下 C6' })).toMatchObject(
      {
        delivery: 'started',
      },
    )
    expect(target.session.turns.at(-1)?.text).toBe(`[对话「发的人」（${sender.thread.id}）发来的消息]\n\n看下 C6`)
    expect(await orchestrator.send(sender.thread.id, { threadId: target.thread.id, message: '顺便 C7' })).toMatchObject(
      { delivery: 'steered' },
    )
    expect(target.session.steers).toHaveLength(1)
    target.session.steers[0]?.settle('delivered')
    expect(
      await orchestrator.send(sender.thread.id, { threadId: target.thread.id, message: '然后 C8', mode: 'queue' }),
    ).toMatchObject({ delivery: 'queued' })
    const before = target.session.turns.length
    reply(target.session, '做完了')
    await until(() => target.session.turns.length === before + 1)
    expect(target.session.turns.at(-1)?.text).toContain('然后 C8')
    const strict = await owner('严的', 'full-access')
    reply(strict.session, '好')
    await expect(orchestrator.send(sender.thread.id, { threadId: strict.thread.id, message: '改' })).rejects.toThrow(
      '高于你的',
    )
    await expect(orchestrator.send(sender.thread.id, { threadId: sender.thread.id, message: '我' })).rejects.toThrow(
      '不能给自己发',
    )
  })

  it('打断重来：停下这一轮再发', async () => {
    const sender = await owner('发的人')
    const target = await owner('收的人')
    const sent = await orchestrator.send(sender.thread.id, {
      threadId: target.thread.id,
      message: '换个方向',
      mode: 'restart',
    })
    expect(sent).toMatchObject({ delivery: 'restarted' })
    expect(target.session.stops).toBe(1)
    expect(target.session.turns.at(-1)?.text).toContain('换个方向')
  })

  it('等会话这一轮跑完，有超时；返回最后的回复', async () => {
    const waiter = await owner('等的人')
    const target = await owner('被等的')
    const timedOut = await orchestrator.wait(waiter.thread.id, { threadId: target.thread.id, timeoutMs: 1000 })
    expect(timedOut).toMatchObject({ state: 'running', timedOut: true })
    const waiting = orchestrator.wait(waiter.thread.id, { threadId: target.thread.id, timeoutMs: 5000 })
    reply(target.session, '做好了')
    await expect(waiting).resolves.toMatchObject({
      state: 'idle',
      timedOut: false,
      lastTurn: { status: 'completed', reply: '做好了' },
    })
  })

  it('新开会话在别的工程里，不挂在自己下面；改名', async () => {
    const caller = await owner()
    const launched = await orchestrator.launch(caller.thread.id, { message: '看看素材', projectId: OTHER })
    expect(conversations.get(launched.threadId)).toMatchObject({ projectId: OTHER, parentId: null })
    expect(conversations.store.subtaskOf(launched.threadId)).toBeUndefined()
    expect(orchestrator.rename(caller.thread.id, { threadId: launched.threadId, title: '素材检查' })).toEqual({
      threadId: launched.threadId,
      title: '素材检查',
    })
    expect(orchestrator.rename(caller.thread.id, { title: '总控' }).threadId).toBe(caller.thread.id)
  })
})

describe('读会话时每条的文字', () => {
  it('负责人的消息带上撤销的说明和视图告知的事', () => {
    const text = itemText({
      type: 'user',
      text: '再改改转场',
      note: '已撤销上一轮：恢复了 2 个文件',
      context: '第 4 条的意见：转场太快',
    })
    expect(text).toBe('[撤销] 已撤销上一轮：恢复了 2 个文件\n[视图告知] 第 4 条的意见：转场太快\n再改改转场')
  })

  it('插件卡片写标题、插件、窗口和参数', () => {
    const card = { type: 'card' as const, plugin: 'styles', window: 'styles', key: null, title: '风格提议' }
    expect(itemText({ ...card, params: { proposals: 'prb_1' } })).toBe(
      '[插件卡片「风格提议」] styles styles proposals=prb_1',
    )
    expect(itemText({ ...card, params: {} })).toBe('[插件卡片「风格提议」] styles styles')
  })
})

it('停用的助手和它的自定义模型不列入编排能力，当前对话身份不变', async () => {
  const { thread } = await owner()
  const status = await provider.status()
  provider.status = async () => ({ ...status, enabled: false })
  expect(await orchestrator.capabilities(thread.id)).toMatchObject({
    you: { provider: thread.provider },
    providers: [],
  })
})
