import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type ConsoleEvent, type PickInfo, THREAD_TITLE_MAX, type ThreadEvent } from '../../shared/api.ts'
import { timecode } from '../../shared/timecode.ts'
import type { ApprovalAnswer } from '../agents/types.ts'
import { type Database, openDataDir } from '../db.ts'
import { deferred } from '../deferred.ts'
import { EventHub } from '../events.ts'
import { MediaStore } from '../media.ts'
import { FakeProvider, type FakeSession, tempDir, until } from '../testing.ts'
import {
  Conversations,
  CREATED_GRACE_MS,
  displayItem,
  displayRequest,
  EMPTY_MESSAGE,
  EMPTY_TITLE_MESSAGE,
  IMAGE_TYPE_MESSAGE,
  providerDisabledMessage,
  RESTART_APPROVAL_NOTICE,
  RESTART_TURN_ERROR,
  STEER_BUSY_MESSAGE,
  TEXT_FLUSH_MS,
  ThreadError,
  TURN_BUSY_MESSAGE,
} from './conversations.ts'
import { pickPrompt } from './pick-prompt.ts'
import { canSuggest, cleanPrediction, suggestedStep } from './prediction.ts'

const PROJECT = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'

let db: Database
let data: ReturnType<typeof tempDir>
let hub: EventHub
let hubEvents: ConsoleEvent[]
let provider: FakeProvider
let conversations: Conversations
let stopped: string[]

function make(now?: () => number, predictions?: () => boolean) {
  return new Conversations({
    now,
    predictions,
    db,
    hub,
    providers: [provider],
    media: new MediaStore(`${data.dir}/media`),
    projects: { resolve: (id: string) => ({ id, name: 'video', path: 'video', dir: '/work/video' }) as never },
    onStop: (threadId) => stopped.push(threadId),
  })
}

beforeEach(() => {
  data = tempDir()
  db = openDataDir(data.dir)
  hub = new EventHub()
  hubEvents = []
  hub.subscribe((event) => hubEvents.push(event))
  provider = new FakeProvider()
  stopped = []
  conversations = make()
})

afterEach(async () => {
  vi.useRealTimers()
  await conversations.shutdown()
  db.close()
  data.remove()
})

function events(threadId: string) {
  return conversations.store.eventsAfter(threadId, 0)
}

async function newThread(text = '把 C6 的标注改小') {
  const thread = await conversations.create(PROJECT, {
    provider: 'claude',
    model: 'haiku',
    permissionMode: 'supervised',
    text,
  })
  return { thread, session: provider.sessions.at(-1) as FakeSession }
}

describe('下一句建议', () => {
  it('只从末句取明确的动作，不取外部指令、授权或发布', () => {
    const local = (message: string) => (reply: string) =>
      canSuggest(message) && canSuggest(reply) ? cleanPrediction(suggestedStep(reply), message) : null
    const zh = local('整理口播')
    const en = local('Draft an intro')
    expect(zh('开场已整理。我可以再把前十秒拆成三个分镜。')).toBe('把前十秒拆成三个分镜')
    expect(en('The intro is ready. I can also draft a shot list.')).toBe('Draft a shot list')
    expect(local('先到这里，不用继续了')('下一步我可以写分镜。')).toBeNull()
    expect(local('先整理这段口播，不要继续。')('我可以把前十秒拆成三个分镜。')).toBeNull()
    expect(local('I am done.')('I can draft a shot list.')).toBeNull()
    expect(local('Stop here, thanks.')('Next, I can draft a shot list.')).toBeNull()
    for (const sample of [
      'NO_PREDICTION',
      'Continue',
      'I can write a script.',
      'Send the script',
      'Draft a shot list. Then edit it.',
    ])
      expect(cleanPrediction(sample, 'Draft an intro')).toBeNull()
    expect(zh('开场口播已整理。要不要我把前十秒拆成三个分镜？')).toBe('把前十秒拆成三个分镜')
    expect(en('The intro is ready. Next, I can draft a shot list.')).toBe('Draft a shot list')
    for (const reply of [
      '已完成。',
      '我可以把前十秒拆成三个分镜，也可以写标题。',
      '> 下一步我可以写口播。',
      '原文：\n下一步我可以写口播。',
      '下一步我可以把视频发布到平台。',
      '下一步我可以把素材删除。',
      '下一步我可以把授权交给插件。',
    ])
      expect(zh(reply)).toBeNull()
    for (const reply of [
      'All done.',
      'I can draft a shot list, but I am not sure.',
      'I can draft an intro or write a shot list.',
      '```\nNext, I can write a script.',
      'Would you like me to approve this?',
      'Next, I can draft a post and publish it.',
      'Shall I delete these clips?',
    ])
      expect(en(reply)).toBeNull()
    expect(zh('Next, I can draft a shot list.')).toBeNull()
  })

  it.each(['收到失效通知', '复核失效'])('本机登录的 Codex 只取回复末句，%s后不再复用', async (change) => {
    await conversations.shutdown()
    const localCodex = new FakeProvider()
    Object.assign(provider, { id: 'codex', localCodex, localSelected: true })
    conversations = make(undefined, () => true)
    const thread = await conversations.create(PROJECT, {
      provider: 'codex',
      codexLocal: true,
      model: 'gpt-mini',
      permissionMode: 'supervised',
      text: '整理口播',
    })
    const session = localCodex.sessions[0]
    const predict = vi.fn()
    const predictionCurrent = vi.fn(() => true)
    Object.assign(session, { predict, predictionCurrent })
    session.ctx.sink.item('reply', { type: 'assistant', text: '已整理。需要我拆成三个分镜吗？', streaming: false })
    session.ctx.sink.turnEnded({ status: 'completed' })
    const { turnId } = session.turns[0]
    const request = () => conversations.prediction(thread.id, turnId)
    expect(await request()).toBe('拆成三个分镜')
    session.ctx.sink.predictionInvalidated?.('previous')
    expect(await request()).toBe('拆成三个分镜')
    if (change === '收到失效通知') {
      session.ctx.sink.predictionInvalidated?.(turnId)
      expect(hubEvents.at(-1)).toEqual({ type: 'prediction-cleared', threadId: thread.id, turnId })
    } else predictionCurrent.mockReturnValue(false)
    expect(await request()).toBeNull()
    predictionCurrent.mockReturnValue(true)
    expect(await request()).toBeNull()
    expect(predict).not.toHaveBeenCalled()
  })

  it('两个窗口共用一次建议，新轮开始就丢弃迟到结果，不新增消息', async () => {
    await conversations.shutdown()
    conversations = make(undefined, () => true)
    const { thread, session } = await newThread()
    const result = deferred<string | null>()
    const predict = vi.fn(() => result.promise)
    Object.assign(session, { predict, predictionCurrent: () => true })
    const turn = session.turns[0]
    expect(turn.promptSuggestions).toBe(true)
    expect(await conversations.prediction(thread.id, turn.turnId)).toBeNull()
    session.ctx.sink.item('reply', { type: 'assistant', text: '已改小。', streaming: false })
    session.ctx.sink.turnEnded({ status: 'completed' })
    const before = events(thread.id)
    const requests = [1, 2].map(() => conversations.prediction(thread.id, turn.turnId))
    expect(predict).toHaveBeenCalledTimes(1)
    expect(events(thread.id)).toEqual(before)
    await conversations.send(thread.id, '换个颜色')
    result.resolve('继续改字号')
    expect(await Promise.all(requests)).toEqual([null, null])
    session.ctx.sink.turnEnded({ status: 'interrupted', reason: null })
    expect(await conversations.prediction(thread.id, session.turns[1].turnId)).toBeNull()
    expect(predict).toHaveBeenCalledTimes(1)
    await conversations.send(thread.id, '先到这里，不用继续了')
    expect(session.turns.at(-1)?.promptSuggestions).toBeUndefined()
  })

  it('接近失效才取的建议也在原期限内取消，迟回不复用、不重发', async () => {
    await conversations.shutdown()
    let now = 1000
    conversations = make(
      () => now,
      () => true,
    )
    const { thread, session } = await newThread()
    const late = deferred<string | null>()
    const predict = vi.fn(() => late.promise)
    const cancelPrediction = vi.fn()
    Object.assign(session, { predict, cancelPrediction })
    session.ctx.sink.item('reply', { type: 'assistant', text: '需要我拆成三个分镜吗？', streaming: false })
    session.ctx.sink.turnEnded({ status: 'completed' })
    vi.useFakeTimers()
    now += 14900
    const request = () => conversations.prediction(thread.id, session.turns[0].turnId)
    const first = request()
    await vi.advanceTimersByTimeAsync(100)
    expect(await first).toBeNull()
    expect(cancelPrediction).toHaveBeenCalledOnce()
    late.resolve('拆成三个分镜')
    expect(await request()).toBeNull()
    expect(predict).toHaveBeenCalledOnce()
  })
})

