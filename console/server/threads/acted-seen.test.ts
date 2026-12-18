import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ThreadEvent } from '../../shared/api.ts'
import { threadAttention } from '../../shared/thread-attention.ts'
import { ruleTitle } from '../../shared/thread-title-rule.ts'
import { type Database, openDatabase, openDataDir } from '../db.ts'
import { EventHub } from '../events.ts'
import { FakeProvider, type FakeSession, tempDir } from '../testing.ts'
import { Conversations } from './conversations.ts'
import { ThreadStore } from './store.ts'

const PROJECT = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'

let db: Database
let data: ReturnType<typeof tempDir>
let provider: FakeProvider
let conversations: Conversations
let clock = 1_000

beforeEach(() => {
  data = tempDir()
  db = openDataDir(data.dir)
  provider = new FakeProvider()
  clock = 1_000
  conversations = new Conversations({
    db,
    hub: new EventHub(),
    providers: [provider],
    now: () => clock,
    projects: { resolve: (id: string) => ({ id, name: 'video', path: 'video', dir: '/work/video' }) as never },
  })
})

afterEach(async () => {
  await conversations.shutdown()
  db.close()
  data.remove()
})

async function newThread(text = '把 C6 的标注改小') {
  const thread = await conversations.create(PROJECT, {
    provider: 'claude',
    model: 'haiku',
    permissionMode: 'supervised',
    text,
  })
  return { thread, session: provider.sessions.at(-1) as FakeSession }
}

function summary(threadId: string) {
  return conversations.summary(conversations.get(threadId))
}

describe('规则清理的标题', () => {
  it('网址换成站点名挪到句尾，@文件换成文件名，去掉开头的请、帮我、使用', () => {
    expect(ruleTitle('参考 https://www.motionsites.ai/hero?x=1 做开场', '新对话')).toBe('参考 做开场 · motionsites.ai')
    expect(ruleTitle('https://motionsites.ai/a', '新对话')).toBe('motionsites.ai')
    expect(ruleTitle('使用@录音/口播1.m4a 出字幕', '新对话')).toBe('口播1 出字幕')
    expect(ruleTitle('请帮我把投流改小。顺便看看', '新对话')).toBe('把投流改小')
    expect(ruleTitle('用 @a/b.mp4 剪一版', '新对话')).toBe('b 剪一版')
    expect(ruleTitle('用户反馈太多', '新对话')).toBe('用户反馈太多')
    expect(ruleTitle('请', '新对话')).toBe('请')
    expect(ruleTitle('  ', '新对话')).toBe('新对话')
  })

  it('新会话的标题记来源是规则，改名记负责人，编排者开的给了标题记助手', async () => {
    const { thread } = await newThread('帮我看看 https://example.com/x')
    expect(thread).toMatchObject({ title: '看看 · example.com', titleSource: 'rule' })
    expect(conversations.rename(thread.id, '开场')).toMatchObject({ title: '开场', titleSource: 'owner' })
    expect(conversations.rename(thread.id, '总控', 'agent').titleSource).toBe('agent')
  })
})

describe('负责人最后动它的时间', () => {
  it('新建、发消息、插话、回答提问、取消归档时改；一轮结束、出错、批准、撤销、改名、置顶不改', async () => {
    const { thread, session } = await newThread()
    expect(thread.actedAt).toBe(1_000)
    clock = 2_000
    session.ctx.sink.turnEnded({ status: 'completed' })
    expect(summary(thread.id)).toMatchObject({ actedAt: 1_000, updatedAt: 2_000 })
    clock = 3_000
    conversations.rename(thread.id, '改名')
    conversations.pin(thread.id, true)
    expect(summary(thread.id).actedAt).toBe(1_000)
    await conversations.send(thread.id, '第二句')
    expect(summary(thread.id).actedAt).toBe(3_000)
    clock = 4_000
    const approval = session.ctx.sink.approval(null, { kind: 'tool', name: 'WebFetch', input: '{}', reason: null })
    const pending = conversations.store.eventsAfter(thread.id, 0).at(-1) as Extract<ThreadEvent, { kind: 'approval' }>
    conversations.respond(pending.itemId, { decision: 'accept', feedback: null })
    await approval
    expect(summary(thread.id).actedAt).toBe(3_000)
    clock = 5_000
    const question = session.ctx.sink.approval('toolu_q', {
      kind: 'question',
      questions: [
        { header: '风格', question: '哪种？', multiSelect: false, options: [{ label: '蓝', description: '' }] },
      ],
    })
    const asked = conversations.store.eventsAfter(thread.id, 0).at(-1) as Extract<ThreadEvent, { kind: 'approval' }>
    conversations.respond(asked.itemId, {
      decision: 'accept',
      feedback: null,
      answers: [{ picked: ['蓝'], other: null, note: null }],
    })
    await question
    expect(summary(thread.id).actedAt).toBe(5_000)
    clock = 6_000
    session.ctx.sink.turnEnded({ status: 'failed', error: 'boom' })
    expect(summary(thread.id).actedAt).toBe(5_000)
    conversations.archive(thread.id, true)
    clock = 7_000
    conversations.archive(thread.id, false)
    expect(summary(thread.id).actedAt).toBe(7_000)
  })
})

