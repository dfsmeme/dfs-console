import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ProjectSummary, ThreadEvent } from '../../shared/api.ts'
import { busyChildrenReason } from '../../shared/thread-actions.ts'
import { type Database, openDataDir } from '../db.ts'
import { EventHub } from '../events.ts'
import { FakeProvider, type FakeSession, tempDir, until } from '../testing.ts'
import { Conversations, RESTART_TURN_ERROR, SHUTDOWN_REASON } from '../threads/conversations.ts'
import { DELEGATE_TASK, toolsFor } from './mcp.ts'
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

function make() {
  const made = new Conversations({
    db,
    hub: new EventHub(),
    providers: [provider],
    projects: { resolve: (id: string) => ({ id, name: 'video', path: 'video', dir: `/work/${id}` }) as never },
  })
  const made2 = new Orchestrator({
    conversations: made,
    projects: { list: projectList },
    providers: async () => [await provider.status()],
    customModels: () => [{ id: 'sonnet', name: 'Sonnet' }],
  })
  made.orchestration = made2
  return { conversations: made, orchestrator: made2 }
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

describe('派子任务', () => {
  it('子会话只拿到任务文字和来源，用父会话的助手、模型、权限，挂在父会话下', async () => {
    const parent = await owner()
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

  it('出错的子任务带上错误；子会话再开一轮做完会再写回', async () => {
    const parent = await owner()
    const task = await orchestrator.delegate(parent.thread.id, { task: '一' })
    reply(parent.session, '派了')
    reply(sessionOf(task.threadId), '做了一半', 'failed')
    await until(() => parent.session.turns.length === 2)
    expect(parent.session.turns[1]?.text).toContain('出错：\n做了一半\n\n出错：模型出错')
    reply(parent.session, '让它再试')
    await orchestrator.send(parent.thread.id, { threadId: task.threadId, message: '再试一次' })
    expect(conversations.store.subtaskOf(task.threadId)?.status).toBe('running')
    reply(sessionOf(task.threadId), '好了')
    await until(() => parent.session.turns.length === 3)
    expect(parent.session.turns[2]?.text).toContain('已完成：\n好了')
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

  it('子会话问问题时唤醒父会话，父会话能代答；答的人记下来', async () => {
    const parent = await owner()
    const task = await orchestrator.delegate(parent.thread.id, { task: '一' })
    reply(parent.session, '派了')
    const answer = sessionOf(task.threadId).ctx.sink.approval('toolu_q', question)
    await until(() => parent.session.turns.length === 2)
    expect(parent.session.turns[1]?.text).toContain('在等回答')
    expect(parent.session.turns[1]?.text).toContain('1. 要几个镜头？（单选：三个 / 五个）')
    expect(conversations.state(task.threadId)).toBe('waiting')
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