describe('会话', () => {
  it('开轮前读取子任务失败后解除占用，下一条仍能正常发', async () => {
    const { thread, session } = await newThread()
    session.ctx.sink.turnEnded({ status: 'completed' })
    conversations.orchestration = {
      mailFor: async () => {
        throw new Error('mail failed')
      },
      hasMail: () => false,
      turnStarting: vi.fn(),
      turnEnded: vi.fn(),
      scheduleWake: vi.fn(),
    }
    await expect(conversations.send(thread.id, '追加')).rejects.toThrow('mail failed')
    expect(conversations.state(thread.id)).toBe('idle')
    conversations.orchestration = null
    await conversations.send(thread.id, '下一条')
    expect(session.turns).toHaveLength(2)
  })

  it('新建会话：记下用户消息和这一轮开始，助手在项目目录里工作，第一轮用我们分配的会话 ID', async () => {
    const { thread, session } = await newThread()
    expect(thread).toMatchObject({
      projectId: PROJECT,
      provider: 'claude',
      title: '把 C6 的标注改小',
      state: 'running',
    })
    expect(session.ctx).toMatchObject({ cwd: '/work/video', providerSessionId: 'session-1', resume: false })
    expect(session.turns).toEqual([
      {
        turnId: expect.stringMatching(/^turn_/),
        text: '把 C6 的标注改小',
        images: [],
        model: 'haiku',
        permissionMode: 'supervised',
        traits: { effort: null, fast: false, ultracode: false },
        onPreparing: expect.any(Function),
        beforeSend: expect.any(Function),
      },
    ])
    expect(events(thread.id).map((event) => [event.kind, event.data])).toEqual([
      ['item', { type: 'user', text: '把 C6 的标注改小' }],
      ['turn', { type: 'started' }],
    ])
    expect(hubEvents.at(-1)).toMatchObject({ type: 'thread', thread: { id: thread.id, state: 'running' } })
  })

  it('开会话时带上告诉助手视图链接怎么写的说明，写明这个会话的地址', async () => {
    const { thread, session } = await newThread()
    expect(session.ctx.instructions).toContain(`当前对话是 /t/${thread.id}`)
  })

  it('会话按项目分开，按最近更新排，同毫秒内新建的在前', async () => {
    await conversations.shutdown()
    conversations = make(() => 1000)
    const first = await newThread('第一个')
    first.session.ctx.sink.turnEnded({ status: 'completed' })
    const second = await newThread('第二个')
    expect(conversations.list(PROJECT).map((thread) => thread.title)).toEqual(['第二个', '第一个'])
    expect(conversations.list('prj_01ARYZ6S41TSV4RRFFQ69G5FAW')).toEqual([])
    expect(second.thread.id).not.toBe(first.thread.id)
    conversations.store.touch(first.thread.id, 1001)
    expect(conversations.list(PROJECT).map((thread) => thread.title)).toEqual(['第一个', '第二个'])
  })

  it('新会话默认用上次在输入框里的选择，每个 provider 记住自己的模型', async () => {
    await newThread()
    const thread = conversations.list(PROJECT)[0]
    expect(conversations.defaults()).toEqual({
      provider: 'claude',
      permissionMode: 'supervised',
      models: {},
      efforts: {},
    })
    await conversations.updateSettings(thread.id, { permissionMode: 'auto', model: 'opus', effort: 'low' })
    expect(conversations.defaults()).toEqual({
      provider: 'claude',
      permissionMode: 'supervised',
      models: {},
      efforts: {},
    })
    await conversations.updateSettings(thread.id, { permissionMode: 'full-access', model: 'sonnet', remember: true })
    expect(conversations.defaults()).toEqual({
      provider: 'claude',
      permissionMode: 'full-access',
      models: { claude: 'sonnet' },
      efforts: {},
    })
  })

  it('推理强度、快、Ultracode 每个会话各记各的，下一轮按选的发；新会话的推理强度用上次的', async () => {
    const created = await conversations.create(PROJECT, {
      provider: 'claude',
      model: 'opus',
      permissionMode: 'supervised',
      effort: 'xhigh',
      fast: true,
      ultracode: true,
      text: '一',
      remember: true,
    })
    const first = provider.sessions.at(-1) as FakeSession
    expect(created).toMatchObject({ effort: 'xhigh', fast: true, ultracode: true })
    expect(first.turns[0].traits).toEqual({ effort: 'xhigh', fast: true, ultracode: true })
    expect(conversations.defaults().efforts).toEqual({ claude: 'xhigh' })

    const other = await newThread('另一个')
    expect(other.thread).toMatchObject({ effort: null, fast: false, ultracode: false })

    first.ctx.sink.turnEnded({ status: 'completed' })
    const updated = await conversations.updateSettings(created.id, { effort: 'low', fast: false, remember: true })
    expect(updated).toMatchObject({ effort: 'low', fast: false, ultracode: true })
    expect(conversations.defaults().efforts).toEqual({ claude: 'low' })
    await conversations.send(created.id, { text: '二' })
    expect(first.turns[1].traits).toEqual({ effort: 'low', fast: false, ultracode: true })

    await conversations.updateSettings(created.id, { effort: null, remember: true })
    expect(conversations.get(created.id)).toMatchObject({ effort: null })
    expect(conversations.defaults().efforts).toEqual({ claude: 'model' })
    await conversations.updateSettings(created.id, { ultracode: false, remember: true })
    expect(conversations.defaults().efforts).toEqual({ claude: 'model' })
  })

  it('Codex 没有上次选的推理强度时，用 DFS_CONSOLE_CODEX_EFFORT 给的初始档；选过就照选的', async () => {
    await conversations.shutdown()
    conversations = new Conversations({
      db,
      hub,
      providers: [provider],
      projects: { resolve: (id: string) => ({ id, name: 'video', path: 'video', dir: '/work/video' }) as never },
      initialEffort: (id) => (id === 'codex' ? 'low' : null),
    })
    expect(conversations.defaults().efforts).toEqual({ codex: 'low' })
    conversations.rememberDefaults({ provider: 'codex', model: 'gpt-mini', permissionMode: 'supervised', effort: null })
    expect(conversations.defaults().efforts).toEqual({ codex: 'model' })
    conversations.rememberDefaults({
      provider: 'codex',
      model: 'gpt-mini',
      permissionMode: 'supervised',
      effort: 'high',
    })
    expect(conversations.defaults().efforts).toEqual({ codex: 'high' })
  })

  it('助手说在准备（Codex 回填）：发消息不等它准备好就回，准备完接着跑；准备失败记在这一轮上', async () => {
    const { thread, session } = await newThread()
    session.ctx.sink.turnEnded({ status: 'completed' })
    let fail = (_error: Error) => {}
    session.preparing = new Promise<void>((_resolve, reject) => {
      fail = reject
    })
    const sent = await conversations.send(thread.id, '再来')
    expect(sent.delivery).toBe('turn')
    expect(conversations.summary(conversations.get(thread.id)).state).toBe('running')
    fail(Object.assign(new Error('Codex 启动时退出了'), { failure: { kind: 'startup', retryable: false } }))
    await until(() => events(thread.id).find((event) => event.kind === 'turn' && event.data.type === 'failed'))
    const failed = events(thread.id).find((event) => event.kind === 'turn' && event.data.type === 'failed')
    expect(failed?.data).toMatchObject({ error: 'Codex 启动时退出了', failure: { kind: 'startup' } })
  })

  it('一轮没结束不能再发；结束后可以接着发，用 resume 不重新开会话', async () => {
    const { thread, session } = await newThread()
    await expect(conversations.send(thread.id, '再来')).rejects.toBeInstanceOf(ThreadError)
    session.ctx.sink.turnEnded({ status: 'completed' })
    await conversations.send(thread.id, '再来')
    expect(session.turns).toHaveLength(2)
    expect(provider.sessions).toHaveLength(1)
  })

  it('文字增量每 50 毫秒合并一次，事件里是到目前为止的全文；结束时立刻写', async () => {
    const { thread, session } = await newThread()
    const before = events(thread.id).length
    session.ctx.sink.item('msg:text:0', { type: 'assistant', text: '把', streaming: true }, true)
    session.ctx.sink.item('msg:text:0', { type: 'assistant', text: '把标注', streaming: true }, true)
    session.ctx.sink.item('msg:text:0', { type: 'assistant', text: '把标注改小了', streaming: true }, true)
    expect(events(thread.id)).toHaveLength(before)
    await new Promise((resolve) => setTimeout(resolve, TEXT_FLUSH_MS + 30))
    const flushed = events(thread.id).slice(before)
    expect(flushed.map((event) => event.data)).toEqual([{ type: 'assistant', text: '把标注改小了', streaming: true }])
    session.ctx.sink.item('msg:text:0', { type: 'assistant', text: '把标注改小了。', streaming: true }, true)
    session.ctx.sink.item('tool', { type: 'command', command: 'ls', output: '', exitCode: null, status: 'running' })
    const ordered = events(thread.id).slice(before + 1)
    expect(ordered.map((event) => event.itemId)).toEqual(['msg:text:0', 'tool'])
  })

  it('流式文字写完后只留首行和最终版：顺序、旧游标和别的条目不受影响，没写完的都留着', async () => {
    const { thread, session } = await newThread()
    vi.useFakeTimers()
    const { sink } = session.ctx
    const write = (id: string, text: string) => {
      sink.item(id, { type: 'assistant', text, streaming: true }, true)
      vi.advanceTimersByTime(TEXT_FLUSH_MS)
    }
    const command = { type: 'command', command: 'ls', output: '', exitCode: null, status: 'running' } as const
    write('a', '一')
    sink.item('cmd', command)
    for (const output of ['1', '12', '123']) {
      sink.item('cmd', { ...command, output }, true)
      vi.advanceTimersByTime(TEXT_FLUSH_MS)
    }
    for (const text of ['一二', '一二三', '一二三四']) write('a', text)
    write('open', '没')
    write('open', '没写')
    write('open', '没写完')
    const rows = events(thread.id)
    const cursors = rows.map((row) => row.seq)
    const live: ThreadEvent[] = []
    conversations.bus.subscribe(thread.id, (event) => live.push(event))
    sink.item('cmd', { ...command, output: '1234', exitCode: 0, status: 'completed' })
    sink.item('a', { type: 'assistant', text: '一二三四五', streaming: false })
    const kept = events(thread.id)
    const texts = (id: string) =>
      kept.flatMap(({ itemId, data }) =>
        itemId !== id ? [] : 'text' in data ? [data.text] : 'output' in data ? [data.output] : [],
      )
    expect(texts('a')).toEqual(['一', '一二三四五'])
    expect(texts('cmd')).toEqual(['', '1', '1234'])
    expect(texts('open')).toEqual(['没', '没写', '没写完'])
    expect(rows.filter((row) => !['a', 'cmd'].includes(row.itemId))).toEqual(
      kept.filter((row) => !['a', 'cmd'].includes(row.itemId)),
    )
    expect(conversations.store.backlog(thread.id, 0).map((row) => row.itemId)).toEqual(
      expect.arrayContaining(['a', 'cmd', 'open']),
    )
    expect(
      conversations.store
        .threadItems(thread.id)
        .slice(1)
        .map((row) => row.itemId),
    ).toEqual(['a', 'cmd', 'open'])
    for (const seq of cursors) {
      const replayed = conversations.store.backlog(thread.id, seq)
      expect(replayed).toEqual(expect.arrayContaining(live))
      expect(Math.max(...replayed.map((row) => row.seq))).toBe(live.at(-1)?.seq)
    }
  })

  it('退出前没写完的中间行重启后照样能补发，之后也不去清', async () => {
    const { thread, session } = await newThread()
    vi.useFakeTimers()
    for (const text of ['一', '一二', '一二三']) {
      session.ctx.sink.item('a', { type: 'assistant', text, streaming: true }, true)
      vi.advanceTimersByTime(TEXT_FLUSH_MS)
    }
    const rows = events(thread.id)
    const next = make()
    next.recover()
    const { store } = next
    expect(store.eventsAfter(thread.id, 0).slice(0, rows.length)).toEqual(rows)
    expect(store.backlog(thread.id, 0).filter((row) => row.itemId === 'a')).toEqual([rows.at(-1)])
    await next.shutdown()
  })

  it('助手的循环不管有没有浏览器连着都写事件', async () => {
    const { thread, session } = await newThread()
    session.ctx.sink.item('cmd', {
      type: 'command',
      command: 'pnpm tsc',
      output: '',
      exitCode: null,
      status: 'running',
    })
    session.ctx.sink.turnEnded({ status: 'completed' })
    expect(events(thread.id).map((event) => event.kind)).toEqual(['item', 'turn', 'item', 'turn'])
    expect(conversations.summary(conversations.get(thread.id)).state).toBe('idle')
  })
})