describe('最后一轮和看过', () => {
  it('最后一轮怎么结束的跟着事件更新；看过记服务端，标为未看退回这一轮结束之前', async () => {
    const { thread, session } = await newThread()
    expect(summary(thread.id).lastTurn).toBeNull()
    clock = 2_000
    session.ctx.sink.turnEnded({ status: 'completed' })
    expect(summary(thread.id)).toMatchObject({ lastTurn: { outcome: 'completed', endedAt: 2_000 }, seenAt: null })
    clock = 3_000
    expect(conversations.seen(thread.id)).toMatchObject({ ok: true, thread: { seenAt: 3_000 } })
    expect(conversations.seen(thread.id, true)).toMatchObject({ ok: true, thread: { seenAt: 1_999 } })
    await conversations.send(thread.id, '再来')
    clock = 4_000
    session.ctx.sink.turnEnded({ status: 'failed', error: '额度用完' })
    expect(summary(thread.id).lastTurn).toMatchObject({ outcome: 'failed', endedAt: 4_000, error: '额度用完' })
    await conversations.send(thread.id, '停')
    await conversations.stop(thread.id)
    expect(summary(thread.id).lastTurn?.outcome).toBe('stopped')
    expect(conversations.seen('thr_missing')).toMatchObject({ ok: false })
  })

  it('出错的点"知道了"记在服务端，下一轮再出错又算', async () => {
    const { thread, session } = await newThread()
    clock = 2_000
    session.ctx.sink.turnEnded({ status: 'failed', error: '额度用完' })
    expect(threadAttention(summary(thread.id), clock)).toBe('failed')
    clock = 3_000
    expect(conversations.dismiss(thread.id)).toMatchObject({ ok: true, thread: { attentionDismissedAt: 3_000 } })
    expect(threadAttention(summary(thread.id), clock)).toBeNull()
    await conversations.send(thread.id, '再来')
    clock = 4_000
    session.ctx.sink.turnEnded({ status: 'failed', error: '又停了' })
    expect(threadAttention(summary(thread.id), clock)).toBe('failed')
    expect(conversations.dismiss('thr_missing')).toMatchObject({ ok: false })
  })

  it('重开工作台后从事件里读回最后一轮', async () => {
    const { thread, session } = await newThread()
    clock = 2_000
    session.ctx.sink.turnEnded({ status: 'completed' })
    const fresh = new ThreadStore(db)
    expect(fresh.lastTurn(thread.id)).toEqual({ seq: 3, outcome: 'completed', endedAt: 2_000 })
  })
})

describe('旧库升级', () => {
  it('补上负责人动作时间（等于更新时间）、标题来源记负责人，建看过的表', () => {
    const tmp = tempDir()
    const path = join(tmp.dir, 'console.db')
    const old = new DatabaseSync(path)
    old.exec(
      'CREATE TABLE threads (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, provider TEXT NOT NULL, model TEXT NOT NULL, permission_mode TEXT NOT NULL, provider_session_id TEXT, title TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)',
    )
    old.exec("INSERT INTO threads VALUES ('thr_old', 'prj', 'codex', 'gpt-mini', 'supervised', NULL, '旧的', 1, 42)")
    old.close()
    const upgraded = openDatabase(path)
    const store = new ThreadStore(upgraded)
    expect(store.get('thr_old')).toMatchObject({ actedAt: 42, titleSource: 'owner', attentionDismissedAt: null })
    store.setSeen('thr_old', 50)
    expect(store.seenAt('thr_old')).toBe(50)
    upgraded.close()
    tmp.remove()
  })
})