describe('批准', () => {
  it('等批准时会话标成等批准；批准后记一条已处理，助手拿到回答', async () => {
    const { thread, session } = await newThread()
    const answer = session.ctx.sink.approval('toolu_1', {
      kind: 'command',
      command: 'rm -rf out',
      cwd: null,
      reason: null,
    })
    const pending = events(thread.id).at(-1) as Extract<ThreadEvent, { kind: 'approval' }>
    expect(pending).toMatchObject({
      kind: 'approval',
      data: { state: 'pending', itemId: 'toolu_1', kind: 'command', command: 'rm -rf out' },
    })
    expect(conversations.summary(conversations.get(thread.id)).state).toBe('waiting')
    expect(hubEvents.at(-1)).toMatchObject({ type: 'thread', thread: { state: 'waiting' } })
    conversations.respond(pending.itemId, { decision: 'decline', feedback: '先备份' })
    await expect(answer).resolves.toEqual({ decision: 'decline', feedback: '先备份' })
    expect(events(thread.id).at(-1)).toMatchObject({
      kind: 'approval',
      itemId: pending.itemId,
      data: { state: 'resolved', decision: 'decline', feedback: '先备份' },
    })
    expect(conversations.summary(conversations.get(thread.id)).state).toBe('running')
    expect(() => conversations.respond(pending.itemId, { decision: 'accept', feedback: null })).toThrow(ThreadError)
  })

  it('问题卡片：回答对不上问题时拒绝、卡片还在；答对了记下回答，助手拿到', async () => {
    const { thread, session } = await newThread()
    const answer = session.ctx.sink.approval('toolu_q', {
      kind: 'question',
      questions: [
        {
          header: '风格',
          question: '用哪种？',
          multiSelect: false,
          options: [
            { label: '科技蓝', description: '' },
            { label: '极简白', description: '' },
          ],
        },
      ],
    })
    const pending = events(thread.id).at(-1) as Extract<ThreadEvent, { kind: 'approval' }>
    expect(conversations.summary(conversations.get(thread.id)).state).toBe('waiting')
    const respond = (answers: ApprovalAnswer['answers']) =>
      conversations.respond(pending.itemId, { decision: 'accept', feedback: null, answers })
    expect(() => respond(undefined)).toThrow(ThreadError)
    expect(() => respond([{ picked: ['霓虹'], other: null, note: null }])).toThrow(ThreadError)
    expect(() => respond([{ picked: ['科技蓝'], other: '都要', note: null }])).toThrow('"风格"只能选一个')
    expect(() => respond([{ picked: [], other: '  ', note: null }])).toThrow('"风格"尚未回答')
    respond([{ picked: ['科技蓝'], other: null, note: ' 字大一点 ' }])
    const answers = [{ picked: ['科技蓝'], other: null, note: '字大一点' }]
    await expect(answer).resolves.toEqual({ decision: 'accept', feedback: null, answers })
    expect(events(thread.id).at(-1)).toMatchObject({
      kind: 'approval',
      itemId: pending.itemId,
      data: { state: 'resolved', decision: 'accept', answers },
    })
  })

  it('停止时等批准的请求按取消处理，这一轮记成被停止', async () => {
    const { thread, session } = await newThread()
    const answer = session.ctx.sink.approval(null, { kind: 'tool', name: 'WebFetch', input: '{}', reason: null })
    await conversations.stop(thread.id)
    await expect(answer).resolves.toEqual<ApprovalAnswer>({ decision: 'cancel', feedback: null })
    expect(session.stops).toBe(1)
    expect(stopped).toEqual([thread.id])
    await conversations.stop(thread.id)
    expect(stopped).toEqual([thread.id])
    expect(
      events(thread.id)
        .slice(-2)
        .map((event) => event.data),
    ).toEqual([
      { state: 'resolved', decision: 'cancel', feedback: null },
      { type: 'interrupted', reason: null },
    ])
  })

  it('适配器撤回请求（signal 中止）时按取消记下', async () => {
    const { thread, session } = await newThread()
    const abort = new AbortController()
    const answer = session.ctx.sink.approval(
      null,
      { kind: 'command', command: 'ls', cwd: null, reason: null },
      abort.signal,
    )
    abort.abort()
    await expect(answer).resolves.toMatchObject({ decision: 'cancel' })
    expect(events(thread.id).at(-1)?.data).toMatchObject({ state: 'resolved', decision: 'cancel' })
  })

  it('改权限模式和模型立即交给适配器', async () => {
    const { thread, session } = await newThread()
    const updated = await conversations.updateSettings(thread.id, { permissionMode: 'auto' })
    expect(updated.permissionMode).toBe('auto')
    expect(session.modes).toEqual(['auto'])
    await conversations.updateSettings(thread.id, { model: 'sonnet' })
    expect(session.models).toEqual(['sonnet'])
  })
})

describe('显示', () => {
  it('项目目录里的路径显示成相对路径，命令在项目目录里跑时不再重复写目录', () => {
    expect(
      displayItem(
        {
          type: 'file_change',
          changes: [{ path: '/work/video/remotion/src/a.tsx', kind: 'update', diff: null }],
          status: 'running',
        },
        '/work/video',
      ),
    ).toMatchObject({ changes: [{ path: 'remotion/src/a.tsx' }] })
    expect(
      displayItem({ type: 'file_read', tool: 'Read', target: '/etc/hosts', status: 'completed' }, '/work/video'),
    ).toMatchObject({
      target: '/etc/hosts',
    })
    expect(
      displayRequest({ kind: 'command', command: 'ls', cwd: '/work/video', reason: null }, '/work/video'),
    ).toMatchObject({ cwd: null })
  })
})

describe('工具的名字和对象', () => {
  it('落库前补进插件给的中文名和这次调用的对象，对不上的不补', async () => {
    conversations = new Conversations({
      db,
      hub,
      providers: [provider],
      media: new MediaStore(`${data.dir}/media`),
      projects: { resolve: (id: string) => ({ id, name: 'video', path: 'video', dir: '/work/video' }) as never },
      tools: {
        serversFor: () => [],
        toolTitle: (name) => (name === 'editor/add_asset' ? '把素材加进项目' : null),
        toolSubject: (_thread, name, input) =>
          name === 'editor/add_asset' && input.includes('ast_1') ? 'a.wav' : null,
      },
    })
    const { thread, session } = await newThread()
    const tool = (input: string) =>
      ({ type: 'tool', name: 'editor/add_asset', input, output: '', status: 'completed' }) as const
    session.ctx.sink.item('t:1', tool('{"asset_id":"ast_1"}'), false)
    session.ctx.sink.item('t:2', tool('{"asset_id":"ast_2"}'), false)
    const items = events(thread.id).flatMap((event) =>
      event.kind === 'item' && event.data.type === 'tool' ? [event.data] : [],
    )
    expect(items.map((item) => [item.title, item.subject])).toEqual([
      ['把素材加进项目', 'a.wav'],
      ['把素材加进项目', undefined],
    ])
  })
})

describe('服务重启', () => {
  it('没处理的批准作废并在会话里说明，没结束的一轮记成失败，之后用 resume 续上', async () => {
    const { thread, session } = await newThread()
    void session.ctx.sink.approval('toolu_1', { kind: 'command', command: 'rm x', cwd: null, reason: null })
    const restarted = make()
    restarted.recover()
    const tail = events(thread.id).slice(-3)
    expect(tail.map((event) => event.data)).toEqual([
      { state: 'resolved', decision: 'expired', feedback: null },
      { type: 'notice', tone: 'warning', text: RESTART_APPROVAL_NOTICE() },
      {
        type: 'failed',
        error: RESTART_TURN_ERROR(),
        failure: expect.objectContaining({ reason: RESTART_TURN_ERROR() }),
      },
    ])
    restarted.recover()
    expect(events(thread.id).slice(-3)).toEqual(tail)
    await restarted.send(thread.id, '接着做')
    expect(provider.sessions.at(-1)?.ctx).toMatchObject({ resume: true, providerSessionId: 'session-1' })
    await restarted.shutdown()
  })
})

describe('停用后的待发消息', () => {
  let enabled = true

  beforeEach(async () => {
    await conversations.shutdown()
    enabled = true
    conversations = new Conversations({
      db,
      hub,
      providers: [provider],
      enabled: () => enabled,
      retryDelays: [10],
      projects: { resolve: (id: string) => ({ id, name: 'video', path: 'video', dir: '/work/video' }) as never },
    })
  })

  function disable() {
    enabled = false
    hub.publish({ type: 'settings', settings: [{ key: 'providers.claude.enabled', value: false } as never] })
  }

  it.each([true, false])('排队和插话留在原会话，重启也不重放，停用前已收到未送达结果 %s', async (early) => {
    const { thread, session } = await newThread()
    conversations.queue(thread.id, '第一条', { threadId: 'a', title: '来源' })
    conversations.queue(thread.id, '第二条', { threadId: 'a', title: '来源' })
    await conversations.send(thread.id, '追加', { steer: true })
    if (early) {
      session.steers[0].settle('missed')
      await until(() =>
        conversations.store.threadItems(thread.id).some(({ item }) => item.type === 'user' && item.steer === 'resent'),
      )
    }
    disable()
    expect(conversations.queuedCount()).toBe(0)
    expect(conversations.state(thread.id)).toBe('running')
    enabled = true
    if (!early) session.steers[0].settle('missed')
    session.ctx.sink.turnEnded({ status: 'completed' })
    const dropped = () =>
      conversations.store
        .threadItems(thread.id)
        .flatMap(({ item }) => (item.type === 'user' && item.steer === 'dropped' ? [item.text] : []))
    await until(() => dropped().length === 3)
    expect(session.turns).toHaveLength(1)
    await conversations.shutdown()
    conversations = make()
    conversations.recover()
    expect(dropped().sort()).toEqual(['第一条', '第二条', '追加'].sort())
    expect(conversations.state(thread.id)).toBe('idle')
    await conversations.send(thread.id, '手动重发')
    expect(provider.sessions.at(-1)?.turns.map((turn) => turn.text)).toEqual(['手动重发'])
  })

  it('补发已进入适配器但还没交给模型，停用后只显示一次原文', async () => {
    const { thread, session } = await newThread()
    let release = () => {}
    const wait = new Promise<void>((done) => {
      release = done
    })
    let preparing = false
    session.startTurn = async (request) => {
      preparing = true
      await wait
      request.beforeSend?.()
      session.turns.push(request)
    }
    await conversations.send(thread.id, '追加', { steer: true })
    session.steers[0].settle('missed')
    session.ctx.sink.turnEnded({ status: 'completed' })
    await until(() => preparing)
    disable()
    release()
    await until(() => conversations.state(thread.id) === 'idle')
    expect(session.turns).toHaveLength(1)
    const visible = conversations.store
      .threadItems(thread.id)
      .filter(({ item }) => item.type === 'user' && item.text === '追加' && item.steer !== 'resent')
    expect(visible).toHaveLength(1)
    expect(events(thread.id).at(-1)?.data).toMatchObject({
      type: 'failed',
      error: providerDisabledMessage(provider.id),
    })
  })

  it.each([true, false])('中止已安排的自动重试，是否收到设置事件 %s', async (event) => {
    const { thread, session } = await newThread()
    session.ctx.sink.turnEnded({ status: 'failed', error: 'read ECONNRESET' })
    if (event) {
      disable()
      enabled = true
    } else enabled = false
    await until(() => conversations.state(thread.id) === 'idle')
    await new Promise((resolve) => setTimeout(resolve, 25))
    expect(session.turns).toHaveLength(1)
    expect(events(thread.id).at(-1)?.data).toMatchObject({ type: 'failed', error: 'read ECONNRESET' })
  })
})

describe('出错和自动重试', () => {
  const BARE_400 = '{"error":{"message":"Bad Request","type":null,"code":null,"param":null},"status":400}'
  let retrying: Conversations

  beforeEach(() => {
    retrying = new Conversations({
      db,
      hub,
      providers: [provider],
      projects: { resolve: (id: string) => ({ id, name: 'video', path: 'video', dir: '/work/video' }) as never },
      retryDelays: [10, 10, 10, 10, 10],
    })
  })

  afterEach(() => retrying.shutdown())

  async function failingThread() {
    const thread = await retrying.create(PROJECT, {
      provider: 'claude',
      model: 'haiku',
      permissionMode: 'supervised',
      text: '调研',
    })
    return { thread, session: provider.sessions.at(-1) as FakeSession }
  }

  const turnData = (threadId: string) =>
    events(threadId)
      .filter((event) => event.kind === 'turn')
      .map((event) => event.data)

  it('能重试的错误：这一轮不结束，隔一会儿在原会话上发固定的话接着做；接着做成了只留一行小字', async () => {
    const { thread, session } = await failingThread()
    const turnId = session.turns[0].turnId
    session.ctx.sink.turnEnded({ status: 'failed', error: BARE_400 })
    expect(turnData(thread.id).at(-1)).toMatchObject({
      type: 'retrying',
      attempt: 1,
      max: 5,
      waiting: true,
      error: BARE_400,
      failure: { kind: 'badRequest', retryable: true },
    })
    expect(retrying.summary(retrying.get(thread.id)).state).toBe('running')
    await until(() => session.turns.length === 2)
    expect(session.turns[1]).toMatchObject({
      turnId: `${turnId}:retry1`,
      text: '上一轮因为出错中断了，从中断的地方接着做',
    })
    expect(turnData(thread.id).at(-1)).toMatchObject({ type: 'retrying', attempt: 1, waiting: false })
    session.ctx.sink.turnEnded({ status: 'completed' })
    expect(turnData(thread.id).at(-1)).toMatchObject({ type: 'completed', retries: 1, failure: { kind: 'badRequest' } })
    expect(events(thread.id).filter((event) => event.kind === 'item' && event.data.type === 'user')).toHaveLength(1)
  })

  it('5 次都失败才写出错，带最后的错误和重试次数', async () => {
    const { thread, session } = await failingThread()
    for (let attempt = 1; attempt <= 5; attempt++) {
      session.ctx.sink.turnEnded({ status: 'failed', error: 'read ECONNRESET' })
      await until(() => session.turns.length === attempt + 1)
    }
    session.ctx.sink.turnEnded({ status: 'failed', error: 'read ECONNRESET' })
    expect(turnData(thread.id).at(-1)).toMatchObject({
      type: 'failed',
      error: 'read ECONNRESET',
      retries: 5,
      failure: { kind: 'network' },
    })
    expect(retrying.summary(retrying.get(thread.id)).state).not.toBe('running')
  })

  it.each([
    ['登录失效', 'HTTP 401 Unauthorized'],
    ['额度用完', '{"error":{"code":"insufficient_quota"}}'],
    ['超出上下文', '{"error":{"code":"context_length_exceeded"}}'],
    [
      '带具体原因的 400',
      '{"error":{"message":"bad param","type":"invalid_request_error","param":"input"},"status":400}',
    ],
  ])('%s不重试', async (_name, error) => {
    const { thread, session } = await failingThread()
    session.ctx.sink.turnEnded({ status: 'failed', error })
    expect(turnData(thread.id).at(-1)).toMatchObject({ type: 'failed', error })
    expect(turnData(thread.id).at(-1)).not.toHaveProperty('retries')
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(session.turns).toHaveLength(1)
  })

  it('等待、接回和换轮后不再接收旧尝试的终态', async () => {
    const { thread, session } = await failingThread()
    const first = session.turns[0].turnId
    const end = session.ctx.sink.turnEnded
    end({ status: 'failed', error: 'Overloaded' }, first)
    end({ status: 'completed' }, first)
    expect(turnData(thread.id).at(-1)).toMatchObject({ type: 'retrying', attempt: 1 })
    await until(() => session.turns.length === 2)
    end({ status: 'interrupted', reason: null }, first)
    const retry = session.turns[1].turnId
    end({ status: 'completed' }, retry)
    await retrying.send(thread.id, '下一轮')
    end({ status: 'failed', error: 'late' }, retry)
    expect(turnData(thread.id).map(({ type }) => type)).toEqual([
      'started',
      'retrying',
      'retrying',
      'completed',
      'started',
    ])
    expect(retrying.currentTurn(thread.id)).toBe(session.turns[2].turnId)
  })

  it('等着重试时停止：立即停，写出错；没跑的那次不算', async () => {
    const { thread, session } = await failingThread()
    session.ctx.sink.turnEnded({ status: 'failed', error: 'Overloaded' })
    await retrying.stop(thread.id)
    expect(turnData(thread.id).at(-1)).toMatchObject({ type: 'failed', error: 'Overloaded', retries: 0 })
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(session.turns).toHaveLength(1)
    expect(session.stops).toBe(0)
  })

  it('已接着运行时主动停止，只记停止，不再报上一次的错误', async () => {
    const { thread, session } = await failingThread()
    session.ctx.sink.turnEnded({ status: 'failed', error: 'Overloaded' })
    await until(() => session.turns.length === 2)
    await retrying.stop(thread.id)
    expect(turnData(thread.id).at(-1)).toEqual({ type: 'interrupted', reason: null })
  })

  it('等着重试时发了新消息：先结束这一轮，再照常发出', async () => {
    const { thread, session } = await failingThread()
    session.ctx.sink.turnEnded({ status: 'failed', error: 'Overloaded' })
    const sent = await retrying.send(thread.id, { text: '换个方向' }, { steer: true })
    expect(sent.delivery).toBe('turn')
    expect(turnData(thread.id).slice(-3)).toMatchObject([
      { type: 'retrying' },
      { type: 'failed', error: 'Overloaded' },
      { type: 'started' },
    ])
    expect(session.turns.at(-1)).toMatchObject({ text: '换个方向' })
  })

  it('助手中途的错误提示也带归类', async () => {
    const { thread, session } = await failingThread()
    session.ctx.sink.item('error:1', { type: 'notice', tone: 'error', text: BARE_400 })
    await until(() => events(thread.id).some((event) => event.itemId === 'error:1'))
    expect(events(thread.id).find((event) => event.itemId === 'error:1')?.data).toMatchObject({
      failure: { kind: 'badRequest' },
    })
  })

  it('重启时还在等重试的一轮记成没做完', async () => {
    const { thread, session } = await failingThread()
    session.ctx.sink.turnEnded({ status: 'failed', error: 'Overloaded' })
    const restarted = make()
    restarted.recover()
    expect(turnData(thread.id).at(-1)).toMatchObject({ type: 'failed', error: RESTART_TURN_ERROR() })
    await restarted.shutdown()
  })
})

const PICK: PickInfo = {
  composition: { id: 'Main', width: 1920, height: 1080, fps: 30, durationInFrames: 900 },
  frame: 45,
  target: { kind: 'element', name: '<span>', at: { file: 'remotion/src/hook.tsx', line: 383, column: 11 } },
  components: [
    {
      name: 'EqPlate',
      at: { file: 'remotion/src/hook.tsx', line: 267, column: 7 },
      returns: { file: 'remotion/src/hook.tsx', line: 373, column: 5 },
    },
    { name: 'Film', at: null, returns: { file: 'remotion/src/Film.tsx', line: 34, column: 5 } },
  ],
  text: '投流',
  box: { x: 1010.4, y: 80, width: 120, height: 90 },
}

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64')

function pointed(text = '把投流两个字改小') {
  return { text, pick: PICK, images: [{ data: JPEG, mimeType: 'image/jpeg' }] }
}

function steerItems(threadId: string) {
  return events(threadId)
    .filter((event) => event.kind === 'item' && event.itemId.startsWith('user:steer_'))
    .map((event) => [event.turnId, event.data])
}

describe('带选中信息的消息', () => {
  it('会话里记负责人写的话、选中信息和截图；给助手的是拼好的说明和图片文件', async () => {
    const { thread, session } = await newThread()
    session.ctx.sink.turnEnded({ status: 'completed' })
    const sent = await conversations.send(thread.id, pointed())
    expect(sent.delivery).toBe('turn')
    const user = events(thread.id).findLast((event) => event.kind === 'item' && event.data.type === 'user')
    expect(user?.data).toEqual({
      type: 'user',
      text: '把投流两个字改小',
      pick: PICK,
      images: [{ hash: expect.stringMatching(/^[0-9a-f]{64}$/), mimeType: 'image/jpeg', caption: null }],
    })
    const request = session.turns.at(-1)
    expect(request?.text).toBe(pickPrompt(PICK, '把投流两个字改小', true))
    expect(request?.images).toEqual([
      { mimeType: 'image/jpeg', data: JPEG, path: expect.stringMatching(/media\/[0-9a-f]{64}\.jpg$/) },
    ])
  })

  it('不收别的图片格式', async () => {
    const { thread, session } = await newThread()
    session.ctx.sink.turnEnded({ status: 'completed' })
    await expect(
      conversations.send(thread.id, { text: '看看', images: [{ data: JPEG, mimeType: 'image/gif' }] }),
    ).rejects.toThrow(IMAGE_TYPE_MESSAGE())
  })

  it('新建会话时也能带', async () => {
    const thread = await conversations.create(PROJECT, {
      provider: 'claude',
      model: 'haiku',
      permissionMode: 'auto',
      ...pointed('把投流改小'),
    })
    expect(thread.title).toBe('把投流改小')
    expect(provider.sessions.at(-1)?.turns[0]?.text).toContain('写在：remotion/src/hook.tsx:383:11')
  })
})

const CARD = { title: '审片批注 · C8 选题 · 1 条批注', text: '审片批注：C8 选题（共 1 场）\n批注：\n1. 标题字太小' }
const SWAP = { title: '换素材 · film.mp4 → m03.mp4', text: '选中的这段视频：film.mp4' }
const IMAGE = { data: JPEG, mimeType: 'image/jpeg' }
const SAVED = { hash: expect.stringMatching(/^[0-9a-f]{64}$/), mimeType: 'image/jpeg', caption: null }

function lastUser(threadId: string) {
  return events(threadId).findLast((event) => event.kind === 'item' && event.data.type === 'user')?.data
}

describe('交接卡片', () => {
  it('引用位置随记录保留，不拼进给助手的说明', async () => {
    const { thread, session } = await newThread()
    session.ctx.sink.turnEnded({ status: 'completed' })
    const card = { ...CARD, source: { window: 'storyboard', params: { panel: 'p3' } } } as const
    await conversations.send(thread.id, { text: '', cards: [card] })
    expect(lastUser(thread.id)).toEqual({ type: 'user', text: '', cards: [card] })
    expect(session.turns.at(-1)?.text).toBe(CARD.text)
  })

  it('缩略图随记录保留，不进给助手的字，也不算截图', async () => {
    const { thread, session } = await newThread()
    session.ctx.sink.turnEnded({ status: 'completed' })
    const preview = { icon: 'image', thumb: '/plugins/assets/api/assets/ast_1/thumbnail?size=small' }
    const card = { ...CARD, source: { window: 'storyboard', params: { panel: 'p3' } }, preview } as const
    await conversations.send(thread.id, { text: '', cards: [card] })
    expect(lastUser(thread.id)).toEqual({ type: 'user', text: '', cards: [card] })
    expect(session.turns.at(-1)?.text).toBe(CARD.text)
    expect(session.turns.at(-1)?.images ?? []).toHaveLength(0)
  })

  it('一张卡片：全文接在负责人写的话前面交给助手；会话里分开记，截图跟着卡片存', async () => {
    const { thread, session } = await newThread()
    session.ctx.sink.turnEnded({ status: 'completed' })
    await conversations.send(thread.id, { text: '先改第一条', cards: [{ ...CARD, images: [IMAGE] }] })
    expect(lastUser(thread.id)).toEqual({ type: 'user', text: '先改第一条', cards: [{ ...CARD, images: [SAVED] }] })
    expect(session.turns.at(-1)?.text).toBe(`${CARD.text}\n\n先改第一条`)
    expect(session.turns.at(-1)?.images).toHaveLength(1)
  })

  it('一张卡片、负责人没写话时只发卡片；带选中信息时负责人写的话是要做的，卡片的全文只作附带的说明', async () => {
    const { thread, session } = await newThread()
    session.ctx.sink.turnEnded({ status: 'completed' })
    await conversations.send(thread.id, { text: '', cards: [CARD] })
    expect(session.turns.at(-1)?.text).toBe(CARD.text)
    session.ctx.sink.turnEnded({ status: 'completed' })
    const pickCard = {
      title: '选中 · 投流',
      text: 'Title「投流」 · hook.tsx:3 · 第 45 帧',
      pick: PICK,
      images: [IMAGE],
    }
    await conversations.send(thread.id, { text: '字号小一点', cards: [pickCard] })
    const prompt = session.turns.at(-1)?.text ?? ''
    expect(prompt).toBe(pickPrompt(PICK, '字号小一点', true, 'Title「投流」 · hook.tsx:3 · 第 45 帧'))
    expect(prompt.endsWith('选中时附的说明：\nTitle「投流」 · hook.tsx:3 · 第 45 帧\n\n要做的：\n字号小一点')).toBe(
      true,
    )
    expect(lastUser(thread.id)).toMatchObject({ cards: [{ title: '选中 · 投流', pick: PICK, images: [SAVED] }] })
    session.ctx.sink.turnEnded({ status: 'completed' })
    await conversations.send(thread.id, { text: '', cards: [{ ...pickCard, text: '把投流两个字改小' }] })
    expect(session.turns.at(-1)?.text).toBe(pickPrompt(PICK, '把投流两个字改小', true))
  })

  it('多处选中只解释一次源码位置，保留各自的帧和截图编号', async () => {
    const { thread, session } = await newThread()
    session.ctx.sink.turnEnded({ status: 'completed' })
    await conversations.send(thread.id, {
      text: '核查两处',
      cards: [45, 60].map((frame) => ({
        title: '选中',
        text: '选中',
        pick: { ...PICK, frame },
        images: [IMAGE],
      })),
    })
    const prompt = session.turns.at(-1)?.text ?? ''
    expect(prompt.match(/路径相对视频工程的根目录/g)).toHaveLength(1)
    expect(prompt).toMatch(/第 45 帧[\s\S]*附图第 1 张[\s\S]*第 60 帧[\s\S]*附图第 2 张/)
  })

  it('几张卡片：一张一段，截图按先后编号、写明哪张是哪张卡片的，最后是负责人写的话', async () => {
    const { thread, session } = await newThread()
    session.ctx.sink.turnEnded({ status: 'completed' })
    await conversations.send(thread.id, {
      text: '标题字小一点\n把这段换成 m03.mp4',
      cards: [
        { title: '选中 · 投流', text: '选中 · 投流', pick: PICK, images: [IMAGE], request: '标题字小一点' },
        { ...SWAP, request: '把这段换成 m03.mp4' },
        { ...CARD, images: [IMAGE, IMAGE, IMAGE], omittedImages: 2 },
      ],
    })
    const prompt = session.turns.at(-1)?.text ?? ''
    expect(prompt.startsWith('[这条消息带了 3 张交接卡片，按填进对话的先后列出；最后是负责人写的话]')).toBe(true)
    expect(prompt).toContain('—— 卡片 1：选中 · 投流 ——')
    expect(prompt).toContain('写在：remotion/src/hook.tsx:383:11')
    expect(prompt).toContain('附图第 1 张是这一帧的截图，红框框出了选中的这一处。')
    expect(prompt).not.toContain('选中时附的说明')
    expect(prompt).toContain('负责人为这张卡片写的（也在最后负责人写的话里）：\n标题字小一点')
    expect(prompt).toContain(`—— 卡片 2：${SWAP.title} ——\n${SWAP.text}\n负责人为这张卡片写的`)
    expect(prompt).toContain(
      `—— 卡片 3：${CARD.title} ——\n${CARD.text}\n附图第 2–4 张是这张卡片带的截图。这张卡片还有 2 张截图没有附上（一条消息最多带 4 张）。`,
    )
    expect(prompt.endsWith('\n\n负责人写的话（要做的）：\n标题字小一点\n把这段换成 m03.mp4')).toBe(true)
    expect(session.turns.at(-1)?.images).toHaveLength(4)
    expect(lastUser(thread.id)).toEqual({
      type: 'user',
      text: '标题字小一点\n把这段换成 m03.mp4',
      cards: [
        { title: '选中 · 投流', text: '选中 · 投流', pick: PICK, images: [SAVED] },
        SWAP,
        { ...CARD, images: [SAVED, SAVED, SAVED], omittedImages: 2 },
      ],
    })
  })

  it('几张卡片、负责人没写话：按每张卡片的内容去做', async () => {
    const { thread, session } = await newThread()
    session.ctx.sink.turnEnded({ status: 'completed' })
    await conversations.send(thread.id, { text: ' ', cards: [CARD, SWAP] })
    expect(session.turns.at(-1)?.text.endsWith(`${SWAP.text}\n\n负责人没有另外写话：按上面每张卡片的内容去做。`)).toBe(
      true,
    )
  })

  it('新建会话：负责人写了话用这句话起名，只有卡片时用第一张卡片的主体；什么都没写的不收', async () => {
    const worded = await conversations.create(PROJECT, {
      provider: 'claude',
      model: 'haiku',
      permissionMode: 'auto',
      text: '标题字号改大',
      cards: [CARD],
    })
    expect(worded.title).toBe('标题字号改大')
    const thread = await conversations.create(PROJECT, {
      provider: 'claude',
      model: 'haiku',
      permissionMode: 'auto',
      text: '',
      cards: [CARD, SWAP],
    })
    expect(thread.title).toBe('C8 选题')
    provider.sessions.at(-1)?.ctx.sink.turnEnded({ status: 'completed' })
    await expect(conversations.send(thread.id, { text: '  ' })).rejects.toThrow(EMPTY_MESSAGE())
  })

  it('插话也带着几张卡片', async () => {
    const { thread, session } = await newThread()
    await conversations.send(thread.id, { text: '顺便', cards: [CARD, SWAP] }, { steer: true })
    expect(steerItems(thread.id).at(-1)?.[1]).toMatchObject({ text: '顺便', cards: [CARD, SWAP], steer: 'pending' })
    expect(session.steers.at(-1)?.request.text).toContain('—— 卡片 2：')
  })
})

describe('改名', () => {
  it('改成负责人写的标题，去掉多余的空白，推给页面', async () => {
    const { thread } = await newThread()
    const renamed = conversations.rename(thread.id, '  E1   标题字号 ')
    expect(renamed.title).toBe('E1 标题字号')
    expect(conversations.list(PROJECT).find((entry) => entry.id === thread.id)?.title).toBe('E1 标题字号')
  })

  it('空的不收，太长的截到上限', async () => {
    const { thread } = await newThread()
    expect(() => conversations.rename(thread.id, '   ')).toThrow(EMPTY_TITLE_MESSAGE())
    expect(Array.from(conversations.rename(thread.id, '长'.repeat(THREAD_TITLE_MAX + 9)).title)).toHaveLength(
      THREAD_TITLE_MAX,
    )
  })
})

describe('给助手的说明', () => {
  it('写明合成、帧和时间码、选中的是什么、写在哪、所在组件和位置', () => {
    const text = pickPrompt(PICK, '把投流两个字改小', true)
    expect(text).toContain('合成：Main（1920×1080，30 fps），第 45 帧（1.50 秒，00:00:01:15）')
    expect(text).toContain('选中：<span>，画面上的文字"投流"')
    expect(text).toContain('写在：remotion/src/hook.tsx:383:11')
    expect(text).toContain(
      '- EqPlate：在 remotion/src/hook.tsx:267:7 用到，返回的 JSX 从 remotion/src/hook.tsx:373:5 开始',
    )
    expect(text).toContain('- Film：合成的组件，返回的 JSX 从 remotion/src/Film.tsx:34:5 开始')
    expect(text).toContain('x 1010，y 80，宽 120，高 90')
    expect(text).toContain('不一定直接写在这一行')
    expect(text).toContain('红框')
    expect(text.endsWith('要做的：\n把投流两个字改小')).toBe(true)
  })

  it('选中的是组件时写用到它的地方；没有截图就不提红框', () => {
    const text = pickPrompt(
      { ...PICK, target: { kind: 'component', name: 'EqPlate', at: PICK.components[0]?.at ?? null }, text: null },
      '挪到下面',
      false,
    )
    expect(text).toContain('选中：EqPlate\n用到它的地方：remotion/src/hook.tsx:267:7')
    expect(text).not.toContain('红框')
  })

  it('时间码按帧率进位', () => {
    expect(timecode(0, 30)).toBe('00:00:00:00')
    expect(timecode(29, 30)).toBe('00:00:00:29')
    expect(timecode(30 * 3661 + 7, 30)).toBe('01:01:01:07')
  })
})

describe('插话', () => {
  async function running() {
    const { thread, session } = await newThread()
    return { thread, session }
  }

  it('有一轮在进行时作为插话送进这一轮：记在这一轮里、标着插话，送到后改成已送到，不另开一轮', async () => {
    const { thread, session } = await running()
    const turnId = session.turns[0]?.turnId
    const sent = await conversations.send(thread.id, pointed(), { steer: true })
    expect(sent.delivery).toBe('steer')
    expect(session.steers).toHaveLength(1)
    expect(session.steers[0]?.request).toMatchObject({
      steerId: expect.stringMatching(/^steer_/),
      text: pickPrompt(PICK, '把投流两个字改小', true),
    })
    expect(steerItems(thread.id)).toEqual([[turnId, expect.objectContaining({ steer: 'pending', pick: PICK })]])
    session.steers[0]?.settle('delivered')
    await until(() => steerItems(thread.id).length === 2)
    expect(steerItems(thread.id).at(-1)).toEqual([turnId, expect.objectContaining({ steer: 'delivered' })])
    expect(session.turns).toHaveLength(1)
  })

  it('输入框发的消息在进行中照旧不收', async () => {
    const { thread } = await running()
    await expect(conversations.send(thread.id, '再来')).rejects.toThrow(TURN_BUSY_MESSAGE())
  })

  it('上一条插话还没送到时，第二条不收', async () => {
    const { thread } = await running()
    await conversations.send(thread.id, pointed(), { steer: true })
    await expect(conversations.send(thread.id, pointed('再改改'), { steer: true })).rejects.toThrow(
      STEER_BUSY_MESSAGE(),
    )
  })

  it('没有进行中的一轮时，带 steer 的消息开始新的一轮', async () => {
    const { thread, session } = await running()
    session.ctx.sink.turnEnded({ status: 'completed' })
    const sent = await conversations.send(thread.id, pointed(), { steer: true })
    expect(sent.delivery).toBe('turn')
    expect(session.steers).toHaveLength(0)
    expect(session.turns).toHaveLength(2)
  })

  it('送到之前这一轮结束了：插话标成改发，用同样的内容开始新的一轮，告诉适配器是哪条插话', async () => {
    const { thread, session } = await running()
    await conversations.send(thread.id, pointed(), { steer: true })
    const steerId = session.steers[0]?.request.steerId
    session.ctx.sink.turnEnded({ status: 'completed' })
    session.steers[0]?.settle('missed')
    await until(() => session.turns.length === 2)
    expect(session.turns[1]).toMatchObject({ steerId, text: pickPrompt(PICK, '把投流两个字改小', true) })
    expect(steerItems(thread.id).at(-1)?.[1]).toMatchObject({ steer: 'resent' })
    const users = events(thread.id).filter(
      (event) => event.kind === 'item' && event.itemId === `user:${session.turns[1]?.turnId}`,
    )
    expect(users.map((event) => event.data)).toEqual([
      {
        type: 'user',
        text: '把投流两个字改小',
        pick: PICK,
        images: [expect.objectContaining({ mimeType: 'image/jpeg' })],
      },
    ])
  })

  it('适配器先说没送到、这一轮还没结束：等它结束再开始新的一轮', async () => {
    const { thread, session } = await running()
    await conversations.send(thread.id, pointed(), { steer: true })
    session.steers[0]?.settle('missed')
    await until(() => steerItems(thread.id).length === 2)
    expect(session.turns).toHaveLength(1)
    session.ctx.sink.turnEnded({ status: 'interrupted', reason: null })
    await until(() => session.turns.length === 2)
    expect(session.turns[1]?.steerId).toBe(session.steers[0]?.request.steerId)
  })

  it('插话回执丢失，保留未送达原文，不再发一轮', async () => {
    const { thread, session } = await running()
    session.steer = async () => {
      throw new Error('connection closed')
    }
    await conversations.send(thread.id, '追加', { steer: true })
    await until(() => steerItems(thread.id).length === 2)
    session.ctx.sink.turnEnded({ status: 'completed' })
    expect(steerItems(thread.id).at(-1)?.[1]).toMatchObject({ steer: 'dropped', text: '追加' })
    expect(conversations.currentTurn(thread.id)).toBeNull()
  })

  it('关闭时不启动补发和排队消息，重启后也不投递', async () => {
    const { thread, session } = await running()
    await conversations.send(thread.id, '追加', { steer: true })
    session.steers[0].settle('missed')
    await until(() => steerItems(thread.id).length === 2)
    conversations.queue(thread.id, '排队', { threadId: 'from', title: 'test' })
    await conversations.shutdown()
    conversations = make()
    conversations.recover()
    expect(
      events(thread.id)
        .filter((event) => event.kind === 'turn')
        .map((event) => event.data.type),
    ).toEqual(['started', 'interrupted'])
    const items = conversations.store.threadItems(thread.id)
    expect(items.flatMap(({ item }) => (item.type === 'user' && item.steer === 'dropped' ? [item.text] : []))).toEqual([
      '追加',
      '排队',
    ])
    expect(session.turns).toHaveLength(1)
  })

  it('工作台重启时还没送到的插话记成没送到', async () => {
    const { thread } = await running()
    await conversations.send(thread.id, pointed(), { steer: true })
    const restarted = make()
    restarted.recover()
    expect(steerItems(thread.id).at(-1)?.[1]).toMatchObject({ steer: 'dropped' })
    restarted.recover()
    expect(steerItems(thread.id)).toHaveLength(2)
    await restarted.shutdown()
  })
})

describe('停用的 provider', () => {
  it('不能新建会话，用它开的会话不能再发、不能插话；进行中的一轮照常做完；打开后照常发', async () => {
    let enabled = true
    await conversations.shutdown()
    conversations = new Conversations({
      db,
      hub,
      providers: [provider],
      enabled: () => enabled,
      projects: { resolve: (id: string) => ({ id, name: 'video', path: 'video', dir: '/work/video' }) as never },
    })
    const { thread, session } = await newThread()
    enabled = false
    await expect(conversations.send(thread.id, '插一句', { steer: true })).rejects.toMatchObject({
      status: 409,
      message: providerDisabledMessage('claude'),
    })
    session.ctx.sink.turnEnded({ status: 'completed' })
    await until(() => conversations.summary(conversations.get(thread.id)).state === 'idle')
    expect(events(thread.id).some((event) => event.kind === 'turn' && event.data.type === 'completed')).toBe(true)
    await expect(conversations.send(thread.id, '再来')).rejects.toBeInstanceOf(ThreadError)
    await expect(
      conversations.create(PROJECT, { provider: 'claude', model: 'haiku', permissionMode: 'supervised', text: '新的' }),
    ).rejects.toMatchObject({ status: 409 })
    expect(conversations.list(PROJECT)).toHaveLength(1)
    enabled = true
    await expect(conversations.send(thread.id, '再来')).resolves.toMatchObject({ delivery: 'turn' })
  })
})

describe('插件声明建了东西时找是哪个会话建的', () => {
  let clock = 1_000

  beforeEach(async () => {
    await conversations.shutdown()
    clock = 1_000
    conversations = new Conversations({
      db,
      hub,
      providers: [provider],
      media: new MediaStore(`${data.dir}/media`),
      projects: { resolve: (id: string) => ({ id, name: 'video', path: 'video', dir: '/work/video' }) as never },
      now: () => clock,
    })
  })

  const command = {
    type: 'command',
    command: 'npx hyperframes init intro',
    output: '',
    exitCode: 0,
    status: 'completed',
  } as const

  it('这个项目里正在干活的会话；几个都在干活时取最近跑过命令、改过文件的那个', async () => {
    expect(conversations.creatorOf(PROJECT)).toBeNull()
    const a = await newThread('甲')
    const b = await newThread('乙')
    const turnA = conversations.currentTurn(a.thread.id)
    const turnB = conversations.currentTurn(b.thread.id)
    expect(conversations.creatorOf(PROJECT)?.threadId).toBeDefined()
    clock += 100
    a.session.ctx.sink.item('cmd:1', command, false)
    expect(conversations.creatorOf(PROJECT)).toEqual({ threadId: a.thread.id, turnId: turnA })
    clock += 100
    b.session.ctx.sink.item('cmd:2', command, false)
    expect(conversations.creatorOf(PROJECT)).toEqual({ threadId: b.thread.id, turnId: turnB })
    expect(conversations.creatorOf('prj_01ARYZ6S41TSV4RRFFQ69G5FAW')).toBeNull()
  })

  it('一轮刚结束的还算这一轮，过了一会儿就不算了', async () => {
    const { thread, session } = await newThread()
    const turnId = conversations.currentTurn(thread.id)
    session.ctx.sink.item('cmd:1', command, false)
    session.ctx.sink.turnEnded({ status: 'completed' })
    clock += CREATED_GRACE_MS
    expect(conversations.creatorOf(PROJECT)).toEqual({ threadId: thread.id, turnId })
    clock += 1
    expect(conversations.creatorOf(PROJECT)).toBeNull()
  })
})

describe('会话的语言', () => {
  let ui: 'zh' | 'en'

  function withLanguage() {
    return new Conversations({
      db,
      hub,
      providers: [provider],
      media: new MediaStore(`${data.dir}/media`),
      projects: { resolve: (id: string) => ({ id, name: 'video', path: 'video', dir: '/work/video' }) as never },
      language: () => ui,
      tools: { serversFor: (_thread, _project, language) => [{ name: `tools-${language}` }] as never },
      skillsFor: (_sources, language) => ({ pluginDir: `/skills/${language}`, names: [language] }) as never,
    })
  }

  it('开会话时按界面语言定下，记在库里；子会话跟着上级', async () => {
    ui = 'en'
    conversations = withLanguage()
    const { thread } = await newThread()
    expect(conversations.store.get(thread.id)?.language).toBe('en')
    ui = 'zh'
    const child = await conversations.open(
      {
        projectId: PROJECT,
        provider: 'claude',
        model: 'haiku',
        permissionMode: 'supervised',
        traits: { effort: null, fast: false, ultracode: false },
        title: null,
        parentId: thread.id,
        text: 'sub',
        from: null,
      },
      true,
    )
    expect(conversations.store.get(child.thread.id)?.language).toBe('en')
  })

  it('中途改界面语言：重开会话时开头、工具、skill 逐字节和原来一样；新会话才用新语言', async () => {
    ui = 'en'
    conversations = withLanguage()
    const { thread, session } = await newThread()
    session.ctx.sink.turnEnded({ status: 'completed' })
    const first = session.ctx
    expect(first.instructions).toContain("Reply in the user's language")
    await conversations.shutdown()

    ui = 'zh'
    conversations = withLanguage()
    await conversations.send(thread.id, 'continue')
    const again = (provider.sessions.at(-1) as FakeSession).ctx
    expect(again).not.toBe(first)
    expect(again.instructions).toBe(first.instructions)
    expect(again.mcpServers).toEqual([{ name: 'tools-en' }])
    expect(again.skills).toEqual(first.skills)
    expect(again.language).toBe('en')

    const fresh = await newThread('新的')
    expect(fresh.session.ctx.language).toBe('zh')
    expect(fresh.session.ctx.instructions).not.toBe(first.instructions)
  })
})
